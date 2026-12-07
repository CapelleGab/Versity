export const maxAssetPathLength = 1024;

export class InvalidAssetPathError extends Error {
  constructor(reason: string) {
    super(`invalid asset path: ${reason}`);
    this.name = "InvalidAssetPathError";
  }
}

export type NormalizedAssetPath = {
  /** Repository-relative path with forward slashes, original casing kept for display. */
  path: string;
  /** Case-insensitive key used to guarantee a single active lock per asset. */
  key: string;
};

/**
 * Normalizes a repository-relative asset path so that `Content\Maps\Main.umap`,
 * `./Content/Maps/Main.umap` and `content/maps/main.umap` all map to the same lock.
 */
export function normalizeAssetPath(value: unknown): NormalizedAssetPath {
  if (typeof value !== "string") {
    throw new InvalidAssetPathError("path must be a string");
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(value)) {
    throw new InvalidAssetPathError("control characters are not allowed");
  }
  let path = value
    .trim()
    .replaceAll("\\", "/")
    .replace(/\/{2,}/g, "/");
  while (path.startsWith("./")) {
    path = path.slice(2);
  }
  if (path === "") {
    throw new InvalidAssetPathError("path is required");
  }
  if (path.startsWith("/") || /^[A-Za-z]:/.test(path)) {
    throw new InvalidAssetPathError(
      "path must be relative to the repository root",
    );
  }
  if (path.endsWith("/")) {
    throw new InvalidAssetPathError("path must point to a file");
  }
  if (path.split("/").some((segment) => segment === "." || segment === "..")) {
    throw new InvalidAssetPathError("'.' and '..' segments are not allowed");
  }
  if (path.length > maxAssetPathLength) {
    throw new InvalidAssetPathError(
      `path must not exceed ${maxAssetPathLength} characters`,
    );
  }
  return { path, key: path.toLowerCase() };
}
