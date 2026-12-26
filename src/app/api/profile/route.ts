import type { z } from "zod";
import { requireSession } from "@/lib/http/auth";
import { badRequest, json } from "@/lib/http/respond";
import { validateProfile } from "@/lib/profile";
import { readProfile, readWeight, writeProfile } from "@/lib/server/profile";
import { testHooks } from "@/lib/server/test-hooks";
import { prisma } from "@/lib/storage/pg";
import { profileSchema } from "@/lib/validation/schemas";

// Saves the changed fields of the Perfil page, all or none, and answers with the stored profile. The user is always the session's.
export async function PUT(request: Request) {
  const auth = await requireSession();
  if (auth.response) return auth.response;
  const userId = auth.user.id;

  let body: z.infer<typeof profileSchema>;
  try {
    body = profileSchema.parse(await request.json());
  } catch (error) {
    return badRequest(error);
  }

  try {
    const weight = await readWeight(userId);
    const refusals = validateProfile(body.changes, { weight: weight?.kg ?? null, today: body.today });
    if (refusals.length) return json({ error: "Invalid request", refusals }, 400);
    const { failProfile } = testHooks(request.headers, process.env);
    await prisma.$transaction(async (tx) => {
      await writeProfile(tx, userId, body.today, body.changes);
      if (failProfile) throw new Error("Injected profile failure (x-e2e-fail)");
    });
    return json({ profile: await readProfile(userId) });
  } catch (error) {
    // The operation and the error only: the body is personal data (NFR Privacy).
    console.error("[api/profile]", { op: "save-profile" }, error);
    return json({ error: "Internal error" }, 500);
  }
}
