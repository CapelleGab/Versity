import Fastify, { type FastifyInstance, type FastifyReply } from "fastify";
import type { createDatabase } from "./db/client.js";
import rateLimit from "@fastify/rate-limit";
import {
  acceptInvitation,
  bootstrapAdmin,
  BootstrapUnavailableError,
  bootstrapSecretMatches,
  createInvitation,
  createSessionForUser,
  findUserByToken,
  InvitationInvalidError,
  normalizeDisplayName,
  revokeSession,
  revokeUserSessions,
  userExists,
} from "./repositories/auth.js";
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
  toLockEventResponse,
} from "./repositories/locks.js";
import { InvalidAssetPathError, normalizeAssetPath } from "./asset-paths.js";
import {
  addProjectMember,
  createProject,
  getProjectMembership,
  listProjects,
} from "./repositories/projects.js";

type Database = ReturnType<typeof createDatabase>["db"];

export type AppOptions = {
  db?: Database;
  bootstrapSecret?: string;
  logger?: boolean;
  authRateLimitMax?: number;
};

const maxInvitationHours = 24 * 30;

export function buildApp(options: AppOptions = {}) {
  const app = Fastify({ logger: options.logger ?? true });

  app.register(rateLimit, { global: false });
  app.get("/health", async () => ({ status: "ok" }));

  const db = options.db;
  if (db) {
    app.register(async (instance) => registerDatabaseRoutes(instance, db, options));
  }

  return app;
}

function registerDatabaseRoutes(app: FastifyInstance, db: Database, options: AppOptions) {
  const authRateLimit = {
    rateLimit: { max: options.authRateLimitMax ?? 10, timeWindow: "1 minute" },
  };
  const bootstrapSecret = options.bootstrapSecret ?? "";

  app.post<{ Body: { bootstrap_secret?: unknown; display_name?: unknown } | undefined }>(
    "/api/v1/auth/bootstrap",
    { config: authRateLimit },
    async (request, reply) => {
      if (bootstrapSecret === "") {
        return reply.code(404).send({ error: "bootstrap is disabled on this server" });
      }
      if (!bootstrapSecretMatches(bootstrapSecret, request.body?.bootstrap_secret)) {
        return reply.code(401).send({ error: "invalid bootstrap secret" });
      }
      const displayName = normalizeDisplayName(request.body?.display_name);
      if (!displayName) {
        return reply.code(400).send({ error: "display_name must contain 1 to 100 characters" });
      }
      try {
        return reply.code(201).send(await bootstrapAdmin(db, displayName));
      } catch (error) {
        if (error instanceof BootstrapUnavailableError) {
          return reply.code(409).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post<{ Body: { invitation_code?: unknown; display_name?: unknown } | undefined }>(
    "/api/v1/auth/register",
    { config: authRateLimit },
    async (request, reply) => {
      const displayName = normalizeDisplayName(request.body?.display_name);
      if (!displayName) {
        return reply.code(400).send({ error: "display_name must contain 1 to 100 characters" });
      }
      if (typeof request.body?.invitation_code !== "string") {
        return reply.code(400).send({ error: "invitation_code is required" });
      }
      try {
        return reply.code(201).send(await acceptInvitation(db, request.body.invitation_code, displayName));
      } catch (error) {
        if (error instanceof InvitationInvalidError) {
          return reply.code(403).send({ error: error.message });
        }
        throw error;
      }
    },
  );

  app.post("/api/v1/auth/tokens", { config: authRateLimit }, async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    return reply.code(201).send(await createSessionForUser(db, user.id));
  });

  app.post("/api/v1/auth/logout-all", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    return { revoked: await revokeUserSessions(db, user.id) };
  });

  app.post<{ Body: { expires_in_hours?: unknown } | undefined }>(
    "/api/v1/invitations",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!user.is_admin) {
        return reply.code(403).send({ error: "server admin permission required" });
      }
      const hours = request.body?.expires_in_hours ?? 24 * 7;
      if (typeof hours !== "number" || !Number.isInteger(hours) || hours < 1 || hours > maxInvitationHours) {
        return reply.code(400).send({ error: `expires_in_hours must be an integer between 1 and ${maxInvitationHours}` });
      }
      return reply.code(201).send(await createInvitation(db, user.id, hours * 60 * 60 * 1000));
    },
  );

  app.delete<{ Params: { userId: string } }>("/api/v1/users/:userId/sessions", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    if (!user.is_admin) {
      return reply.code(403).send({ error: "server admin permission required" });
    }
    if (!(await userExists(db, request.params.userId))) {
      return reply.code(404).send({ error: "user not found" });
    }
    return { revoked: await revokeUserSessions(db, request.params.userId) };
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

  app.post<{ Body: { name?: unknown; repository_url?: unknown } | undefined }>(
    "/api/v1/projects",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      const name = request.body?.name;
      const repositoryUrl = request.body?.repository_url;
      if (typeof name !== "string" || name.trim() === "" || name.length > 200) {
        return reply.code(400).send({ error: "name must contain 1 to 200 characters" });
      }
      if (typeof repositoryUrl !== "string" || repositoryUrl.trim() === "" || repositoryUrl.length > 2048) {
        return reply.code(400).send({ error: "repository_url must contain 1 to 2048 characters" });
      }

      const project = await createProject(db, name, repositoryUrl, user.id);
      return reply.code(201).send(project);
    },
  );

  app.post<{ Params: { projectId: string }; Body: { path?: unknown } | undefined }>(
    "/api/v1/projects/:projectId/locks",
    async (request, reply) => {
      const user = await authenticated(db, request.headers.authorization);
      if (!user) {
        return reply.code(401).send({ error: "invalid bearer token" });
      }
      if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
        return reply.code(403).send({ error: "project membership required" });
      }
      try {
        const assetPath = normalizeAssetPath(request.body?.path);
        return reply.code(201).send(await acquireLock(db, request.params.projectId, assetPath, user.id));
      } catch (error) {
        if (error instanceof LockConflictError) {
          return reply.code(409).send({ error: error.message, lock: error.lock ?? null });
        }
        return sendLockError(reply, error);
      }
    },
  );

  app.get<{ Params: { projectId: string } }>("/api/v1/projects/:projectId/locks", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    if (!(await getProjectMembership(db, request.params.projectId, user.id))) {
      return reply.code(403).send({ error: "project membership required" });
    }
    return listActiveLocks(db, request.params.projectId);
  });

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
        await releaseLock(db, request.params.projectId, request.params.lockId, user.id);
        return reply.code(204).send();
      } catch (error) {
        return sendLockError(reply, error);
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
        return await heartbeatLock(db, request.params.projectId, request.params.lockId, user.id);
      } catch (error) {
        return sendLockError(reply, error);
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
        return reply.code(403).send({ error: "project owner or admin permission required" });
      }
      try {
        await recoverLock(db, request.params.projectId, request.params.lockId, user.id);
        return reply.code(204).send();
      } catch (error) {
        return sendLockError(reply, error);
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
      try {
        return await listLockEvents(db, request.params.projectId, request.params.lockId);
      } catch (error) {
        return sendLockError(reply, error);
      }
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
            reply.raw.write(`id: ${event.id}\ndata: ${JSON.stringify(toLockEventResponse(event))}\n\n`);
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
    Body: { user_id?: unknown; role?: unknown } | undefined;
  }>("/api/v1/projects/:projectId/members", async (request, reply) => {
    const user = await authenticated(db, request.headers.authorization);
    if (!user) {
      return reply.code(401).send({ error: "invalid bearer token" });
    }
    if (!(await isProjectManager(db, request.params.projectId, user.id))) {
      return reply.code(403).send({ error: "project manager permission required" });
    }
    const userId = request.body?.user_id;
    const role = request.body?.role ?? "member";
    if (typeof userId !== "string" || userId.trim() === "") {
      return reply.code(400).send({ error: "user_id is required" });
    }
    if (role !== "admin" && role !== "member") {
      return reply.code(400).send({ error: "role must be admin or member" });
    }
    if (!(await userExists(db, userId))) {
      return reply.code(404).send({ error: "user not found" });
    }
    try {
      const member = await addProjectMember(db, request.params.projectId, userId, role);
      return reply.code(201).send(member);
    } catch (error) {
      if (isUniqueViolation(error)) {
        return reply.code(409).send({ error: "user is already a project member" });
      }
      throw error;
    }
  });
}

function sendLockError(reply: FastifyReply, error: unknown) {
  if (error instanceof InvalidAssetPathError) {
    return reply.code(400).send({ error: error.message });
  }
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
