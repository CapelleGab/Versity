import { and, eq } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { projectMembers, users } from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

export function listProjectMembers(db: Database, projectId: string) {
  return db
    .select({
      user_id: users.id,
      display_name: users.displayName,
      role: projectMembers.role,
    })
    .from(projectMembers)
    .innerJoin(users, eq(projectMembers.userId, users.id))
    .where(eq(projectMembers.projectId, projectId));
}

export async function isProjectManager(db: Database, projectId: string, userId: string) {
  const [membership] = await db
    .select({ role: projectMembers.role })
    .from(projectMembers)
    .where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
    .limit(1);
  return membership?.role === "owner" || membership?.role === "admin";
}
