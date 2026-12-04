import { createHash, randomUUID } from "node:crypto";
import { and, eq, gt } from "drizzle-orm";
import { sessions, users } from "../db/schema.js";
import type { createDatabase } from "../db/client.js";

type Database = ReturnType<typeof createDatabase>["db"];

const sessionDurationMs = 1000 * 60 * 60 * 24 * 30;

export async function createSession(db: Database, displayName: string) {
  const now = new Date();
  const user = {
    id: randomUUID(),
    displayName: displayName.trim(),
  };
  const token = randomUUID().replaceAll("-", "") + randomUUID().replaceAll("-", "");

  await db.transaction(async (tx) => {
    await tx.insert(users).values(user);
    await tx.insert(sessions).values({
      tokenHash: hashToken(token),
      userId: user.id,
      expiresAt: new Date(now.getTime() + sessionDurationMs),
    });
  });

  return { user, token };
}

export async function findUserByToken(db: Database, token: string) {
  const [result] = await db
    .select({
      id: users.id,
      displayName: users.displayName,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(and(eq(sessions.tokenHash, hashToken(token)), gt(sessions.expiresAt, new Date())))
    .limit(1);

  return result;
}

export function revokeSession(db: Database, token: string) {
  return db.delete(sessions).where(eq(sessions.tokenHash, hashToken(token)));
}

function hashToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}
