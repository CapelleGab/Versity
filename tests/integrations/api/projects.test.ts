import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { bootstrapAdmin, createTestContext, registerInvitedUser, resetDatabase } from "./helpers.js";

const { database, app } = createTestContext();

beforeAll(async () => {
  await resetDatabase(database);
  await app.ready();
});

afterAll(async () => {
  await app.close();
  await resetDatabase(database);
  await database.pool.end();
});

describe("projects API", () => {
  it("creates and lists projects for an authenticated user", async () => {
    const { token } = await bootstrapAdmin(app, "Integration User");
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(me.statusCode).toBe(200);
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

    const secondLogin = await registerInvitedUser(app, token, "Second User");
    const secondToken = secondLogin.token;
    const secondUserId = secondLogin.user.id;
    const projectId = create.json().id as string;

    const addMember = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/members`,
      headers: { authorization: `Bearer ${token}` },
      payload: { user_id: secondUserId, role: "admin" },
    });
    expect(addMember.statusCode).toBe(201);

    const lockRequests = await Promise.all(
      [token, secondToken].map((candidateToken) =>
        app.inject({
          method: "POST",
          url: `/api/v1/projects/${projectId}/locks`,
          headers: { authorization: `Bearer ${candidateToken}` },
          payload: { path: "Content/Maps/Main.umap" },
        }),
      ),
    );
    expect(lockRequests.map((response) => response.statusCode).sort()).toEqual([201, 409]);

    const acquired = lockRequests.find((response) => response.statusCode === 201);
    const acquiredToken = lockRequests[0].statusCode === 201 ? token : secondToken;
    const recoveryToken = acquiredToken === token ? secondToken : token;
    const lockId = acquired?.json().id as string;
    const heartbeat = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/locks/${lockId}/heartbeat`,
      headers: { authorization: `Bearer ${acquiredToken}` },
    });
    expect(heartbeat.statusCode).toBe(200);

    const events = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/locks/${lockId}/events`,
      headers: { authorization: `Bearer ${token}` },
    });
    expect(events.statusCode).toBe(200);
    expect(events.json().map((event: { type: string }) => event.type)).toEqual([
      "acquired",
      "heartbeat",
    ]);

    const recover = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/locks/${lockId}/recover`,
      headers: { authorization: `Bearer ${recoveryToken}` },
    });
    expect(recover.statusCode).toBe(204);

    const logout = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(logout.statusCode).toBe(204);
    const revoked = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: { authorization: `Bearer ${token}` },
    });
    expect(revoked.statusCode).toBe(401);
  });
});
