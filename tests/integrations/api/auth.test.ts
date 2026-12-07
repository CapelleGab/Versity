import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { deleteExpiredCredentials } from "../../../api/src/repositories/auth.js";
import { invitations, sessions } from "../../../api/src/db/schema.js";
import {
  bearer,
  bootstrapAdmin,
  createInvitationCode,
  createTestContext,
  registerInvitedUser,
  resetDatabase,
  testBootstrapSecret,
} from "./helpers.js";

const { database, app } = createTestContext();

beforeEach(async () => {
  await resetDatabase(database);
});

afterAll(async () => {
  await app.close();
  await resetDatabase(database);
  await database.pool.end();
});

describe("auth bootstrap", () => {
  it("rejects a wrong bootstrap secret", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/bootstrap",
      payload: { bootstrap_secret: "wrong-secret", display_name: "Mallory" },
    });
    expect(response.statusCode).toBe(401);
  });

  it("creates exactly one admin even with concurrent requests", async () => {
    const responses = await Promise.all(
      ["Alice", "Bob", "Carol"].map((displayName) =>
        app.inject({
          method: "POST",
          url: "/api/v1/auth/bootstrap",
          payload: {
            bootstrap_secret: testBootstrapSecret,
            display_name: displayName,
          },
        }),
      ),
    );
    expect(responses.map((response) => response.statusCode).sort()).toEqual([
      201, 409, 409,
    ]);
    const created = responses
      .find((response) => response.statusCode === 201)
      ?.json();
    expect(created.user.is_admin).toBe(true);
    expect(created.token).toMatch(/^vst_/);
  });

  it("is disabled when no bootstrap secret is configured", async () => {
    const context = createTestContext({ bootstrapSecret: "" });
    const response = await context.app.inject({
      method: "POST",
      url: "/api/v1/auth/bootstrap",
      payload: { bootstrap_secret: "", display_name: "Alice" },
    });
    expect(response.statusCode).toBe(404);
    await context.app.close();
    await context.database.pool.end();
  });

  it("validates the display name", async () => {
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/auth/bootstrap",
      payload: { bootstrap_secret: testBootstrapSecret, display_name: "   " },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("invitations", () => {
  it("lets only server admins create invitations", async () => {
    const admin = await bootstrapAdmin(app);
    const member = await registerInvitedUser(app, admin.token, "Member");
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/invitations",
      headers: bearer(member.token),
    });
    expect(response.statusCode).toBe(403);
    expect(member.user.is_admin).toBe(false);
  });

  it("accepts an invitation only once, even concurrently", async () => {
    const admin = await bootstrapAdmin(app);
    const code = await createInvitationCode(app, admin.token);
    const responses = await Promise.all(
      ["First", "Second"].map((displayName) =>
        app.inject({
          method: "POST",
          url: "/api/v1/auth/register",
          payload: { invitation_code: code, display_name: displayName },
        }),
      ),
    );
    expect(responses.map((response) => response.statusCode).sort()).toEqual([
      201, 403,
    ]);
  });

  it("rejects expired and malformed invitations", async () => {
    const admin = await bootstrapAdmin(app);
    const code = await createInvitationCode(app, admin.token);
    await database.db
      .update(invitations)
      .set({ expiresAt: new Date(Date.now() - 1000) });

    const expired = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { invitation_code: code, display_name: "Late" },
    });
    expect(expired.statusCode).toBe(403);

    const malformed = await app.inject({
      method: "POST",
      url: "/api/v1/auth/register",
      payload: { invitation_code: "vsi_short", display_name: "Late" },
    });
    expect(malformed.statusCode).toBe(403);
  });

  it("validates the invitation duration", async () => {
    const admin = await bootstrapAdmin(app);
    const response = await app.inject({
      method: "POST",
      url: "/api/v1/invitations",
      headers: bearer(admin.token),
      payload: { expires_in_hours: 0 },
    });
    expect(response.statusCode).toBe(400);
  });
});

describe("sessions", () => {
  it("keeps a stable identity across tokens", async () => {
    const admin = await bootstrapAdmin(app);
    const created = await app.inject({
      method: "POST",
      url: "/api/v1/auth/tokens",
      headers: bearer(admin.token),
    });
    expect(created.statusCode).toBe(201);
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: bearer(created.json().token),
    });
    expect(me.json()).toEqual(admin.user);
  });

  it("rejects malformed, unknown and expired tokens", async () => {
    const admin = await bootstrapAdmin(app);
    for (const token of ["not-a-token", `vst_${"a".repeat(43)}`]) {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: bearer(token),
      });
      expect(response.statusCode).toBe(401);
    }
    await database.db
      .update(sessions)
      .set({ expiresAt: new Date(Date.now() - 1000) });
    const expired = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: bearer(admin.token),
    });
    expect(expired.statusCode).toBe(401);
  });

  it("revokes every session of the current user", async () => {
    const admin = await bootstrapAdmin(app);
    const other = await app.inject({
      method: "POST",
      url: "/api/v1/auth/tokens",
      headers: bearer(admin.token),
    });
    const revoke = await app.inject({
      method: "POST",
      url: "/api/v1/auth/logout-all",
      headers: bearer(admin.token),
    });
    expect(revoke.json()).toEqual({ revoked: 2 });
    for (const token of [admin.token, other.json().token]) {
      const response = await app.inject({
        method: "GET",
        url: "/api/v1/auth/me",
        headers: bearer(token),
      });
      expect(response.statusCode).toBe(401);
    }
  });

  it("lets a server admin revoke another user's sessions", async () => {
    const admin = await bootstrapAdmin(app);
    const member = await registerInvitedUser(app, admin.token, "Member");

    const forbidden = await app.inject({
      method: "DELETE",
      url: `/api/v1/users/${admin.user.id}/sessions`,
      headers: bearer(member.token),
    });
    expect(forbidden.statusCode).toBe(403);

    const revoke = await app.inject({
      method: "DELETE",
      url: `/api/v1/users/${member.user.id}/sessions`,
      headers: bearer(admin.token),
    });
    expect(revoke.json()).toEqual({ revoked: 1 });
    const me = await app.inject({
      method: "GET",
      url: "/api/v1/auth/me",
      headers: bearer(member.token),
    });
    expect(me.statusCode).toBe(401);
  });

  it("deletes expired sessions and unused expired invitations", async () => {
    const admin = await bootstrapAdmin(app);
    await createInvitationCode(app, admin.token);
    const deleted = await deleteExpiredCredentials(
      database.db,
      new Date(Date.now() + 1000 * 60 * 60 * 24 * 365),
    );
    expect(deleted).toEqual({ sessions: 1, invitations: 1 });
  });
});

describe("rate limiting", () => {
  it("limits repeated authentication attempts", async () => {
    const context = createTestContext({ authRateLimitMax: 2 });
    const statuses: number[] = [];
    for (let attempt = 0; attempt < 3; attempt += 1) {
      const response = await context.app.inject({
        method: "POST",
        url: "/api/v1/auth/bootstrap",
        payload: { bootstrap_secret: "wrong-secret", display_name: "Mallory" },
      });
      statuses.push(response.statusCode);
    }
    expect(statuses).toEqual([401, 401, 429]);
    await context.app.close();
    await context.database.pool.end();
  });
});
