import { buildApp } from "./app.js";
import { createDatabase } from "./db/client.js";
import { deleteExpiredCredentials } from "./repositories/auth.js";

const minimumBootstrapSecretLength = 32;
const credentialCleanupIntervalMs = 60 * 60 * 1000;

const address = process.env.VERSITY_HTTP_ADDR ?? "0.0.0.0:8080";
const [host, portText] = address.includes(":")
  ? address.split(":")
  : ["0.0.0.0", address];
const port = Number(portText || 8080);

const bootstrapSecret = process.env.VERSITY_BOOTSTRAP_SECRET ?? "";
if (bootstrapSecret !== "" && bootstrapSecret.length < minimumBootstrapSecretLength) {
  console.error(`VERSITY_BOOTSTRAP_SECRET must contain at least ${minimumBootstrapSecretLength} characters`);
  process.exit(1);
}

const database = createDatabase();
const app = buildApp({ db: database.db, bootstrapSecret });
const { pool } = database;

const cleanupExpiredCredentials = async () => {
  try {
    const deleted = await deleteExpiredCredentials(database.db);
    app.log.info({ deleted }, "expired credentials cleaned up");
  } catch (error) {
    app.log.error(error, "expired credentials cleanup failed");
  }
};

try {
  await pool.query("select 1");
  await app.listen({ host, port });
  await cleanupExpiredCredentials();
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}

const cleanupTimer = setInterval(() => void cleanupExpiredCredentials(), credentialCleanupIntervalMs);
cleanupTimer.unref();

const shutdown = async () => {
  clearInterval(cleanupTimer);
  await app.close();
  await pool.end();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
