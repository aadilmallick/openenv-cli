import { basename, sep } from "node:path";
import { Command, type CommandContext, type CommandOutput } from "../command.ts";
import { IOError, UsageError } from "../errors.ts";
import { VERSION } from "../version.ts";

const DEFAULT_REPOSITORY = "aadilmallick/openenv-cli";

export class UpgradeCommand extends Command {
  readonly name = "upgrade";
  readonly summary = "Replace the openenv binary with a newer release";
  override readonly usage = "openenv upgrade [version]";
  override readonly requiresConfig = false;
  override readonly details =
    "Downloads the latest release (or the version you name), verifies its SHA-256\n" +
    "checksum, and replaces the running openenv binary.";
  override readonly examples = [
    "openenv upgrade",
    "openenv upgrade 0.3.0",
  ];

  async execute(ctx: CommandContext): Promise<CommandOutput> {
    const requested = ctx.args.positionalAt(0);
    const requestedVersion = requested === undefined ? undefined : normalizeVersion(requested);
    const executable = Deno.execPath();
    const executableName = basename(executable);
    if (executableName === "deno" || executableName === "deno.exe") {
      throw new UsageError(
        "openenv is running from source, so it cannot replace itself.",
        "Install the compiled binary first (see the README), or run `deno task compile`.",
      );
    }
    const parts = executable.split(sep);
    if (parts.includes("Cellar") || parts.includes("homebrew") || parts.includes("linuxbrew")) {
      throw new UsageError(
        "openenv was installed with Homebrew.",
        "Run `brew upgrade openenv` instead.",
      );
    }

    const repository = Deno.env.get("OPENENV_REPOSITORY") ?? DEFAULT_REPOSITORY;
    const asset = releaseAssetName();
    const targetVersion = requestedVersion ?? await fetchLatestVersion(repository);

    if (targetVersion === VERSION) {
      return {
        text: `openenv ${VERSION} is already up to date.`,
        data: { current: VERSION, version: targetVersion, updated: false },
      };
    }

    const releaseBase = `https://github.com/${repository}/releases/download/v${targetVersion}`;
    ctx.stderr(`Downloading openenv ${targetVersion} (${asset})...\n`);
    const [binaryResponse, checksumsResponse] = await Promise.all([
      fetchOrThrow(`${releaseBase}/${asset}`, `download openenv ${targetVersion}`),
      fetchOrThrow(`${releaseBase}/SHA256SUMS`, `download checksums for openenv ${targetVersion}`),
    ]);
    const binary = new Uint8Array(await binaryResponse.arrayBuffer());
    const checksums = await checksumsResponse.text();

    const expected = findChecksum(checksums, asset);
    if (expected === undefined) {
      throw new IOError(`No checksum found for ${asset} in release v${targetVersion}.`);
    }
    const actual = await sha256Hex(binary);
    if (actual !== expected) {
      throw new IOError(
        `Checksum verification failed for ${asset}.`,
        "The download may be corrupt. Try the upgrade again.",
      );
    }

    const temporaryPath = `${executable}.upgrade-${crypto.randomUUID()}.tmp`;
    try {
      await Deno.writeFile(temporaryPath, binary, { mode: 0o755 });
      await Deno.rename(temporaryPath, executable);
    } catch (error) {
      await Deno.remove(temporaryPath).catch(() => {});
      if (error instanceof Deno.errors.PermissionDenied) {
        throw new IOError(
          `Cannot write to ${executable}.`,
          "Run the command with permission to write there, or reinstall with install.sh.",
        );
      }
      throw new IOError(
        `Could not replace ${executable}: ${
          error instanceof Error ? error.message : String(error)
        }`,
        "Close other openenv processes and try again, or reinstall with install.sh.",
      );
    }

    return {
      text: `Upgraded openenv ${VERSION} -> ${targetVersion} (${executable}).`,
      data: {
        current: VERSION,
        version: targetVersion,
        updated: true,
        path: executable,
      },
    };
  }
}

export function releaseAssetName(): string {
  const os = Deno.build.os === "darwin"
    ? "macos"
    : Deno.build.os === "linux"
    ? "linux"
    : Deno.build.os === "windows"
    ? "windows"
    : undefined;
  if (os === undefined) {
    throw new UsageError(`Unsupported operating system: ${Deno.build.os}.`);
  }
  const arch = Deno.build.arch === "x86_64"
    ? "x86_64"
    : Deno.build.arch === "aarch64"
    ? "aarch64"
    : undefined;
  if (arch === undefined) {
    throw new UsageError(`Unsupported CPU architecture: ${Deno.build.arch}.`);
  }
  return `openenv-${os}-${arch}${os === "windows" ? ".exe" : ""}`;
}

function normalizeVersion(raw: string): string {
  const version = raw.startsWith("v") ? raw.slice(1) : raw;
  if (!/^\d+\.\d+\.\d+$/.test(version)) {
    throw new UsageError(
      `Invalid version "${raw}".`,
      "Use a release version such as 0.3.0, or omit it to get the latest release.",
    );
  }
  return version;
}

async function fetchLatestVersion(repository: string): Promise<string> {
  const response = await fetchOrThrow(
    `https://api.github.com/repos/${repository}/releases/latest`,
    "find the latest openenv release",
    { Accept: "application/vnd.github+json" },
  );
  let payload: { tag_name?: unknown };
  try {
    payload = await response.json();
  } catch {
    throw new IOError("GitHub returned an unreadable release response.");
  }
  if (typeof payload.tag_name !== "string") {
    throw new IOError("GitHub did not report a release tag.");
  }
  return normalizeVersion(payload.tag_name);
}

async function fetchOrThrow(
  url: string,
  action: string,
  headers: Record<string, string> = {},
): Promise<Response> {
  let response: Response;
  try {
    response = await fetch(url, { headers: { "User-Agent": `openenv/${VERSION}`, ...headers } });
  } catch (error) {
    throw new IOError(
      `Could not ${action}: ${error instanceof Error ? error.message : String(error)}`,
      "Check your network connection and try again.",
    );
  }
  if (!response.ok) {
    await response.body?.cancel();
    throw new IOError(`Could not ${action}: HTTP ${response.status}.`);
  }
  return response;
}

export function findChecksum(checksums: string, asset: string): string | undefined {
  for (const line of checksums.split(/\r?\n/)) {
    const fields = line.trim().split(/\s+/);
    if (fields.length >= 2 && fields[1] === asset) return fields[0].toLowerCase();
  }
  return undefined;
}

async function sha256Hex(bytes: Uint8Array<ArrayBuffer>): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest("SHA-256", bytes));
  return Array.from(digest, (byte) => byte.toString(16).padStart(2, "0")).join("");
}
