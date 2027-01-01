import { join } from "node:path";
import { Command, type CommandContext } from "../command.ts";
import { Project } from "../project.ts";
import { createConfig, encryptedPathFor, serializeConfig } from "../config.ts";
import { DotenvDocument } from "../dotenv.ts";
import { newKeyMaterial, Vault } from "../vault.ts";
import { ensureGitignored } from "./init.ts";
import page from "../page.html" with { type: "text" };

class Notice extends Error {}
const ENV_NAME = /^\.env(?:[.][\w-]+)*$/;
const TOKEN_PATTERN = /^[0-9a-f]{64}$/;
const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const STAGE_PREFIX = ".openenv-cleanup-";
const STAGE_SUFFIX = ".tmp";

/** Test seams for failures and races that are hard to trigger from outside. */
export const guiTestHooks: {
  afterCreate?: (path: string) => void;
  afterStage?: (filepath: string) => void | Promise<void>;
  afterBackupRemoved?: (filepath: string) => void | Promise<void>;
} = {};

function isManualEnvName(name: string) {
  return ENV_NAME.test(name) && !name.endsWith(".enc");
}
function isEnvName(name: string) {
  return name.startsWith(".env") && !name.endsWith(".enc");
}
async function exists(path: string) {
  try {
    const info = await Deno.lstat(path);
    if (!info.isFile || (info.nlink ?? 1) > 1) {
      throw new Notice("Choose a regular file without links.");
    }
    return true;
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return false;
    throw e;
  }
}
async function lstatOrNull(path: string): Promise<Deno.FileInfo | null> {
  try {
    return await Deno.lstat(path);
  } catch (e) {
    if (e instanceof Deno.errors.NotFound) return null;
    throw e;
  }
}
function isRegularFile(info: Deno.FileInfo | null): info is Deno.FileInfo {
  return !!info && info.isFile && !info.isSymlink && (info.nlink ?? 1) <= 1;
}

function validatePart(part: string, message: string) {
  if (
    !part || part === "." || part === ".." || /[\\:]/.test(part) ||
    [...part].some((c) => c.charCodeAt(0) < 32) || part.trim() !== part
  ) throw new Notice(message);
}

function normalizeEnvRelPath(rel: string): string {
  if (typeof rel !== "string" || !rel) throw new Notice("Choose a .env file to import.");
  const parts = rel.split("/");
  for (const part of parts) validatePart(part, "Invalid file path.");
  const name = parts[parts.length - 1];
  if (!isEnvName(name)) {
    throw new Notice("Only files that match .env* can be imported.");
  }
  return parts.join("/");
}

/** Binds a cleanup token to both the file path and its snapshot text. */
export async function snapshotToken(filepath: string, text: string): Promise<string> {
  const bytes = new TextEncoder().encode(filepath + "\0" + text);
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Recovers the original .env* name from a staged cleanup file name. */
function stagedBaseName(name: string): string | null {
  if (!name.startsWith(STAGE_PREFIX) || !name.endsWith(STAGE_SUFFIX)) return null;
  const core = name.slice(STAGE_PREFIX.length, -STAGE_SUFFIX.length);
  const split = core.length - 37;
  if (split <= 0 || core[split] !== "-") return null;
  if (!UUID_PATTERN.test(core.slice(split + 1))) return null;
  const base = core.slice(0, split);
  return isEnvName(base) ? base : null;
}

/** Checks the existing ancestor folders of a relative path without following links. */
async function checkAncestors(
  root: string,
  filepath: string,
): Promise<"ok" | "missing" | "unsafe"> {
  const parts = filepath.split("/");
  let current = root;
  for (let index = 0; index < parts.length - 1; index++) {
    current = join(current, parts[index]);
    let info: Deno.FileInfo;
    try {
      info = await Deno.lstat(current);
    } catch (e) {
      if (e instanceof Deno.errors.NotFound) return "missing";
      throw e;
    }
    if (info.isSymlink || !info.isDirectory) return "unsafe";
  }
  return "ok";
}

async function scanEnvFiles(
  root: string,
  rel = "",
  out: string[] = [],
  skip: Set<string> = new Set(),
): Promise<string[]> {
  const base = join(root, ...(rel ? rel.split("/") : []));
  const entries = [];
  try {
    for await (const entry of Deno.readDir(base)) entries.push(entry);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymlink) continue;
    try {
      validatePart(entry.name, "Invalid file path.");
    } catch {
      continue;
    }
    const path = rel ? rel + "/" + entry.name : entry.name;
    if (skip.has(path)) continue;
    if (entry.isDirectory) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      await scanEnvFiles(root, path, out, skip);
    } else if (entry.isFile && isEnvName(entry.name)) {
      const info = await Deno.lstat(join(root, ...path.split("/"))).catch(() => null);
      if (!info?.isFile || (info.nlink ?? 1) > 1) continue;
      out.push(path);
    }
  }
  return out;
}

/** Lists staged cleanup copies left behind by an interrupted cleanup. */
async function scanStaged(
  root: string,
  rel = "",
  out: { filepath: string; backup: string; full: string }[] = [],
): Promise<{ filepath: string; backup: string; full: string }[]> {
  const dir = join(root, ...(rel ? rel.split("/") : []));
  const entries = [];
  try {
    for await (const entry of Deno.readDir(dir)) entries.push(entry);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymlink) continue;
    try {
      validatePart(entry.name, "Invalid file path.");
    } catch {
      continue;
    }
    const path = rel ? rel + "/" + entry.name : entry.name;
    if (entry.isDirectory) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      await scanStaged(root, path, out);
    } else if (entry.isFile) {
      const base = stagedBaseName(entry.name);
      if (!base) continue;
      const full = join(root, ...path.split("/"));
      const info = await lstatOrNull(full);
      if (!isRegularFile(info)) continue;
      out.push({ filepath: rel ? rel + "/" + base : base, backup: path, full });
    }
  }
  return out;
}

/** Lists staged cleanup copies with a token derived from the staged content. */
async function listStaged(root: string) {
  const staged = [];
  for (const item of await scanStaged(root)) {
    let text: string;
    try {
      text = await Deno.readTextFile(item.full);
    } catch {
      continue;
    }
    staged.push({
      filepath: item.filepath,
      backup: item.backup,
      reason: `recoverable cleanup copy at ${item.backup}`,
      token: await snapshotToken(item.filepath, text),
    });
  }
  return staged;
}

/** Lists staged cleanup copies that name the given plaintext file. */
async function stagedFilesFor(root: string, filepath: string) {
  const parts = filepath.split("/");
  const base = parts[parts.length - 1];
  const dirRel = parts.slice(0, -1).join("/");
  const dir = dirRel ? join(root, ...dirRel.split("/")) : root;
  const out: { rel: string; full: string }[] = [];
  try {
    for await (const entry of Deno.readDir(dir)) {
      if (entry.isSymlink || !entry.isFile) continue;
      if (stagedBaseName(entry.name) !== base) continue;
      const rel = dirRel ? dirRel + "/" + entry.name : entry.name;
      const full = join(root, ...rel.split("/"));
      const info = await lstatOrNull(full);
      if (!isRegularFile(info)) continue;
      out.push({ rel, full });
    }
  } catch {
    // Missing or unreadable folder means no staged copies are visible.
  }
  return out;
}

/** Validates a relative path, rejecting links, traversal and non-.env* names. */
async function resolveEnvPath(
  root: string,
  rel: string,
): Promise<{ filepath: string; dev: number | null; ino: number | null }> {
  const filepath = normalizeEnvRelPath(rel);
  const parts = filepath.split("/");
  let current = root;
  let dev: number | null = null;
  let ino: number | null = null;
  for (let index = 0; index < parts.length; index++) {
    current = join(current, parts[index]);
    const info = await Deno.lstat(current).catch((e) => {
      if (e instanceof Deno.errors.NotFound) throw new Notice("The selected file does not exist.");
      throw e;
    });
    if (info.isSymlink) throw new Notice("Choose a file without links.");
    if (index < parts.length - 1 && !info.isDirectory) {
      throw new Notice("Invalid folder.");
    }
    if (index === parts.length - 1) {
      if (!info.isFile || (info.nlink ?? 1) > 1) {
        throw new Notice("Choose a regular file without links.");
      }
      dev = info.dev ?? null;
      ino = info.ino ?? null;
    }
  }
  return { filepath, dev, ino };
}

/** Creates a new file and adds it to `tracked` before writing the data. */
async function writeNewFile(path: string, data: string, mode: number, tracked: string[]) {
  const file = await Deno.open(path, { write: true, createNew: true, mode });
  tracked.push(path);
  try {
    guiTestHooks.afterCreate?.(path);
    await file.write(new TextEncoder().encode(data));
  } finally {
    try {
      file.close();
    } catch {
      // The descriptor is already closed or unusable.
    }
  }
}

async function prepareVault(
  root: string,
  project: Project,
  config: Awaited<ReturnType<Project["config"]>>,
  ready: boolean,
  tracked: string[],
) {
  const key = config.secrets.keyFile;
  if (!key || /[\\/:]/.test(key) || key === "." || key === "..") {
    throw new Notice("GUI requires a project-level key filename.");
  }
  const keyPath = join(root, key);
  if (!ready) {
    if (await exists(keyPath)) {
      throw new Notice("Existing key found. Initialize with openenv init first.");
    }
    await exists(join(root, ".gitignore"));
    await ensureGitignored(root, key);
    await writeNewFile(keyPath, newKeyMaterial() + "\n", 0o600, tracked);
    config.secrets.keySource = "keyfile";
    project.setConfig(config);
  }
  return await project.vault();
}

function importExclusions(config: Awaited<ReturnType<Project["config"]>>) {
  const sources = new Set<string>([config.secrets.keyFile]);
  const targets = new Set<string>();
  for (const entry of config.envFiles) {
    sources.add(entry.filepath);
    if (entry.sensitive) {
      const encrypted = encryptedPathFor(entry);
      sources.add(encrypted);
      targets.add(encrypted);
    }
  }
  return { sources, targets };
}

export async function operate(
  root: string,
  dir: string,
  name?: string,
  rows?: string[][],
  /** Key names the user explicitly approved overwriting; any other existing key is rejected. */
  replaceKeys: string[] = [],
) {
  const project = await Project.forInit({ root, interactive: false });
  let folder = root;
  if (dir) {
    for (const part of dir.split("/")) {
      validatePart(part, "Invalid folder.");
      folder = join(folder, part);
      if (!(await Deno.lstat(folder)).isDirectory) {
        throw new Notice("Choose a folder without links.");
      }
    }
  }
  const ready = await exists(project.configPath);
  const config = ready ? await project.config() : createConfig([]);
  if (name === undefined) {
    const skip = new Set<string>([config.secrets.keyFile]);
    for (const entry of config.envFiles) {
      skip.add(entry.filepath);
      if (entry.sensitive) skip.add(encryptedPathFor(entry));
    }
    const found = (await scanEnvFiles(root, dir, [], skip)).sort();
    return {
      root,
      found,
      files: config.envFiles.map((f) => f.filepath),
      ready,
      staged: await listStaged(root),
    };
  }
  if (!isManualEnvName(name) || !rows?.length) {
    throw new Notice("Use .env or .env.production and enter a secret.");
  }
  const filepath = dir ? dir + "/" + name : name;
  const doc = DotenvDocument.parse("");
  for (const [key, value] of rows) {
    if (!/^[A-Za-z_]\w*$/.test(key) || typeof value !== "string" || doc.keys().includes(key)) {
      throw new Notice("Use unique variable names like API_TOKEN.");
    }
    doc.set(key, value);
  }
  const entry = { filepath, sensitive: true };
  const target = project.encryptedPathFor(entry);
  const existing = config.envFiles.find((f) => f.filepath === filepath);
  if (
    (existing && (!existing.sensitive || encryptedPathFor(existing) !== filepath + ".enc")) ||
    await exists(project.plaintextPathFor(entry)) ||
    config.envFiles.some((f) => f.filepath === filepath + ".enc")
  ) throw new Notice("This path is already in use. Choose another name.");
  const key = config.secrets.keyFile;
  if (!key || /[\\/:]/.test(key) || key === "." || key === "..") {
    throw new Notice("GUI requires a project-level key filename.");
  }
  const keyPath = join(root, key);
  const updating = await exists(target);
  if (updating && !existing) {
    throw new Notice("Unregistered encrypted file exists. Choose another name.");
  }
  if (
    target === keyPath ||
    config.envFiles.some((f) =>
      f !== existing && f.sensitive && project.encryptedPathFor(f) === target
    )
  ) throw new Notice("This encrypted path is reserved.");
  if (!ready) {
    if (await exists(keyPath)) {
      throw new Notice("Existing key found. Initialize with openenv init first.");
    }
    await exists(join(root, ".gitignore"));
    await ensureGitignored(root, key);
    await Deno.writeTextFile(keyPath, newKeyMaterial() + "\n", { mode: 0o600, createNew: true });
    config.secrets.keySource = "keyfile";
    project.setConfig(config);
  }
  const vault = await project.vault();
  let output = doc;
  const added = rows.map(([k]) => k);
  const replaced: string[] = [];
  if (updating && existing) {
    output = await project.read(existing);
    added.length = 0;
    for (const [k, v] of rows) {
      if (output.keys().includes(k)) {
        if (!replaceKeys.includes(k)) {
          throw new Notice(`${k} already exists. Use Replace to overwrite it.`);
        }
        replaced.push(k);
      } else {
        added.push(k);
      }
      output.set(k, v);
    }
  }
  const payload = await vault.encrypt(output.toString());
  if (!existing) {
    config.envFiles.push(entry);
    config.defaultEnvFile ??= filepath;
    const json = serializeConfig(config);
    if (ready) await replace(project.configPath, json);
    else await Deno.writeTextFile(project.configPath, json, { createNew: true });
  }
  if (updating) await replace(target, payload);
  else await Deno.writeTextFile(target, payload, { mode: 0o600, createNew: true });
  return { filepath, added: added.length, replaced: replaced.length };
}

/** Finds a registered encrypted file and checks its envelope path is a safe regular file. */
async function registeredVault(root: string, rel: string) {
  const project = await Project.forInit({ root, interactive: false });
  if (!(await exists(project.configPath))) throw new Notice("No openenv.json found.");
  const config = await project.config();
  const filepath = normalizeEnvRelPath(rel);
  const entry = config.envFiles.find((f) => f.filepath === filepath);
  if (!entry || !entry.sensitive) {
    throw new Notice(`${filepath} is not a registered encrypted file.`);
  }
  const targetRel = encryptedPathFor(entry);
  if (await checkAncestors(root, targetRel) === "unsafe") {
    throw new Notice(`The encrypted path for ${filepath} contains a link or invalid folder.`);
  }
  const target = project.encryptedPathFor(entry);
  if (!isRegularFile(await lstatOrNull(target))) {
    throw new Notice(`The encrypted copy for ${filepath} is missing.`);
  }
  return { project, entry, filepath, target };
}

/** Lists the variable NAMES in a registered encrypted file. Values are never returned. */
export async function listKeys(root: string, rel: string) {
  const { project, entry, filepath } = await registeredVault(root, rel);
  return { filepath, keys: (await project.read(entry)).keys() };
}

/** Deletes one variable from a registered encrypted file and returns the remaining names. */
export async function unsetKey(root: string, rel: string, key: string) {
  const { project, entry, filepath, target } = await registeredVault(root, rel);
  if (typeof key !== "string" || !/^[A-Za-z_]\w*$/.test(key)) {
    throw new Notice("Use variable names like API_TOKEN.");
  }
  const doc = await project.read(entry);
  if (!doc.delete(key)) throw new Notice(`${key} does not exist in ${filepath}.`);
  await replace(target, await (await project.vault()).encrypt(doc.toString()));
  return { filepath, keys: doc.keys() };
}

interface RemainingPlaintext {
  filepath: string;
  reason: string;
  token: string;
}

/** Restores a staged file without replacing any file recreated at the live path. */
async function restorePlaintext(
  root: string,
  filepath: string,
  backup: string,
  full: string,
): Promise<boolean> {
  if ((await checkAncestors(root, filepath)) !== "ok") return false;
  try {
    await Deno.link(backup, full);
  } catch {
    return false;
  }
  try {
    await Deno.remove(backup);
    return true;
  } catch {
    return false;
  }
}

async function cleanupOne(
  root: string,
  item: { filepath: string; token: string },
): Promise<RemainingPlaintext | "removed"> {
  const full = join(root, ...item.filepath.split("/"));
  const ancestorState = await checkAncestors(root, item.filepath);
  if (ancestorState === "unsafe") {
    return {
      filepath: item.filepath,
      reason: "the folder path contains a link or invalid folder",
      token: item.token,
    };
  }
  const staged = ancestorState === "ok" ? await stagedFilesFor(root, item.filepath) : [];
  const backupNote = staged.length ? `; recoverable copy at ${staged[0].rel}` : "";

  if (ancestorState === "ok") {
    const leaf = await lstatOrNull(full);
    if (leaf) {
      if (!isRegularFile(leaf)) {
        return {
          filepath: item.filepath,
          reason: "the plaintext path is not a regular file" + backupNote,
          token: item.token,
        };
      }
      if (staged.length) {
        return {
          filepath: item.filepath,
          reason: "a recoverable cleanup copy already exists" + backupNote,
          token: item.token,
        };
      }
      const parts = item.filepath.split("/");
      const base = parts[parts.length - 1];
      const dir = parts.slice(0, -1).join("/");
      const backupName = `${STAGE_PREFIX}${base}-${crypto.randomUUID()}${STAGE_SUFFIX}`;
      const backupRel = dir ? `${dir}/${backupName}` : backupName;
      const backup = join(root, ...backupRel.split("/"));
      // Move the live pathname out of the way first so a concurrent edit cannot
      // be lost by the comparison and unlink that follow.
      try {
        await Deno.rename(full, backup);
      } catch (e) {
        if (e instanceof Deno.errors.NotFound) return "removed";
        return {
          filepath: item.filepath,
          reason: "could not remove the plaintext file",
          token: item.token,
        };
      }
      await guiTestHooks.afterStage?.(item.filepath);
      let current: string;
      try {
        current = await Deno.readTextFile(backup);
      } catch {
        const restored = await restorePlaintext(root, item.filepath, backup, full);
        return {
          filepath: item.filepath,
          reason: restored
            ? "could not read the plaintext file"
            : `could not read the plaintext file; recoverable copy at ${backupRel}`,
          token: item.token,
        };
      }
      if (await snapshotToken(item.filepath, current) !== item.token) {
        const restored = await restorePlaintext(root, item.filepath, backup, full);
        return {
          filepath: item.filepath,
          reason: restored
            ? "the plaintext file changed since it was read"
            : `the plaintext file changed since it was read; recoverable copy at ${backupRel}`,
          token: item.token,
        };
      }
      try {
        await Deno.remove(backup);
      } catch {
        const restored = await restorePlaintext(root, item.filepath, backup, full);
        return {
          filepath: item.filepath,
          reason: restored
            ? "could not remove the plaintext file"
            : `could not remove the plaintext file; recoverable copy at ${backupRel}`,
          token: item.token,
        };
      }
      await guiTestHooks.afterBackupRemoved?.(item.filepath);
      if (await lstatOrNull(full)) {
        return {
          filepath: item.filepath,
          reason: "the plaintext file was recreated during cleanup",
          token: item.token,
        };
      }
      return "removed";
    }
  }

  if (!staged.length) return "removed";
  let allRemoved = true;
  let reason = "";
  for (const copy of staged) {
    let text: string;
    try {
      text = await Deno.readTextFile(copy.full);
    } catch {
      allRemoved = false;
      reason = `could not read the recoverable copy at ${copy.rel}`;
      continue;
    }
    if (await snapshotToken(item.filepath, text) !== item.token) {
      const restored = await restorePlaintext(root, item.filepath, copy.full, full);
      allRemoved = false;
      reason = restored
        ? "the plaintext file changed since it was read"
        : `the plaintext file changed since it was read; recoverable copy at ${copy.rel}`;
      continue;
    }
    try {
      await Deno.remove(copy.full);
    } catch {
      allRemoved = false;
      reason = `could not remove the recoverable copy at ${copy.rel}`;
      continue;
    }
    if (await lstatOrNull(full)) {
      allRemoved = false;
      reason = "the plaintext file was recreated during cleanup";
    }
  }
  if (allRemoved) return "removed";
  return { filepath: item.filepath, reason, token: item.token };
}

async function removePlaintext(
  root: string,
  items: { filepath: string; token: string }[],
): Promise<{ removed: string[]; remaining: RemainingPlaintext[] }> {
  const removed: string[] = [];
  const remaining: RemainingPlaintext[] = [];
  for (const item of items) {
    const result = await cleanupOne(root, item);
    if (result === "removed") removed.push(item.filepath);
    else remaining.push(result);
  }
  return { removed, remaining };
}

/** Encrypts and registers several existing plaintext .env* files in one step. */
export async function importEnvFiles(root: string, paths: string[]) {
  const project = await Project.forInit({ root, interactive: false });
  if (!Array.isArray(paths) || paths.length === 0) {
    throw new Notice("Select at least one .env file to import.");
  }
  const ready = await exists(project.configPath);
  const config = ready ? await project.config() : createConfig([]);
  const key = config.secrets.keyFile;
  if (!key || /[\\/:]/.test(key) || key === "." || key === "..") {
    throw new Notice("GUI requires a project-level key filename.");
  }
  const keyPath = join(root, key);
  const { sources, targets } = importExclusions(config);
  const seenSources = new Set<string>();
  const seenTargets = new Set<string>();
  const files: { filepath: string; text: string; doc: DotenvDocument }[] = [];
  for (const raw of paths) {
    const { filepath, dev, ino } = await resolveEnvPath(root, raw);
    if (filepath === key) throw new Notice("The vault key file cannot be imported.");
    if (seenSources.has(filepath)) throw new Notice("The same file was selected more than once.");
    seenSources.add(filepath);
    if (sources.has(filepath)) {
      throw new Notice(`${filepath} is already registered or reserved.`);
    }
    const entry = { filepath, sensitive: true };
    const target = project.encryptedPathFor(entry);
    const targetRel = encryptedPathFor(entry);
    if (target === keyPath || targets.has(targetRel)) {
      throw new Notice(`The encrypted path for ${filepath} is reserved.`);
    }
    if (seenTargets.has(target)) {
      throw new Notice(`The encrypted path for ${filepath} is used more than once.`);
    }
    if (sources.has(targetRel)) {
      throw new Notice(`The encrypted path for ${filepath} collides with another file.`);
    }
    seenTargets.add(target);
    const full = join(root, ...filepath.split("/"));
    const text = await Deno.readTextFile(full);
    const after = await lstatOrNull(full);
    const changed = (await checkAncestors(root, filepath)) !== "ok" || !isRegularFile(after) ||
      (dev !== null && ino !== null && after.dev !== null && after.ino !== null &&
        (after.dev !== dev || after.ino !== ino));
    if (changed) throw new Notice(`${filepath} changed while it was read. Try again.`);
    files.push({ filepath, text, doc: DotenvDocument.parse(text) });
  }
  const prepared: {
    filepath: string;
    entry: { filepath: string; sensitive: boolean };
    target: string;
    targetRel: string;
    payload: string;
    expected: string;
    token: string;
    reuse: boolean;
  }[] = [];
  const written: string[] = [];
  let committed = false;
  try {
    const vault = await prepareVault(root, project, config, ready, written);
    for (const { filepath, text, doc } of files) {
      const entry = { filepath, sensitive: true };
      const target = project.encryptedPathFor(entry);
      const targetRel = encryptedPathFor(entry);
      const expected = doc.toString();
      const payload = await vault.encrypt(expected);
      if (await checkAncestors(root, targetRel) === "unsafe") {
        throw new Notice(`The encrypted path for ${filepath} contains a link or invalid folder.`);
      }
      const existingTarget = await lstatOrNull(target);
      let reuse = false;
      if (existingTarget) {
        let decrypted = "";
        if (isRegularFile(existingTarget)) {
          try {
            decrypted = await vault.decrypt(await Deno.readTextFile(target));
          } catch {
            // Keep decrypted empty so the mismatch path reports the problem.
          }
        }
        if (
          !isRegularFile(existingTarget) ||
          DotenvDocument.parse(decrypted).toString() !== expected
        ) {
          throw new Notice(
            `An unregistered encrypted file already exists for ${filepath}. Remove ${targetRel} and retry.`,
          );
        }
        reuse = true;
      }
      prepared.push({
        filepath,
        entry,
        target,
        targetRel,
        payload,
        expected,
        token: await snapshotToken(filepath, text),
        reuse,
      });
    }
    for (const item of prepared) {
      if (item.reuse) continue;
      await writeNewFile(item.target, item.payload, 0o600, written);
    }
    for (const item of prepared) {
      config.envFiles.push(item.entry);
      config.defaultEnvFile ??= item.filepath;
    }
    const json = serializeConfig(config);
    if (ready) await replace(project.configPath, json);
    else await writeNewFile(project.configPath, json, 0o600, written);
    committed = true;
  } catch (e) {
    if (!committed) {
      for (const path of written.reverse()) {
        await Deno.remove(path).catch(() => {});
      }
    }
    throw e;
  }
  const cleanup = await removePlaintext(
    root,
    prepared.map((item) => ({ filepath: item.filepath, token: item.token })),
  );
  const committedPaths = prepared.map((item) => item.filepath);
  return {
    imported: committedPaths,
    committed: committedPaths,
    removed: cleanup.removed,
    remaining: cleanup.remaining,
  };
}

export interface CleanupRequest {
  filepath: string;
  token: string;
}

/** Retries removing plaintext originals after a successful bulk import. */
export async function cleanupEnvFiles(root: string, requests: CleanupRequest[]) {
  const project = await Project.forInit({ root, interactive: false });
  if (!Array.isArray(requests) || requests.length === 0) {
    throw new Notice("Select at least one .env file to clean up.");
  }
  const ready = await exists(project.configPath);
  if (!ready) throw new Notice("No openenv.json found to verify imported files.");
  const config = await project.config();
  const key = config.secrets.keyFile;
  const seen = new Set<string>();
  const items: { filepath: string; token: string }[] = [];
  for (const raw of requests) {
    if (
      !raw || typeof raw !== "object" || typeof raw.filepath !== "string" ||
      typeof raw.token !== "string" || !TOKEN_PATTERN.test(raw.token)
    ) {
      throw new Notice("Invalid cleanup request. Reload the page and retry.");
    }
    const filepath = normalizeEnvRelPath(raw.filepath);
    if (filepath === key) throw new Notice("The vault key file cannot be cleaned up.");
    if (seen.has(filepath)) throw new Notice("The same file was selected more than once.");
    seen.add(filepath);
    const entry = config.envFiles.find((f) => f.filepath === filepath);
    if (!entry || !entry.sensitive) {
      throw new Notice(`${filepath} is not a registered encrypted file.`);
    }
    const targetRel = encryptedPathFor(entry);
    const target = project.encryptedPathFor(entry);
    if (await checkAncestors(root, targetRel) === "unsafe") {
      throw new Notice(`The encrypted path for ${filepath} contains a link or invalid folder.`);
    }
    if (!isRegularFile(await lstatOrNull(target))) {
      throw new Notice(`The encrypted copy for ${filepath} is missing.`);
    }
    const payload = await Deno.readTextFile(target);
    if (!Vault.isEnvelope(payload)) {
      throw new Notice(`The encrypted copy for ${filepath} is invalid.`);
    }
    await (await project.vault()).decrypt(payload);
    items.push({ filepath, token: raw.token });
  }
  const cleanup = await removePlaintext(root, items);
  return {
    committed: items.map((item) => item.filepath),
    removed: cleanup.removed,
    remaining: cleanup.remaining,
  };
}

async function replace(path: string, data: string) {
  const tmp = path + "." + crypto.randomUUID();
  await Deno.writeTextFile(tmp, data, { createNew: true, mode: 0o600 });
  try {
    await Deno.rename(tmp, path);
  } catch (e) {
    await Deno.remove(tmp);
    throw e;
  }
}

export class GuiCommand extends Command {
  readonly name = "gui";
  readonly summary = "Open a local editor for encrypted env files";
  override readonly requiresConfig = false;
  async execute(ctx: CommandContext) {
    const root = await Deno.realPath(ctx.project.root);
    if (ctx.args.string("config")) throw new Notice("Use --root with openenv.json.");
    const token = crypto.randomUUID();
    let origin = "", busy = false;
    const server = Deno.serve({
      hostname: "127.0.0.1",
      port: 0,
      onListen({ port }) {
        origin = "http://127.0.0.1:" + port;
        ctx.stdout(origin + "/#" + token + "\n");
      },
    }, async (req) => {
      const headers = {
        "Cache-Control": "no-store",
        "Content-Security-Policy":
          "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'; form-action 'none'",
        "Referrer-Policy": "no-referrer",
      };
      const deny = new Response(null, { status: 403 });
      if (req.headers.get("host") !== origin.slice(7)) return deny;
      if (req.method === "GET" && new URL(req.url).pathname === "/") {
        return new Response(page, {
          headers: { ...headers, "Content-Type": "text/html; charset=utf-8" },
        });
      }
      if (
        req.method !== "POST" || req.headers.get("origin") !== origin ||
        req.headers.get("authorization") !== token
      ) return deny;
      if (busy) return Response.json({ error: "Busy. Try again." }, { headers });
      busy = true;
      try {
        const { dir, name, rows, imports, cleanup, keys, unset, replace: replaceKeys } = await req
          .json();
        const data = Array.isArray(cleanup)
          ? await cleanupEnvFiles(root, cleanup)
          : Array.isArray(imports)
          ? await importEnvFiles(root, imports)
          : typeof keys === "string"
          ? await listKeys(root, keys)
          : unset && typeof unset === "object"
          ? await unsetKey(root, unset.filepath, unset.key)
          : await operate(
            root,
            dir,
            name,
            rows,
            Array.isArray(replaceKeys) ? replaceKeys.filter((k) => typeof k === "string") : [],
          );
        return Response.json(data, { headers });
      } catch (e) {
        return Response.json({
          error: e instanceof Notice
            ? e.message
            : "Check permissions, openenv.json and your vault key, then retry.",
        }, { headers });
      } finally {
        busy = false;
      }
    });
    await server.finished;
    return {};
  }
}
