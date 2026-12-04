import { buildApp } from "./app.js";

const address = process.env.VERSITY_HTTP_ADDR ?? "0.0.0.0:8080";
const [host, portText] = address.includes(":")
  ? address.split(":")
  : ["0.0.0.0", address];
const port = Number(portText || 8080);

const app = buildApp();

try {
  await app.listen({ host, port });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
