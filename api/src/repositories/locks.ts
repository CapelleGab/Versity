import { randomUUID } from "node:crypto";
import { and, asc, eq, gte } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { lockEvents, locks, users } from "../db/schema.js";
import type { NormalizedAssetPath } from "../asset-paths.js";

type Database = ReturnType<typeof createDatabase>["db"];
type LockRow = typeof locks.$inferSelect;
type LockEventRow = typeof lockEvents.$inferSelect;

/**
 * Locks never expire on their own: a crashed editor must not silently free an asset.
 * A lock without heartbeat for this long is only reported as stale so that a project
 * owner or admin can deliberately recover it.
 */
export const lockStaleAfterMs = 1000 * 60 * 60 * 24;

export class LockConflictError extends Error {
  constructor(readonly lock?: ReturnType<typeof toLockResponse>) {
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
    super("only the lock owner can perform this operation");
    this.name = "LockOwnerError";
  }
}

export class LockInactiveError extends Error {
  constructor() {
    super("lock is no longer active");
    this.name = "LockInactiveError";
  }
}

export function toLockResponse(
  lock: LockRow & { ownerDisplayName?: string | null },
  now = new Date(),
) {
  return {
    id: lock.id,
    project_id: lock.projectId,
    path: lock.path,
    owner_user_id: lock.ownerUserId,
    owner_display_name: lock.ownerDisplayName ?? null,
    status: lock.status,
    acquired_at: lock.acquiredAt.toISOString(),
    last_heartbeat_at: lock.lastHeartbeatAt.toISOString(),
    released_at: lock.releasedAt?.toISOString() ?? null,
    stale:
      lock.status === "active" &&
      now.getTime() - lock.lastHeartbeatAt.getTime() >= lockStaleAfterMs,
  };
}

export function toLockEventResponse(event: LockEventRow) {
  return {
    id: event.id,
    lock_id: event.lockId,
    project_id: event.projectId,
    actor_user_id: event.actorUserId,
    type: event.type,
    created_at: event.createdAt.toISOString(),
  };
}

export async function acquireLock(
  db: Database,
  projectId: string,
  assetPath: NormalizedAssetPath,
  ownerUserId: string,
) {
  const lock = await db.transaction(async (tx) => {
    const [created] = await tx
      .insert(locks)
      .values({
        id: randomUUID(),
        projectId,
        path: assetPath.path,
        pathKey: assetPath.key,
        ownerUserId,
      })
      .onConflictDoNothing()
      .returning();
    if (!created) {
      return undefined;
    }
    await insertEvent(tx, created, ownerUserId, "acquired");
    return created;
  });

  if (!lock) {
    throw new LockConflictError(
      await findActiveLockByPath(db, projectId, assetPath.key),
    );
  }
  return toLockResponse(lock);
}

export async function releaseLock(
  db: Database,
  projectId: string,
  lockId: string,
  actorUserId: string,
) {
  return db.transaction(async (tx) => {
    const lock = await findProjectLock(tx, projectId, lockId);
    if (lock.ownerUserId !== actorUserId) {
      throw new LockOwnerError();
    }
    const [released] = await tx
      .update(locks)
      .set({ status: "released", releasedAt: new Date() })
      .where(and(eq(locks.id, lockId), eq(locks.status, "active")))
      .returning();
    if (!released) {
      throw new LockInactiveError();
    }
    await insertEvent(tx, released, actorUserId, "released");
    return toLockResponse(released);
  });
}

/** Refreshes the liveness of a lock. Heartbeats are not written to the audit trail. */
export async function heartbeatLock(
  db: Database,
  projectId: string,
  lockId: string,
  actorUserId: string,
) {
  const lock = await findProjectLock(db, projectId, lockId);
  if (lock.ownerUserId !== actorUserId) {
    throw new LockOwnerError();
  }
  const [updated] = await db
    .update(locks)
    .set({ lastHeartbeatAt: new Date() })
    .where(
      and(
        eq(locks.id, lockId),
        eq(locks.ownerUserId, actorUserId),
        eq(locks.status, "active"),
      ),
    )
    .returning();
  if (!updated) {
    throw new LockInactiveError();
  }
  return toLockResponse(updated);
}

/** Forcefully frees a lock held by someone else. Authorization is checked by the caller. */
export async function recoverLock(
  db: Database,
  projectId: string,
  lockId: string,
  actorUserId: string,
) {
  return db.transaction(async (tx) => {
    await findProjectLock(tx, projectId, lockId);
    const [recovered] = await tx
      .update(locks)
      .set({ status: "recovered", releasedAt: new Date() })
      .where(and(eq(locks.id, lockId), eq(locks.status, "active")))
      .returning();
    if (!recovered) {
      throw new LockInactiveError();
    }
    await insertEvent(tx, recovered, actorUserId, "recovered");
    return toLockResponse(recovered);
  });
}

export async function listLockEvents(
  db: Database,
  projectId: string,
  lockId: string,
) {
  await findProjectLock(db, projectId, lockId);
  const events = await db
    .select()
    .from(lockEvents)
    .where(
      and(eq(lockEvents.projectId, projectId), eq(lockEvents.lockId, lockId)),
    )
    .orderBy(asc(lockEvents.createdAt), asc(lockEvents.id));
  return events.map(toLockEventResponse);
}

export function listProjectLockEvents(
  db: Database,
  projectId: string,
  since: Date,
) {
  return db
    .select()
    .from(lockEvents)
    .where(
      and(eq(lockEvents.projectId, projectId), gte(lockEvents.createdAt, since)),
    )
    .orderBy(asc(lockEvents.createdAt), asc(lockEvents.id));
}

export async function listActiveLocks(db: Database, projectId: string) {
  const now = new Date();
  const rows = await activeLocksQuery(db).where(
    and(eq(locks.projectId, projectId), eq(locks.status, "active")),
  );
  return rows.map((row) => toLockResponse(row, now));
}

async function findActiveLockByPath(
  db: Database,
  projectId: string,
  pathKey: string,
) {
  const [row] = await activeLocksQuery(db)
    .where(
      and(
        eq(locks.projectId, projectId),
        eq(locks.pathKey, pathKey),
        eq(locks.status, "active"),
      ),
    )
    .limit(1);
  return row ? toLockResponse(row) : undefined;
}

function activeLocksQuery(db: Database) {
  return db
    .select({
      id: locks.id,
      projectId: locks.projectId,
      path: locks.path,
      pathKey: locks.pathKey,
      ownerUserId: locks.ownerUserId,
      status: locks.status,
      acquiredAt: locks.acquiredAt,
      lastHeartbeatAt: locks.lastHeartbeatAt,
      releasedAt: locks.releasedAt,
      ownerDisplayName: users.displayName,
    })
    .from(locks)
    .innerJoin(users, eq(users.id, locks.ownerUserId))
    .orderBy(asc(locks.path))
    .$dynamic();
}

async function findProjectLock(
  db: Pick<Database, "select">,
  projectId: string,
  lockId: string,
) {
  const [lock] = await db
    .select()
    .from(locks)
    .where(and(eq(locks.id, lockId), eq(locks.projectId, projectId)))
    .limit(1);
  if (!lock) {
    throw new LockNotFoundError();
  }
  return lock;
}

async function insertEvent(
  db: Pick<Database, "insert">,
  lock: LockRow,
  actorUserId: string,
  type: "acquired" | "released" | "recovered",
) {
  await db.insert(lockEvents).values({
    id: randomUUID(),
    lockId: lock.id,
    projectId: lock.projectId,
    actorUserId,
    type,
  });
}
