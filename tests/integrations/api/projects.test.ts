import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApp } from "../../../api/src/app.js";
import { createDatabase } from "../../../api/src/db/client.js";
import { projects, sessions, users } from "../../../api/src/db/schema.js";

const databaseUrl = process.env.DATABASE_URL ?? "postgresql://versity:versity@localhost:5432/versity";
const database = createDatabase(databaseUrl);
const app = buildApp({ db: database.db });

beforeAll(async () => {
  await database.db.delete(projects);
  await database.db.delete(sessions);
  await database.db.delete(users);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await database.db.delete(projects);
  await database.db.delete(sessions);
  await database.db.delete(users);
  await database.pool.end();
});

describe("projects API", () => {
  it("creates and lists projects for an authenticated user", async () => {
    const login = await app.inject({
      method: "POST",
      url: "/api/v1/auth/login",
      payload: { display_name: `Integration User ${Date.now()}` },
    });
    expect(login.statusCode).toBe(201);

    const token = login.json().token as string;
    const create = await app.inject({
      method: "POST",
      url: "/api/v1/projects",
      headers: { authorization: `Bearer ${token}` },
      payload: {
        name: `Integration Project ${Date.now()}`,
        repository_url: "https://github.com/example/integration.git",
      },
    });
    expect(create.statusCode).toBe(201);

    const list = await app.inject({
      method: "GET",
      url: "/api/v1/projects",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(list.statusCode).toBe(200);
    expect(list.json()).toHaveLength(1);
  });
});
