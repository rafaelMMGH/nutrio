import { loadFor } from "@/lib/domain/queries";
import { now } from "@/lib/domain/nutrition";
import { badRequest, json } from "@/lib/http/respond";
import { requireSession } from "@/lib/http/auth";
import { testHooks } from "@/lib/server/test-hooks";
import { prisma } from "@/lib/storage/pg";
import { goalsSchema } from "@/lib/validation/schemas";
import { latestWeight, validateGoal } from "@/lib/weight-goal";

// Goals (target weight, exercise days per week) live on the user. A weight goal also writes the month's history row
// (metric-dials-goal REQ-2); removing it writes none (REQ-5). The user is always the session's (REQ-12).
export async function PUT(request: Request) {
  const auth = await requireSession();
  if (auth.response) return auth.response;

  let body: ReturnType<typeof goalsSchema.parse>;
  try {
    body = goalsSchema.parse(await request.json());
  } catch (error) {
    return badRequest(error);
  }
  const removing = body.weight_goal_kg === null;

  try {
    const saving = typeof body.weight_goal_kg === "number" ? { goal: body.weight_goal_kg, direction: body.direction!, year: body.year!, month: body.month! } : null;
    if (saving) {
      const db = await loadFor(auth.user, "weightGoal");
      const refusals = validateGoal({ direction: saving.direction, goal: saving.goal, weight: latestWeight(db.dailyLogs.filter((log) => log.user_id === auth.user.id)) });
      if (refusals.length) return json({ error: "Invalid request", refusals }, 400);
    }
    if (testHooks(request.headers, process.env).failGoals) throw new Error("Injected goals failure (x-e2e-fail)");

    const user = await prisma.$transaction(async (tx) => {
      // The user update goes first: its row lock serialises overlapping saves, so the active goal and the month's row come from the same one.
      const updated = await tx.user.update({
        where: { id: auth.user.id },
        data: {
          ...(body.weight_goal_kg !== undefined ? { weight_goal_kg: body.weight_goal_kg } : {}),
          ...(body.activity_goal_days !== undefined ? { activity_goal_days: body.activity_goal_days } : {}),
          updated_at: now()
        }
      });
      if (saving) {
        const month = String(saving.month).padStart(2, "0");
        const fields = { goal_kg: saving.goal, direction: saving.direction, updated_at: now() };
        await tx.weightGoalMonth.upsert({
          where: { user_id_year_month: { user_id: auth.user.id, year: saving.year, month: saving.month } },
          create: { id: `wgm-${auth.user.id}-${saving.year}-${month}`, user_id: auth.user.id, year: saving.year, month: saving.month, created_at: now(), ...fields },
          update: fields
        });
      }
      return updated;
    });
    return json({ goals: { weight_goal_kg: user.weight_goal_kg, activity_goal_days: user.activity_goal_days } });
  } catch (error) {
    // The operation and the error only: never the body, so no weight or goal reaches the log (NFR Privacy).
    console.error("[api/goals]", { op: removing ? "remove-goal" : "save-goal" }, error);
    return json({ error: "Internal error" }, 500);
  }
}
