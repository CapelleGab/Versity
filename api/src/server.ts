import { buildApp } from "./app.js";
import { createDatabase } from "./db/client.js";

const address = process.env.VERSITY_HTTP_ADDR ?? "0.0.0.0:8080";
const [host, portText] = address.includes(":")
  ? address.split(":")
  : ["0.0.0.0", address];
const port = Number(portText || 8080);

const database = createDatabase();
const app = buildApp({ db: database.db });
const { pool } = database;

try {
  await pool.query("select 1");
  await app.listen({ host, port });
} catch (error) {
  app.log.error(error);
  await pool.end();
  process.exit(1);
}

const shutdown = async () => {
  await app.close();
  await pool.end();
};

process.once("SIGINT", shutdown);
process.once("SIGTERM", shutdown);
