import {
  createHash,
  randomBytes,
  randomUUID,
  timingSafeEqual,
} from "node:crypto";
import { and, eq, gt, isNull, lt, sql } from "drizzle-orm";
import { invitations, sessions, users } from "../db/schema.js";
import type { createDatabase } from "../db/client.js";

type Database = ReturnType<typeof createDatabase>["db"];
type Transaction = Parameters<Parameters<Database["transaction"]>[0]>[0];

export const sessionDurationMs = 1000 * 60 * 60 * 24 * 30;
export const defaultInvitationDurationMs = 1000 * 60 * 60 * 24 * 7;
export const maxDisplayNameLength = 100;

const tokenPrefix = "vst_";
const invitationPrefix = "vsi_";
const secretPattern = /^[A-Za-z0-9_-]{43}$/;
const bootstrapLockKey = 727_001;

export class BootstrapUnavailableError extends Error {
  constructor() {
    super("server is already bootstrapped");
  }
}

export class InvitationInvalidError extends Error {
  constructor() {
    super("invitation code is invalid, expired or already used");
  }
}

export type AuthenticatedUser = {
  id: string;
  display_name: string;
  is_admin: boolean;
};

export function normalizeDisplayName(value: unknown) {
  if (typeof value !== "string") {
    return undefined;
  }
  const displayName = value.trim().replace(/\s+/g, " ");
  if (displayName === "" || displayName.length > maxDisplayNameLength) {
    return undefined;
  }
  return displayName;
}

export function isWellFormedToken(token: string) {
  return hasSecretFormat(token, tokenPrefix);
}

export function isWellFormedInvitationCode(code: string) {
  return hasSecretFormat(code, invitationPrefix);
}

export function bootstrapSecretMatches(expected: string, provided: unknown) {
  if (typeof provided !== "string" || expected === "") {
    return false;
  }
  return timingSafeEqual(
    Buffer.from(hashSecret(expected), "hex"),
    Buffer.from(hashSecret(provided), "hex"),
  );
}

export async function bootstrapAdmin(db: Database, displayName: string) {
  return db.transaction(async (tx) => {
    await tx.execute(sql`select pg_advisory_xact_lock(${bootstrapLockKey})`);
    const [existing] = await tx.select({ id: users.id }).from(users).limit(1);
    if (existing) {
      throw new BootstrapUnavailableError();
    }
    return createUserWithSession(tx, displayName, true);
  });
}

export async function createInvitation(
  db: Database,
  createdByUserId: string,
  durationMs = defaultInvitationDurationMs,
) {
  const code = generateSecret(invitationPrefix);
  const expiresAt = new Date(Date.now() + durationMs);
  await db.insert(invitations).values({
    codeHash: hashSecret(code),
    createdByUserId,
    expiresAt,
  });
  return { code, expires_at: expiresAt.toISOString() };
}

export async function acceptInvitation(
  db: Database,
  code: string,
  displayName: string,
) {
  if (!isWellFormedInvitationCode(code)) {
    throw new InvitationInvalidError();
  }
  return db.transaction(async (tx) => {
    const now = new Date();
    const [invitation] = await tx
      .update(invitations)
      .set({ usedAt: now })
      .where(
        and(
          eq(invitations.codeHash, hashSecret(code)),
          isNull(invitations.usedAt),
          gt(invitations.expiresAt, now),
        ),
      )
      .returning({ codeHash: invitations.codeHash });
    if (!invitation) {
      throw new InvitationInvalidError();
    }
    const result = await createUserWithSession(tx, displayName, false);
    await tx
      .update(invitations)
      .set({ usedByUserId: result.user.id })
      .where(eq(invitations.codeHash, invitation.codeHash));
    return result;
  });
}

export async function createSessionForUser(
  db: Database | Transaction,
  userId: string,
) {
  const token = generateSecret(tokenPrefix);
  const expiresAt = new Date(Date.now() + sessionDurationMs);
  await db
    .insert(sessions)
    .values({ tokenHash: hashSecret(token), userId, expiresAt });
  return { token, expires_at: expiresAt.toISOString() };
}

export async function findUserByToken(
  db: Database,
  token: string,
): Promise<AuthenticatedUser | undefined> {
  if (!isWellFormedToken(token)) {
    return undefined;
  }
  const [result] = await db
    .select({
      id: users.id,
      display_name: users.displayName,
      is_admin: users.isAdmin,
    })
    .from(sessions)
    .innerJoin(users, eq(sessions.userId, users.id))
    .where(
      and(
        eq(sessions.tokenHash, hashSecret(token)),
        gt(sessions.expiresAt, new Date()),
      ),
    )
    .limit(1);

  return result;
}

export function revokeSession(db: Database, token: string) {
  return db.delete(sessions).where(eq(sessions.tokenHash, hashSecret(token)));
}

export async function revokeUserSessions(db: Database, userId: string) {
  const revoked = await db
    .delete(sessions)
    .where(eq(sessions.userId, userId))
    .returning({ tokenHash: sessions.tokenHash });
  return revoked.length;
}

export async function userExists(db: Database, userId: string) {
  const [user] = await db
    .select({ id: users.id })
    .from(users)
    .where(eq(users.id, userId))
    .limit(1);
  return user !== undefined;
}

export async function deleteExpiredCredentials(db: Database, now = new Date()) {
  const expiredSessions = await db
    .delete(sessions)
    .where(lt(sessions.expiresAt, now))
    .returning({ tokenHash: sessions.tokenHash });
  const expiredInvitations = await db
    .delete(invitations)
    .where(and(lt(invitations.expiresAt, now), isNull(invitations.usedAt)))
    .returning({ codeHash: invitations.codeHash });
  return {
    sessions: expiredSessions.length,
    invitations: expiredInvitations.length,
  };
}

async function createUserWithSession(
  tx: Transaction,
  displayName: string,
  isAdmin: boolean,
) {
  const user = { id: randomUUID(), displayName, isAdmin };
  await tx.insert(users).values(user);
  const session = await createSessionForUser(tx, user.id);
  return {
    user: {
      id: user.id,
      display_name: user.displayName,
      is_admin: user.isAdmin,
    },
    ...session,
  };
}

function generateSecret(prefix: string) {
  return prefix + randomBytes(32).toString("base64url");
}

function hasSecretFormat(value: string, prefix: string) {
  return (
    value.startsWith(prefix) && secretPattern.test(value.slice(prefix.length))
  );
}

function hashSecret(secret: string) {
  return createHash("sha256").update(secret).digest("hex");
}
