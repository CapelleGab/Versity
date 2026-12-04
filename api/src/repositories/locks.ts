import { randomUUID } from "node:crypto";
import { and, eq, lte, asc } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { locks } from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

export const lockDurationMs = 1000 * 60 * 60 * 4;

export class LockConflictError extends Error {
  constructor() {
    super("asset is already locked");
    this.name = "LockConflictError";
  }
}

export class LockNotFoundError extends Error {
  constructor() {
    super("lock not found");
    this.name = "LockNotFoundError";
  }
}

export class LockOwnerError extends Error {
  constructor() {
    super("only the lock owner can release this lock");
    this.name = "LockOwnerError";
  }
}

export async function acquireLock(
  db: Database,
  projectId: string,
  path: string,
  ownerUserId: string,
) {
  const now = new Date();
  const normalizedPath = path.trim();

  if (!normalizedPath) {
    throw new Error("asset path is required");
  }

  return db.transaction(async (tx) => {
    await tx
      .update(locks)
      .set({ status: "expired", releasedAt: now })
      .where(
        and(
          eq(locks.projectId, projectId),
          eq(locks.status, "active"),
          lte(locks.expiresAt, now),
        ),
      );

    const [lock] = await tx
      .insert(locks)
      .values({
        id: randomUUID(),
        projectId,
        path: normalizedPath,
        ownerUserId,
        expiresAt: new Date(now.getTime() + lockDurationMs),
      })
      .onConflictDoNothing()
      .returning();

    if (!lock) {
      throw new LockConflictError();
    }
    return lock;
  });
}

export async function releaseLock(db: Database, lockId: string, ownerUserId: string) {
  const [lock] = await db.select().from(locks).where(eq(locks.id, lockId)).limit(1);
  if (!lock) {
    throw new LockNotFoundError();
  }
  if (lock.ownerUserId !== ownerUserId) {
    throw new LockOwnerError();
  }

  const [released] = await db
    .update(locks)
    .set({ status: "released", releasedAt: new Date() })
    .where(and(eq(locks.id, lockId), eq(locks.status, "active")))
    .returning();
  return released ?? lock;
}

export function listActiveLocks(db: Database, projectId: string) {
  return db
    .select()
    .from(locks)
    .where(and(eq(locks.projectId, projectId), eq(locks.status, "active")))
    .orderBy(asc(locks.path));
}
