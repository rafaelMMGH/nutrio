import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { sql } from "./database";
import { expect, test } from "./fixtures";

// metric-dials-goal/REQ-6 and REQ-12: the migration's seed block, run as written in migration.sql against synthetic
// users on the worker database. The e2e database already has the table (built from prisma/migrations) but its own seed
// ran when there were no users, so the block can be exercised here without touching anyone's real data.

const MIGRATIONS = path.join("prisma", "migrations");

function seedBlock() {
  const folder = readdirSync(MIGRATIONS)
    .filter((name) => name.endsWith("_weight_goal_months"))
    .sort()
    .at(-1);
  if (!folder) throw new Error("no *_weight_goal_months migration folder");
  const text = readFileSync(path.join(MIGRATIONS, folder, "migration.sql"), "utf8");
  const match = text.match(/-- seed:begin\n([\s\S]*?)-- seed:end/);
  if (!match) throw new Error("seed:begin / seed:end markers missing in migration.sql");
  return match[1];
}

const P = "seed-e2e-";
const lit = (value: string) => `'${value}'`;

type Synthetic = { name: string; goal: number | null; weights?: [string, number | null][]; deleted?: boolean };
const USERS: Synthetic[] = [
  { name: "lose", goal: 70, weights: [["2026-11-03", 74.5]] },
  { name: "gain", goal: 80, weights: [["2026-11-03", 74.5]] },
  { name: "equal", goal: 74.5, weights: [["2026-11-03", 74.5]] },
  { name: "noweight", goal: 60 },
  { name: "emptylatest", goal: 71, weights: [["2026-11-03", 72.0], ["2026-11-10", null]] },
  { name: "nogoal", goal: null, weights: [["2026-11-03", 80]] },
  { name: "deleted", goal: 65, weights: [["2026-11-03", 70]], deleted: true },
  { name: "toohigh", goal: 160, weights: [["2026-11-03", 70]] },
  { name: "twodecimals", goal: 70.55, weights: [["2026-11-03", 80]] },
  { name: "roundsup", goal: 74.5, weights: [["2026-11-03", 74.45]] },
  { name: "roundsdown", goal: 74.4, weights: [["2026-11-03", 74.45]] },
  { name: "existing", goal: 70, weights: [["2026-11-03", 74.5]] }
];

const EXPECTED: Record<string, { goal: number; direction: string } | null> = {
  lose: { goal: 70, direction: "lose" },
  gain: { goal: 80, direction: "gain" },
  equal: { goal: 74.5, direction: "gain" },
  noweight: { goal: 60, direction: "gain" },
  emptylatest: { goal: 71, direction: "lose" },
  nogoal: null,
  deleted: { goal: 65, direction: "lose" },
  toohigh: { goal: 160, direction: "gain" },
  twodecimals: { goal: 70.55, direction: "lose" },
  roundsup: { goal: 74.5, direction: "gain" },
  roundsdown: { goal: 74.4, direction: "lose" },
  existing: { goal: 99, direction: "gain" }
};

test.describe("weight goal seed @metric-dials-goal", () => {
  test("metric-dials-goal/REQ-6 the seed block gives every user with a goal one row, and is idempotent", async () => {
    const block = seedBlock();
    const before = sql("select id from weight_goal_months order by seq").split("\n").filter(Boolean);
    const known = before.length ? before.map(lit).join(",") : "''";
    const [year, month] = sql("select extract(year from current_date)::int, extract(month from current_date)::int").split("|").map(Number);

    try {
      sql(`delete from users where id like '${P}%'`);
      for (const user of USERS) {
        const id = lit(P + user.name);
        sql(
          `insert into users (id, email, name, weight_goal_kg, deleted_at, created_at, updated_at) values (${id}, ${lit(`${P}${user.name}@local`)}, ${lit(user.name)}, ${user.goal ?? "null"}, ${user.deleted ? "now()" : "null"}, now(), now())`
        );
        for (const [date, weight] of user.weights ?? []) {
          sql(
            `insert into daily_logs (id, user_id, date, meals_done, water_glasses, weight_kg, exercised, created_at, updated_at) values (${lit(`${P}${user.name}-${date}`)}, ${id}, ${lit(date)}::date, '{}'::text[], 0, ${weight ?? "null"}, false, now(), now())`
          );
        }
      }
      sql(
        `insert into weight_goal_months (id, user_id, year, month, goal_kg, direction, created_at, updated_at) values (${lit(`wgm-${P}existing-${year}-${String(month).padStart(2, "0")}`)}, ${lit(`${P}existing`)}, ${year}, ${month}, 99, 'gain', now(), now())`
      );

      const read = () => sql(`select user_id, year, month, goal_kg, direction from weight_goal_months where user_id like '${P}%' order by user_id`);
      sql(block);
      const afterFirst = read();

      const expected = USERS.flatMap((user) => {
        const row = EXPECTED[user.name];
        return row ? [`${P}${user.name}|${year}|${month}|${row.goal}|${row.direction}`] : [];
      }).sort();
      expect(afterFirst.split("\n").sort()).toEqual(expected);

      // Running it again changes and duplicates nothing.
      sql(block);
      expect(read()).toBe(afterFirst);
    } finally {
      // Every row the block created, the demo user's included, goes; so do the synthetic users.
      sql(`delete from weight_goal_months where id not in (${known})`);
      sql(`delete from daily_logs where user_id like '${P}%'`);
      sql(`delete from users where id like '${P}%'`);
    }
  });
});
