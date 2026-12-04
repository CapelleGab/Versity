import { randomUUID } from "node:crypto";
import { asc } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { projects } from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

export function createProject(db: Database, name: string, repositoryUrl: string) {
  return db
    .insert(projects)
    .values({ id: randomUUID(), name: name.trim(), repositoryUrl: repositoryUrl.trim() })
    .returning();
}

export function listProjects(db: Database) {
  return db.select().from(projects).orderBy(asc(projects.createdAt));
}
