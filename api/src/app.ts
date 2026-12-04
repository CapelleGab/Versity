import Fastify, { type FastifyInstance } from "fastify";
import type { createDatabase } from "./db/client.js";
import { createSession, findUserByToken } from "./repositories/auth.js";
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
}

async function authenticated(db: Database, authorization: string | undefined) {
  if (!authorization?.startsWith("Bearer ")) {
    return false;
  }
  const token = authorization.slice("Bearer ".length).trim();
  return token !== "" && Boolean(await findUserByToken(db, token));
}
