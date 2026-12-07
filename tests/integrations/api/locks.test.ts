import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { locks } from "../../../api/src/db/schema.js";
import { lockStaleAfterMs } from "../../../api/src/repositories/locks.js";
import {
  bearer,
  bootstrapAdmin,
  createTestContext,
  registerInvitedUser,
  resetDatabase,
  type TestUser,
} from "./helpers.js";

const { database, app } = createTestContext();

let owner: TestUser;
let member: TestUser;
let outsider: TestUser;
let projectId: string;
let otherProjectId: string;

async function createProject(token: string, name: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/projects",
    headers: bearer(token),
    payload: { name, repository_url: "https://github.com/example/game.git" },
  });
  expect(response.statusCode).toBe(201);
  return response.json().id as string;
}

async function lock(token: string, path: unknown, project = projectId) {
  return app.inject({
    method: "POST",
    url: `/api/v1/projects/${project}/locks`,
    headers: bearer(token),
    payload: { path },
  });
}

beforeEach(async () => {
  await resetDatabase(database);
  owner = await bootstrapAdmin(app, "Owner");
  member = await registerInvitedUser(app, owner.token, "Member");
  outsider = await registerInvitedUser(app, owner.token, "Outsider");
  projectId = await createProject(owner.token, "Game");
  otherProjectId = await createProject(outsider.token, "Other Game");
  const added = await app.inject({
    method: "POST",
    url: `/api/v1/projects/${projectId}/members`,
    headers: bearer(owner.token),
    payload: { user_id: member.user.id },
  });
  expect(added.statusCode).toBe(201);
});

afterAll(async () => {
  await app.close();
  await resetDatabase(database);
  await database.pool.end();
});

describe("lock acquisition", () => {
  it("grants a single lock among many concurrent requests", async () => {
    const responses = await Promise.all(
      Array.from({ length: 10 }, (_, index) =>
        lock(
          index % 2 === 0 ? owner.token : member.token,
          "Content/Maps/Main.umap",
        ),
      ),
    );
    const statuses = responses.map((response) => response.statusCode);
    expect(statuses.filter((status) => status === 201)).toHaveLength(1);
    expect(statuses.filter((status) => status === 409)).toHaveLength(9);
  });

  it("treats path spelling and casing variants as the same asset", async () => {
    const first = await lock(owner.token, "Content/Characters/Hero.uasset");
    expect(first.statusCode).toBe(201);
    expect(first.json()).toMatchObject({
      path: "Content/Characters/Hero.uasset",
      owner_user_id: owner.user.id,
    });

    for (const variant of [
      "content\\characters\\HERO.uasset",
      "./Content//Characters/Hero.uasset",
    ]) {
      const conflict = await lock(member.token, variant);
      expect(conflict.statusCode).toBe(409);
      expect(conflict.json().lock).toMatchObject({
        owner_user_id: owner.user.id,
        owner_display_name: "Owner",
      });
    }
  });

  it("rejects invalid paths and missing bodies with 400", async () => {
    for (const path of [
      "../outside.uasset",
      "/absolute.uasset",
      "",
      undefined,
    ]) {
      expect((await lock(owner.token, path)).statusCode).toBe(400);
    }
    const noBody = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/locks`,
      headers: bearer(owner.token),
    });
    expect(noBody.statusCode).toBe(400);
  });

  it("allows the same path in different projects", async () => {
    expect((await lock(owner.token, "Content/Hero.uasset")).statusCode).toBe(
      201,
    );
    expect(
      (await lock(outsider.token, "Content/Hero.uasset", otherProjectId))
        .statusCode,
    ).toBe(201);
  });
});

describe("lock ownership", () => {
  it("never expires an abandoned lock but reports it as stale", async () => {
    expect((await lock(owner.token, "Content/Hero.uasset")).statusCode).toBe(201);
    await database.db
      .update(locks)
      .set({ lastHeartbeatAt: new Date(Date.now() - lockStaleAfterMs - 1000) });

    expect((await lock(member.token, "Content/Hero.uasset")).statusCode).toBe(
      409,
    );
    const list = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/locks`,
      headers: bearer(member.token),
    });
    expect(list.json()).toEqual([
      expect.objectContaining({ path: "Content/Hero.uasset", stale: true }),
    ]);
  });

  it("lets only the owner heartbeat and release a lock", async () => {
    const lockId = (await lock(owner.token, "Content/Hero.uasset")).json()
      .id as string;
    const base = `/api/v1/projects/${projectId}/locks/${lockId}`;

    const foreignHeartbeat = await app.inject({
      method: "POST",
      url: `${base}/heartbeat`,
      headers: bearer(member.token),
    });
    expect(foreignHeartbeat.statusCode).toBe(403);
    const foreignRelease = await app.inject({
      method: "DELETE",
      url: base,
      headers: bearer(member.token),
    });
    expect(foreignRelease.statusCode).toBe(403);

    const heartbeat = await app.inject({
      method: "POST",
      url: `${base}/heartbeat`,
      headers: bearer(owner.token),
    });
    expect(heartbeat.statusCode).toBe(200);
    expect(heartbeat.json().stale).toBe(false);

    expect(
      (
        await app.inject({
          method: "DELETE",
          url: base,
          headers: bearer(owner.token),
        })
      ).statusCode,
    ).toBe(204);
    expect(
      (
        await app.inject({
          method: "DELETE",
          url: base,
          headers: bearer(owner.token),
        })
      ).statusCode,
    ).toBe(409);
    expect(
      (
        await app.inject({
          method: "POST",
          url: `${base}/heartbeat`,
          headers: bearer(owner.token),
        })
      ).statusCode,
    ).toBe(409);
    expect((await lock(member.token, "Content/Hero.uasset")).statusCode).toBe(
      201,
    );
  });

  it("lets only project owners and admins recover a lock", async () => {
    const lockId = (await lock(member.token, "Content/Hero.uasset")).json()
      .id as string;
    const url = `/api/v1/projects/${projectId}/locks/${lockId}/recover`;

    expect(
      (await app.inject({ method: "POST", url, headers: bearer(member.token) }))
        .statusCode,
    ).toBe(403);
    expect(
      (await app.inject({ method: "POST", url, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(204);
    expect(
      (await app.inject({ method: "POST", url, headers: bearer(owner.token) }))
        .statusCode,
    ).toBe(409);

    const events = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/locks/${lockId}/events`,
      headers: bearer(member.token),
    });
    expect(events.json()).toEqual([
      expect.objectContaining({
        type: "acquired",
        actor_user_id: member.user.id,
      }),
      expect.objectContaining({
        type: "recovered",
        actor_user_id: owner.user.id,
      }),
    ]);
  });
});

describe("project isolation", () => {
  it("hides locks and events from non-members", async () => {
    const lockId = (await lock(owner.token, "Content/Hero.uasset")).json()
      .id as string;
    for (const [method, url] of [
      ["GET", `/api/v1/projects/${projectId}/locks`],
      ["POST", `/api/v1/projects/${projectId}/locks`],
      ["GET", `/api/v1/projects/${projectId}/locks/${lockId}/events`],
      ["DELETE", `/api/v1/projects/${projectId}/locks/${lockId}`],
    ] as const) {
      const response = await app.inject({
        method,
        url,
        headers: bearer(outsider.token),
        payload: { path: "x.uasset" },
      });
      expect(response.statusCode).toBe(403);
    }
  });

  it("does not let a manager of another project recover or read a lock through their project", async () => {
    const lockId = (await lock(owner.token, "Content/Hero.uasset")).json()
      .id as string;
    const otherBase = `/api/v1/projects/${otherProjectId}/locks/${lockId}`;

    expect(
      (
        await app.inject({
          method: "POST",
          url: `${otherBase}/recover`,
          headers: bearer(outsider.token),
        })
      ).statusCode,
    ).toBe(404);
    expect(
      (
        await app.inject({
          method: "GET",
          url: `${otherBase}/events`,
          headers: bearer(outsider.token),
        })
      ).statusCode,
    ).toBe(404);

    const list = await app.inject({
      method: "GET",
      url: `/api/v1/projects/${projectId}/locks`,
      headers: bearer(owner.token),
    });
    expect(list.json()).toEqual([
      expect.objectContaining({ id: lockId, status: "active" }),
    ]);
  });

  it("validates member roles", async () => {
    const response = await app.inject({
      method: "POST",
      url: `/api/v1/projects/${projectId}/members`,
      headers: bearer(owner.token),
      payload: { user_id: outsider.user.id, role: "owner" },
    });
    expect(response.statusCode).toBe(400);
  });
});
