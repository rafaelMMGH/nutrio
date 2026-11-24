import type { Metadata } from "next";
import { WeightGoalForm } from "@/components/settings/WeightGoalForm";
import { SettingsView } from "@/components/settings/SettingsView";
import { PageHeader } from "@/components/shared/PageHeader";
import { getSettings, loadFor } from "@/lib/domain/queries";
import { getPageSession } from "@/lib/server/session";
import { prisma } from "@/lib/storage/pg";
import { latestRow, latestWeight, type Direction } from "@/lib/weight-goal";

export const metadata: Metadata = { title: "Configuración · NUTRIO" };

export default async function SettingsPage() {
  const { user } = await getPageSession();
  const db = await loadFor(user, "settings", "weightGoal");
  const { ingredients, settings } = getSettings(db, user.id);
  // The history is read here and written only by the goals route, so it is not an AppDb collection (plan).
  const rows = await prisma.weightGoalMonth.findMany({ where: { user_id: user.id }, orderBy: { seq: "asc" } });
  const row = latestRow(rows.map((item) => ({ year: item.year, month: item.month, goal_kg: item.goal_kg, direction: item.direction as Direction })));
  return (
    <>
      <PageHeader title="Configuración" subtitle="Catálogo maestro, categorías y valores por defecto." />
      <div className="space">
        <WeightGoalForm goal={user.weight_goal_kg ?? null} row={row} weight={latestWeight(db.dailyLogs.filter((log) => log.user_id === user.id))} />
        <SettingsView ingredients={ingredients} settings={settings} />
      </div>
    </>
  );
}
