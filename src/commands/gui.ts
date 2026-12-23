import { join } from "node:path";
import { Command, type CommandContext } from "../command.ts";
import { Project } from "../project.ts";
import { createConfig, encryptedPathFor, serializeConfig } from "../config.ts";
import { DotenvDocument } from "../dotenv.ts";
import { newKeyMaterial } from "../vault.ts";
import { ensureGitignored } from "./init.ts";
import page from "../page.html" with { type: "text" };

class Notice extends Error {}
const ENV_NAME = /^\.env(?:[.][\w-]+)*$/;
function isEnvName(name: string) {
  return ENV_NAME.test(name) && !name.endsWith(".enc");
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

function validatePart(part: string, message: string) {
  if (
    !part || part === "." || part === ".." || /[\\:]/.test(part) ||
    [...part].some((c) => c.charCodeAt(0) < 32) || part.trim() !== part
  ) throw new Notice(message);
}

async function scanEnvFiles(root: string, rel = "", out: string[] = []): Promise<string[]> {
  const base = join(root, ...(rel ? rel.split("/") : []));
  const entries = [];
  try {
    for await (const entry of Deno.readDir(base)) entries.push(entry);
  } catch {
    return out;
  }
  for (const entry of entries) {
    if (entry.isSymlink) continue;
    const path = rel ? rel + "/" + entry.name : entry.name;
    if (entry.isDirectory) {
      if (entry.name === ".git" || entry.name === "node_modules") continue;
      await scanEnvFiles(root, path, out);
    } else if (entry.isFile && isEnvName(entry.name)) {
      out.push(path);
    }
  }
  return out;
}

/** Validates a relative path, rejecting links, traversal and non-.env* names. */
async function resolveEnvPath(root: string, rel: string): Promise<string> {
  if (typeof rel !== "string" || !rel) throw new Notice("Choose a .env file to import.");
  const parts = rel.split("/");
  for (const part of parts) validatePart(part, "Invalid file path.");
  const name = parts[parts.length - 1];
  if (!isEnvName(name)) {
    throw new Notice("Only files that match .env* can be imported.");
  }
  let current = root;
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
    }
  }
  return parts.join("/");
}

async function prepareVault(
  root: string,
  project: Project,
  config: Awaited<ReturnType<Project["config"]>>,
  ready: boolean,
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
    await Deno.writeTextFile(keyPath, newKeyMaterial() + "\n", { mode: 0o600, createNew: true });
    config.secrets.keySource = "keyfile";
    project.setConfig(config);
  }
  return await project.vault();
}

export async function operate(root: string, dir: string, name?: string, rows?: string[][]) {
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
    const found = (await scanEnvFiles(root, dir)).sort();
    return { root, found, files: config.envFiles.map((f) => f.filepath), ready };
  }
  if (!isEnvName(name) || !rows?.length) {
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
  if (updating && existing) {
    output = await project.read(existing);
    for (const [k, v] of rows) {
      if (output.keys().includes(k)) throw new Notice("A variable already exists. Use a new name.");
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
  return { filepath };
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
  const seen = new Set<string>();
  const files: { filepath: string; doc: DotenvDocument }[] = [];
  for (const raw of paths) {
    const filepath = await resolveEnvPath(root, raw);
    if (seen.has(filepath)) throw new Notice("The same file was selected more than once.");
    seen.add(filepath);
    if (config.envFiles.some((f) => f.filepath === filepath)) {
      throw new Notice(`${filepath} is already registered in openenv.json.`);
    }
    if (
      config.envFiles.some((f) => f.filepath === filepath + ".enc") ||
      await exists(join(root, filepath + ".enc"))
    ) throw new Notice(`An encrypted file already exists for ${filepath}.`);
    const text = await Deno.readTextFile(join(root, ...filepath.split("/")));
    files.push({ filepath, doc: DotenvDocument.parse(text) });
  }
  const vault = await prepareVault(root, project, config, ready);
  const prepared = [];
  for (const { filepath, doc } of files) {
    const entry = { filepath, sensitive: true };
    const target = project.encryptedPathFor(entry);
    if (target === keyPath) throw new Notice("This encrypted path is reserved.");
    prepared.push({
      filepath,
      entry,
      target,
      payload: await vault.encrypt(doc.toString()),
    });
  }
  for (const item of prepared) {
    await Deno.writeTextFile(item.target, item.payload, { mode: 0o600, createNew: true });
  }
  for (const item of prepared) {
    config.envFiles.push(item.entry);
    config.defaultEnvFile ??= item.filepath;
  }
  const json = serializeConfig(config);
  if (ready) await replace(project.configPath, json);
  else await Deno.writeTextFile(project.configPath, json, { createNew: true });
  for (const item of prepared) {
    await Deno.remove(join(root, ...item.filepath.split("/"))).catch((e) => {
      if (!(e instanceof Deno.errors.NotFound)) throw e;
    });
  }
  return { imported: prepared.map((item) => item.filepath) };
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
        const { dir, name, rows, imports } = await req.json();
        const data = Array.isArray(imports)
          ? await importEnvFiles(root, imports)
          : await operate(root, dir, name, rows);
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
