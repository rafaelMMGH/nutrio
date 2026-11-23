-- CreateTable
CREATE TABLE "weight_goal_months" (
    "id" TEXT NOT NULL,
    "seq" SERIAL NOT NULL,
    "user_id" TEXT NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "goal_kg" DOUBLE PRECISION NOT NULL,
    "direction" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "weight_goal_months_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "weight_goal_months_user_id_year_month_key" ON "weight_goal_months"("user_id", "year", "month");

-- AddForeignKey
ALTER TABLE "weight_goal_months" ADD CONSTRAINT "weight_goal_months_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Constraints Prisma does not model.
ALTER TABLE "weight_goal_months" ADD CONSTRAINT "weight_goal_months_month_check" CHECK ("month" BETWEEN 1 AND 12);
ALTER TABLE "weight_goal_months" ADD CONSTRAINT "weight_goal_months_direction_check" CHECK ("direction" IN ('gain', 'lose'));

-- Seed: one row for the month the migration runs, for every user with a goal (soft-deleted ones included). Lose when the
-- goal is below the latest logged weight rounded to tenths (half up), else gain; no weight gives gain. A goal is copied
-- unchanged. Idempotent: an existing row for the month is never touched.
-- seed:begin
INSERT INTO weight_goal_months (id, user_id, year, month, goal_kg, direction, created_at, updated_at)
SELECT
  'wgm-' || u.id || '-' || to_char(current_date, 'YYYY-MM'),
  u.id,
  extract(year FROM current_date)::int,
  extract(month FROM current_date)::int,
  u.weight_goal_kg,
  CASE WHEN u.weight_goal_kg < (
    SELECT round(d.weight_kg::numeric, 1) FROM daily_logs d
    WHERE d.user_id = u.id AND d.weight_kg IS NOT NULL
    ORDER BY d.date DESC LIMIT 1
  ) THEN 'lose' ELSE 'gain' END,
  now(),
  now()
FROM users u
WHERE u.weight_goal_kg IS NOT NULL
ON CONFLICT DO NOTHING;
-- seed:end
