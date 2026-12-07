import { buildApp, type AppOptions } from "../../../api/src/app.js";
import { createDatabase } from "../../../api/src/db/client.js";
import {
  invitations,
  projects,
  sessions,
  users,
} from "../../../api/src/db/schema.js";

export const testBootstrapSecret = "integration-bootstrap-secret-0123456789";

const databaseUrl =
  process.env.DATABASE_URL ??
  "postgresql://versity:versity@localhost:5432/versity";

type TestDatabase = ReturnType<typeof createDatabase>;
type TestApp = ReturnType<typeof buildApp>;

export type TestUser = {
  token: string;
  user: { id: string; display_name: string; is_admin: boolean };
};

export function createTestContext(options: Omit<AppOptions, "db"> = {}) {
  const database = createDatabase(databaseUrl);
  const app = buildApp({
    db: database.db,
    bootstrapSecret: testBootstrapSecret,
    logger: false,
    authRateLimitMax: 1000,
    ...options,
  });
  return { database, app };
}

export async function resetDatabase(database: TestDatabase) {
  await database.db.delete(projects);
  await database.db.delete(invitations);
  await database.db.delete(sessions);
  await database.db.delete(users);
}

export async function bootstrapAdmin(
  app: TestApp,
  displayName = "Admin",
): Promise<TestUser> {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/bootstrap",
    payload: {
      bootstrap_secret: testBootstrapSecret,
      display_name: displayName,
    },
  });
  if (response.statusCode !== 201) {
    throw new Error(
      `bootstrap failed with status ${response.statusCode}: ${response.body}`,
    );
  }
  return response.json();
}

export async function createInvitationCode(app: TestApp, adminToken: string) {
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/invitations",
    headers: bearer(adminToken),
  });
  if (response.statusCode !== 201) {
    throw new Error(
      `invitation failed with status ${response.statusCode}: ${response.body}`,
    );
  }
  return response.json().code as string;
}

export async function registerInvitedUser(
  app: TestApp,
  adminToken: string,
  displayName: string,
): Promise<TestUser> {
  const code = await createInvitationCode(app, adminToken);
  const response = await app.inject({
    method: "POST",
    url: "/api/v1/auth/register",
    payload: { invitation_code: code, display_name: displayName },
  });
  if (response.statusCode !== 201) {
    throw new Error(
      `register failed with status ${response.statusCode}: ${response.body}`,
    );
  }
  return response.json();
}

export function bearer(token: string) {
  return { authorization: `Bearer ${token}` };
}
