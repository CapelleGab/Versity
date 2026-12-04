import { randomUUID } from "node:crypto";
import { and, asc, eq, gte, lte } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { lockEvents, locks } from "../db/schema.js";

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

export class LockInactiveError extends Error {
  constructor() {
    super("lock is no longer active");
    this.name = "LockInactiveError";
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
    const expiredLocks = await tx
      .update(locks)
      .set({ status: "expired", releasedAt: now })
      .where(
        and(
          eq(locks.projectId, projectId),
          eq(locks.status, "active"),
          lte(locks.expiresAt, now),
        ),
      )
      .returning({ id: locks.id, projectId: locks.projectId });

    for (const expired of expiredLocks) {
      await tx.insert(lockEvents).values({
        id: randomUUID(),
        lockId: expired.id,
        projectId: expired.projectId,
        type: "expired",
      });
    }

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
    await tx.insert(lockEvents).values({
      id: randomUUID(),
      lockId: lock.id,
      projectId: lock.projectId,
      actorUserId: ownerUserId,
      type: "acquired",
    });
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
  if (!released) {
    return lock;
  }
  await db.insert(lockEvents).values({
    id: randomUUID(),
    lockId: released.id,
    projectId: released.projectId,
    actorUserId: ownerUserId,
    type: "released",
  });
  return released;
}

export async function heartbeatLock(db: Database, lockId: string, ownerUserId: string) {
  const [lock] = await db.select().from(locks).where(eq(locks.id, lockId)).limit(1);
  if (!lock) {
    throw new LockNotFoundError();
  }
  if (lock.ownerUserId !== ownerUserId) {
    throw new LockOwnerError();
  }
  if (lock.status !== "active") {
    throw new LockInactiveError();
  }

  const [updated] = await db
    .update(locks)
    .set({ expiresAt: new Date(Date.now() + lockDurationMs) })
    .where(and(eq(locks.id, lockId), eq(locks.status, "active")))
    .returning();
  if (!updated) {
    throw new LockInactiveError();
  }
  await db.insert(lockEvents).values({
    id: randomUUID(),
    lockId: updated.id,
    projectId: updated.projectId,
    actorUserId: ownerUserId,
    type: "heartbeat",
  });
  return updated;
}

export async function recoverLock(db: Database, lockId: string, actorUserId: string) {
  const [lock] = await db.select().from(locks).where(eq(locks.id, lockId)).limit(1);
  if (!lock) {
    throw new LockNotFoundError();
  }
  if (lock.status !== "active") {
    throw new LockInactiveError();
  }

  const [recovered] = await db
    .update(locks)
    .set({ status: "recovered", releasedAt: new Date() })
    .where(and(eq(locks.id, lockId), eq(locks.status, "active")))
    .returning();
  if (!recovered) {
    throw new LockInactiveError();
  }
  await db.insert(lockEvents).values({
    id: randomUUID(),
    lockId: recovered.id,
    projectId: recovered.projectId,
    actorUserId,
    type: "recovered",
  });
  return recovered;
}

export function listLockEvents(db: Database, lockId: string) {
  return db.select().from(lockEvents).where(eq(lockEvents.lockId, lockId)).orderBy(asc(lockEvents.createdAt));
}

export function listProjectLockEvents(db: Database, projectId: string, since: Date) {
  return db
    .select()
    .from(lockEvents)
    .where(and(eq(lockEvents.projectId, projectId), gte(lockEvents.createdAt, since)))
    .orderBy(asc(lockEvents.createdAt));
}

export function listActiveLocks(db: Database, projectId: string) {
  return db
    .select()
    .from(locks)
    .where(and(eq(locks.projectId, projectId), eq(locks.status, "active")))
    .orderBy(asc(locks.path));
}
