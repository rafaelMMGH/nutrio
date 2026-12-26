import { id } from "@/lib/domain/nutrition";
import { badRequest, json } from "@/lib/http/respond";
import { emptyDb } from "@/lib/storage/db";
import { prisma } from "@/lib/storage/pg";
import { insertRecord, toUser } from "@/lib/storage/store";
import { loginSchema } from "@/lib/validation/schemas";

export async function POST(request: Request) {
  try {
    const body = loginSchema.parse(await request.json());
    const token = id();
    const user = await prisma.$transaction(async (tx) => {
      let user = await tx.user.findFirst({ orderBy: { seq: "asc" } });
      if (!user) {
        // Empty database: the demo user and cart, as db.json did on first run, with the typed name and email. Later sign-ins
        // keep the stored ones, which only the profile changes (profile REQ-17).
        const seed = emptyDb();
        user = await tx.user.create({ data: { ...seed.users[0], email: body.email, name: body.name } });
        await insertRecord(tx, "carts", seed.carts[0]);
      }
      await tx.session.create({ data: { token, user_id: user.id } });
      return toUser(user);
    });
    const response = json({ user });
    response.cookies.set("nm_session", token, { httpOnly: true, sameSite: "lax", path: "/" });
    return response;
  } catch (error) {
    return badRequest(error);
  }
}
