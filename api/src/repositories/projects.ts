import { randomUUID } from "node:crypto";
import { asc, and, eq } from "drizzle-orm";
import type { createDatabase } from "../db/client.js";
import { projectMembers, projects } from "../db/schema.js";

type Database = ReturnType<typeof createDatabase>["db"];

export function createProject(db: Database, name: string, repositoryUrl: string, ownerUserId: string) {
	return db.transaction(async (tx) => {
		const [project] = await tx
			.insert(projects)
			.values({ id: randomUUID(), name: name.trim(), repositoryUrl: repositoryUrl.trim() })
			.returning();
		await tx.insert(projectMembers).values({
			projectId: project.id,
			userId: ownerUserId,
			role: "owner",
		});
		return toProjectResponse(project);
	});
}

type ProjectRow = { id: string; name: string; repositoryUrl: string; createdAt: Date };

export function toProjectResponse(project: ProjectRow) {
	return {
		id: project.id,
		name: project.name,
		repository_url: project.repositoryUrl,
		created_at: project.createdAt.toISOString(),
	};
}

export async function listProjects(db: Database, userId: string) {
	const rows = await db
		.select({
			id: projects.id,
			name: projects.name,
			repositoryUrl: projects.repositoryUrl,
			createdAt: projects.createdAt,
		})
		.from(projects)
		.innerJoin(projectMembers, eq(projectMembers.projectId, projects.id))
		.where(eq(projectMembers.userId, userId))
		.orderBy(asc(projects.createdAt));
	return rows.map(toProjectResponse);
}

export async function getProjectMembership(db: Database, projectId: string, userId: string) {
	const [membership] = await db
		.select({ role: projectMembers.role })
		.from(projectMembers)
		.where(and(eq(projectMembers.projectId, projectId), eq(projectMembers.userId, userId)))
		.limit(1);
	return membership;
}

export async function addProjectMember(
	db: Database,
	projectId: string,
	userId: string,
	role: "admin" | "member",
) {
	const [member] = await db.insert(projectMembers).values({ projectId, userId, role }).returning();
	return { project_id: member.projectId, user_id: member.userId, role: member.role };
}
