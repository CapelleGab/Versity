import { describe, expect, it } from "vitest";
import { InvalidAssetPathError, normalizeAssetPath } from "../../../api/src/asset-paths.js";

describe("normalizeAssetPath", () => {
  it.each([
    ["Content/Maps/Main.umap", "Content/Maps/Main.umap"],
    ["  Content\\Maps\\Main.umap ", "Content/Maps/Main.umap"],
    ["./Content//Maps/Main.umap", "Content/Maps/Main.umap"],
    ["Content/My Maps/Main Level.umap", "Content/My Maps/Main Level.umap"],
  ])("normalizes %j", (input, expected) => {
    expect(normalizeAssetPath(input).path).toBe(expected);
  });

  it("uses a case-insensitive key", () => {
    expect(normalizeAssetPath("Content/Hero.uasset").key).toBe(normalizeAssetPath("content\\HERO.uasset").key);
  });

  it.each([
    [undefined],
    [42],
    [""],
    ["   "],
    ["/etc/passwd"],
    ["C:/Project/Content/Hero.uasset"],
    ["Content/../secrets.txt"],
    ["Content/./Hero.uasset"],
    ["Content/Maps/"],
    ["Content/Hero\u0000.uasset"],
    ["a".repeat(1025)],
  ])("rejects %j", (input) => {
    expect(() => normalizeAssetPath(input)).toThrow(InvalidAssetPathError);
  });
});
