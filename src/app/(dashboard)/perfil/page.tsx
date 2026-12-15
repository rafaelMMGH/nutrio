import type { Metadata } from "next";
import { ProfileView } from "@/components/profile/ProfileView";
import { listPlans, loadFor } from "@/lib/domain/queries";
import { activePlan } from "@/lib/domain/plans";
import { planContext } from "@/lib/kpis";
import { readProfile } from "@/lib/server/profile";
import { getPageSession } from "@/lib/server/session";

export const metadata: Metadata = { title: "Perfil · NUTRIO" };

export default async function ProfilePage() {
  const { user } = await getPageSession();
  const [profile, db] = await Promise.all([readProfile(user.id), loadFor(user, "activePlan")]);
  const plan = activePlan(db, user.id);
  // The same date the dashboard shows for the plan: "desde 18 nov".
  const since = plan && planContext({ createdAt: plan.created_at, plans: listPlans(db, user.id).length }, new Date());
  return <ProfileView initial={profile} plan={plan && since ? { name: plan.name, since: since.charAt(0).toUpperCase() + since.slice(1) } : null} />;
}
