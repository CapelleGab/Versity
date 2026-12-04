import { describe, expect, it } from "vitest";
import { createDatabase } from "../../../api/src/db/client.js";

describe("database", () => {
  it("requires a database URL", () => {
    expect(() => createDatabase()).toThrow("DATABASE_URL is required");
  });
});
