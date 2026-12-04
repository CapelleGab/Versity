import Fastify, { type FastifyInstance } from "fastify";
import type { createDatabase } from "./db/client.js";
import { createSession, findUserByToken, revokeSession } from "./repositories/auth.js";
import { listProjectMembers, isProjectManager } from "./repositories/members.js";
import {
  acquireLock,
  heartbeatLock,
  listActiveLocks,
  listLockEvents,
  listProjectLockEvents,
  LockConflictError,
  LockInactiveError,
  LockNotFoundError,
  LockOwnerError,
  recoverLock,
  releaseLock,
} from "./repositories/locks.js";
import {
  addProjectMember,
  createProject,
  getProjectMembership,
  listProjects,
} from "./repositories/projects.js";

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

  app.get("/api/v1/auth/me", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    return user;
  });

  app.post("/api/v1/auth/logout", async (request, reply) => {
    const token = bearerToken(request.headers.authorization);
    if (token) {
      await revokeSession(db, token);
    }
    return reply.code(204).send();
  });

  app.get("/api/v1/projects", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    return listProjects(db, user.id);
  });

  app.post<{ Body: { name?: unknown; repository_url?: unknown } }>(
    "/api/v1/projects",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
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

      const project = await createProject(db, request.body.name, request.body.repository_url, user.id);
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
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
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
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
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
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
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

  app.post<{ Params: { projectId: string; lockId: string } }>(
    "/api/v1/projects/:projectId/locks/:lockId/heartbeat",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
      }
      try {
        const lock = await heartbeatLock(db, request.params.lockId, user.id);
        if (lock.projectId !== request.params.projectId) {
          return reply.code(404).send({ error: "lock not found" });
        }
        return reply.send(lock);
      } catch (error) {
        if (error instanceof LockNotFoundError) {
          return reply.code(404).send({ error: error.message });
        }
        if (error instanceof LockOwnerError) {
          return reply.code(403).send({ error: error.message });
        }
        if (error instanceof LockInactiveError) {
          return reply.code(409).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post<{ Params: { projectId: string; lockId: string } }>(
    "/api/v1/projects/:projectId/locks/:lockId/recover",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await isProjectManager(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project manager permission required" });
      }
      try {
        const lock = await recoverLock(db, request.params.lockId, user.id);
        if (lock.projectId !== request.params.projectId) {
          return reply.code(404).send({ error: "lock not found" });
        }
        return reply.code(204).send();
      } catch (error) {
        if (error instanceof LockNotFoundError) {
          return reply.code(404).send({ error: error.message });
        }
        if (error instanceof LockInactiveError) {
          return reply.code(409).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.get<{ Params: { projectId: string; lockId: string } }>(
    "/api/v1/projects/:projectId/locks/:lockId/events",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
      }
      return listLockEvents(db, request.params.lockId);
    },
  );

  app.get<{ Params: { projectId: string }; Querystring: { since?: string } }>(
    "/api/v1/projects/:projectId/events",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
      }

      const parsedSince = request.query.since ? new Date(request.query.since) : new Date(0);
      const since = Number.isNaN(parsedSince.getTime()) ? new Date(0) : parsedSince;
      const sent = new Set<string>();

      reply.hijack();
      reply.raw.writeHead(200, {
        "Cache-Control": "no-cache",
        Connection: "keep-alive",
        "Content-Type": "text/event-stream",
      });

      let cursor = since;
      let closed = false;
      const poll = async () => {
        if (closed) {
          return;
        }
        try {
          const events = await listProjectLockEvents(db, request.params.projectId, cursor);
          for (const event of events) {
            if (sent.has(event.id)) {
              continue;
            }
            sent.add(event.id);
            cursor = event.createdAt;
            reply.raw.write(`id: ${event.id}\ndata: ${JSON.stringify(event)}\n\n`);
          }
          reply.raw.write(": keepalive\n\n");
        } catch {
          closed = true;
          clearInterval(timer);
          reply.raw.end();
        }
      };

      const timer = setInterval(() => void poll(), 1000);
      request.raw.on("close", () => {
        closed = true;
        clearInterval(timer);
      });
      await poll();
    },
  );

  app.get<{ Params: { projectId: string } }>(
    "/api/v1/projects/:projectId/members",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
      }
      return listProjectMembers(db, request.params.projectId);
    },
  );

  app.post<{
    Params: { projectId: string };
    Body: { user_id?: unknown; role?: unknown };
  }>("/api/v1/projects/:projectId/members", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    if (!(await isProjectManager(db, request.params.projectId, user.id))) {
      return reply.code(403).send({ error: "project manager permission required" });
    }
    if (typeof request.body.user_id !== "string" || request.body.user_id.trim() === "") {
      return reply.code(400).send({ error: "user_id is required" });
    }
    const role = request.body.role === "admin" ? "admin" : "member";
    try {
      const [member] = await addProjectMember(db, request.params.projectId, request.body.user_id, role);
      return reply.code(201).send(member);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return reply.code(409).send({ error: "user is already a project member" });
      }
      throw error;
    }
  });
}

function isUniqueViolation(error: unknown) {
  return typeof error === "object" && error !== null && "code" in error && error.code === "23505";
}

async function authenticated(db: Database, authorization: string | undefined) {
  const token = bearerToken(authorization);
  return token === "" ? undefined : findUserByToken(db, token);
}

function bearerToken(authorization: string | undefined) {
  if (!authorization?.startsWith("Bearer ")) {
    return "";
  }
  return authorization.slice("Bearer ".length).trim();
}
