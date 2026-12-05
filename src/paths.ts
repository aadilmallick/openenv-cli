import { basename, dirname, isAbsolute, join, relative, resolve, sep } from "node:path";
import { ConfigError } from "./errors.ts";

/** Normalizes a config-supplied path to forward slashes, rejecting anything absolute. */
export function normalizeRelativePath(input: string, label = "filepath"): string {
  const trimmed = input.trim();
  if (!trimmed) throw new ConfigError(`${label} must not be empty.`);
  if (isAbsolute(trimmed) || /^[A-Za-z]:[\\/]/.test(trimmed)) {
    throw new ConfigError(`${label} must be relative to the project root, got "${input}".`);
  }
  const normalized = trimmed.replace(/\\/g, "/").replace(/\/+/g, "/").replace(/^\.\//, "");
  if (normalized === "" || normalized === "." || normalized === "..") {
    throw new ConfigError(`${label} must point to a file inside the project, got "${input}".`);
  }
  if (normalized.split("/").includes("..")) {
    throw new ConfigError(`${label} must not escape the project root, got "${input}".`);
  }
  return normalized;
}

/** Resolves a relative path and verifies the result still lives under `root`. */
export function resolveInside(root: string, relativePath: string, label = "filepath"): string {
  const target = resolve(root, relativePath);
  const inside = isInside(root, target);
  if (!inside) {
    throw new ConfigError(`${label} must stay inside the project root, got "${relativePath}".`);
  }
  return target;
}

export function isInside(root: string, target: string): boolean {
  const rel = relative(resolve(root), resolve(target));
  return rel !== "" && !rel.startsWith(".." + sep) && rel !== ".." && !isAbsolute(rel);
}

/** Walks up from `start` looking for a file, returning its full path. */
export async function findUp(start: string, filename: string): Promise<string | undefined> {
  let current = resolve(start);
  while (true) {
    const candidate = join(current, filename);
    try {
      const stat = await Deno.stat(candidate);
      if (stat.isFile) return candidate;
    } catch (error) {
      if (!(error instanceof Deno.errors.NotFound)) throw error;
    }
    const parent = dirname(current);
    if (parent === current) return undefined;
    current = parent;
  }
}

export { basename, dirname, join, resolve };
