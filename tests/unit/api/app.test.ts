import { describe, expect, it } from "vitest";
import { buildApp } from "../../../api/src/app.js";

describe("API", () => {
  it("returns a healthy status", async () => {
    const app = buildApp();

    const response = await app.inject({ method: "GET", url: "/health" });

    expect(response.statusCode).toBe(200);
    expect(response.json()).toEqual({ status: "ok" });
    await app.close();
  });
});
