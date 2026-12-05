#!/usr/bin/env -S deno run -A
/**
 * Scaffolds a production-shaped TypeScript/Deno CLI from ../templates.
 *
 *   deno run -A scripts/new-cli.ts \
 *     --name mycli --repo owner/mycli --tagline "Does one thing well" \
 *     --dest ../mycli [--description "..."] [--site mycli.netlify.app] \
 *     [--youtube https://youtu.be/ID] [--no-site] [--no-video] [--force]
 */

import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

interface Options {
  name: string;
  repo: string;
  tagline: string;
  description: string;
  site: string;
  youtube: string;
  dest: string;
  siteEnabled: boolean;
  videoEnabled: boolean;
  force: boolean;
}

const TEMPLATES = fileURLToPath(new URL("../templates", import.meta.url));

function parse(argv: string[]): Options {
  const values = new Map<string, string>();
  const flags = new Set<string>();

  for (let index = 0; index < argv.length; index++) {
    const arg = argv[index];
    if (!arg.startsWith("--")) throw new Error(`Unexpected argument: ${arg}`);
    const name = arg.slice(2);
    if (name.startsWith("no-")) {
      flags.add(name);
      continue;
    }
    if (name === "force" || name === "help") {
      flags.add(name);
      continue;
    }
    const value = argv[++index];
    if (value === undefined) throw new Error(`Option --${name} requires a value.`);
    values.set(name, value);
  }

  if (flags.has("help")) {
    console.log(
      [
        "Usage: new-cli.ts --name <name> --repo <owner/repo> --tagline <text> [options]",
        "",
        "  --dest <dir>          output directory (default: ./<name>)",
        "  --description <text>  site/README description (default: tagline)",
        "  --site <host>         site hostname (default: <name>.netlify.app)",
        "  --youtube <url|id>    embed the launch video in the site",
        "  --no-site             skip site/ and netlify.toml",
        "  --no-video            skip the Remotion project",
        "  --force               write into a non-empty directory",
      ].join("\n"),
    );
    Deno.exit(0);
  }

  const name = values.get("name");
  const repo = values.get("repo");
  const tagline = values.get("tagline");
  if (!name || !repo || !tagline) {
    throw new Error("--name, --repo, and --tagline are required. Try --help.");
  }

  return {
    name,
    repo,
    tagline,
    description: values.get("description") ?? tagline,
    site: values.get("site") ?? `${name}.netlify.app`,
    youtube: values.get("youtube") ?? "",
    dest: resolve(values.get("dest") ?? name),
    siteEnabled: !flags.has("no-site"),
    videoEnabled: !flags.has("no-video"),
    force: flags.has("force"),
  };
}

function pascalCase(name: string): string {
  const joined = name
    .split(/[-_.]/)
    .filter(Boolean)
    .map((part) => part[0].toUpperCase() + part.slice(1))
    .join("");
  return /^[A-Za-z]/.test(joined) ? joined : `Cli${joined}`;
}

function normalizeYoutube(input: string): string {
  if (!input) return "";
  const match = input.match(/(?:v=|youtu\.be\/|embed\/)([A-Za-z0-9_-]{11})/);
  if (match) return `https://www.youtube.com/embed/${match[1]}`;
  if (/^[A-Za-z0-9_-]{11}$/.test(input)) return `https://www.youtube.com/embed/${input}`;
  return input;
}

function tokenMap(options: Options): Record<string, string> {
  const owner = options.repo.split("/")[0] ?? options.repo;
  return {
    "{{name}}": options.name,
    "{{NAME}}": options.name.toUpperCase().replaceAll("-", "_"),
    "{{Pascal}}": pascalCase(options.name),
    "{{repo}}": options.repo,
    "{{owner}}": owner,
    "{{tagline}}": options.tagline,
    "{{description}}": options.description,
    "{{site}}": options.site,
    "{{youtube}}": normalizeYoutube(options.youtube),
    "{{year}}": String(new Date().getFullYear()),
  };
}

function render(text: string, tokens: Record<string, string>): string {
  let output = text;
  for (const [token, value] of Object.entries(tokens)) {
    output = output.replaceAll(token, value);
  }
  if (!tokens["{{youtube}}"]) {
    output = output.replace(/<!-- video:start -->[\s\S]*?<!-- video:end -->\s*/g, "");
  }
  return output;
}

/** The agent skill belongs in .agents/skills/<name>/, not at the project root. */
function targetPath(rel: string, tokens: Record<string, string>): string {
  if (rel === "agent-skill/SKILL.md") {
    return join(".agents", "skills", tokens["{{name}}"], "SKILL.md");
  }
  return render(rel, tokens);
}

async function* walkFiles(root: string): AsyncGenerator<string> {
  for await (const entry of Deno.readDir(root)) {
    const full = join(root, entry.name);
    if (entry.isDirectory) yield* walkFiles(full);
    else if (entry.isFile) yield full;
  }
}

async function isEmptyDir(path: string): Promise<boolean> {
  try {
    for await (const _ of Deno.readDir(path)) return false;
    return true;
  } catch (error) {
    if (error instanceof Deno.errors.NotFound) return true;
    throw error;
  }
}

async function main(): Promise<void> {
  const options = parse(Deno.args);

  if (!/^[a-z][a-z0-9-]*$/.test(options.name)) {
    throw new Error("--name must be lowercase letters, digits, and dashes (e.g. my-cli).");
  }
  if (!/^[A-Za-z0-9_.-]+\/[A-Za-z0-9_.-]+$/.test(options.repo)) {
    throw new Error("--repo must look like owner/name.");
  }
  if (!(await isEmptyDir(options.dest)) && !options.force) {
    throw new Error(`${options.dest} is not empty. Pass --force to write into it.`);
  }

  const tokens = tokenMap(options);
  let written = 0;

  for await (const file of walkFiles(TEMPLATES)) {
    const rel = relative(TEMPLATES, file).replaceAll("\\", "/");
    if (!options.siteEnabled && (rel === "netlify.toml" || rel.startsWith("site/"))) continue;
    if (!options.videoEnabled && rel.startsWith("video/")) continue;

    const target = join(options.dest, targetPath(rel, tokens));
    await Deno.mkdir(dirname(target), { recursive: true });
    const text = await Deno.readTextFile(file);
    await Deno.writeTextFile(target, render(text, tokens));

    if (target.endsWith(".sh")) {
      if (Deno.build.os !== "windows") await Deno.chmod(target, 0o755);
    }
    written++;
  }

  // Keep the generated tree canonical, including markdown tables whose widths change with tokens.
  try {
    const formatted = await new Deno.Command(Deno.execPath(), {
      args: ["fmt"],
      cwd: options.dest,
      stdout: "null",
      stderr: "piped",
    }).output();
    if (!formatted.success) {
      console.warn(`warning: deno fmt failed in ${options.dest}; run it manually.`);
    }
  } catch {
    console.warn("warning: could not run deno fmt on the generated project.");
  }

  console.log(`\nCreated ${options.name} in ${options.dest} (${written} files).\n`);
  console.log("Next:");
  console.log(`  cd ${options.dest}`);
  console.log("  deno fmt && deno lint && deno task check && deno task test");
  console.log("  git init -b main && git add -A && git commit -m \"feat: initial commit\"");
  console.log(`  gh repo create ${options.repo} --public --source . --push`);
  if (options.siteEnabled) {
    console.log(`  netlify deploy --prod --dir=site --no-build   # after: netlify sites:create`);
  }
  if (options.videoEnabled) {
    console.log("  cd video && npm install && npx remotion render Launch out/launch.mp4");
  }
  console.log("");
}

try {
  await main();
} catch (error) {
  console.error(`new-cli: ${error instanceof Error ? error.message : String(error)}`);
  Deno.exit(1);
}
