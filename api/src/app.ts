import Fastify, { type FastifyInstance } from "fastify";
import type { createDatabase } from "./db/client.js";
import { createSession, findUserByToken } from "./repositories/auth.js";
import {
  acquireLock,
  listActiveLocks,
  LockConflictError,
  LockNotFoundError,
  LockOwnerError,
  releaseLock,
} from "./repositories/locks.js";
import { createProject, listProjects } from "./repositories/projects.js";

type Database = ReturnType<typeof createDatabase>["db"];

export function buildApp(options: { db?: Database } = {}) {
  const app = Fastify({ logger: true });

  app.get("/health", async () => ({ status: "ok" }));

  if (options.db) {
    registerDatabaseRoutes(app, options.db);
  }

  return app;
}

function registerDatabaseRoutes(app: FastifyInstance, db: Database) {
  app.post<{ Body: { display_name?: unknown } }>("/api/v1/auth/login", async (request, reply) => {
    if (typeof request.body.display_name !== "string" || request.body.display_name.trim() === "") {
      return reply.code(400).send({ error: "display_name is required" });
    }

    const result = await createSession(db, request.body.display_name);
    return reply.code(201).send(result);
  });

  app.get("/api/v1/projects", async (request, reply) => {
    if (!(await authenticated(db, request.headers.authorization))) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    return listProjects(db);
  });

  app.post<{ Body: { name?: unknown; repository_url?: unknown } }>(
    "/api/v1/projects",
    async (request, reply) => {
      if (!(await authenticated(db, request.headers.authorization))) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (typeof request.body.name !== "string" || request.body.name.trim() === "") {
        return reply.code(400).send({ error: "name is required" });
      }
      if (
        typeof request.body.repository_url !== "string" ||
        request.body.repository_url.trim() === ""
      ) {
        return reply.code(400).send({ error: "repository_url is required" });
      }

      const [project] = await createProject(db, request.body.name, request.body.repository_url);
      return reply.code(201).send(project);
    },
  );

  app.post<{ Params: { projectId: string }; Body: { path?: unknown } }>(
    "/api/v1/projects/:projectId/locks",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (typeof request.body.path !== "string" || request.body.path.trim() === "") {
        return reply.code(400).send({ error: "path is required" });
      }

      try {
        const lock = await acquireLock(db, request.params.projectId, request.body.path, user.id);
        return reply.code(201).send(lock);
      } catch (error) {
        if (error instanceof LockConflictError) {
          return reply.code(409).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/locks",
    async (request, reply) => {
      if (!(await authenticated(db, request.headers.authorization))) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      return listActiveLocks(db, request.params.projectId);
    },
  );

  app.delete<{ Params: { projectId: string; lockId: string } }>(
    "/api/v1/projects/:projectId/locks/:lockId",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }

      try {
        const lock = await releaseLock(db, request.params.lockId, user.id);
        if (lock.projectId !== request.params.projectId) {
          return reply.code(404).send({ error: "lock not found" });
        }
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof LockNotFoundError) {
          return reply.code(404).send({ error: error.message });
        }
        if (error instanceof LockOwnerError) {
          return reply.code(403).send({ error: error.message });
        }
        throw error;
      }
    },
  );
}

async function authenticated(db: Database, authorization: string | undefined) {
  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }
  const token = authorization.slice("Bearer ".length).trim();
  return token === "" ? undefined : findUserByToken(db, token);
}
