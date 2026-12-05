import { fileURLToPath } from "node:url";
import { runCli } from "../src/cli.ts";

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
}

export type Runner = (...argv: string[]) => Promise<RunResult>;

/** Runs the CLI in-process with captured output. Fast, and covers dispatch + exit codes. */
export function makeRunner(cwd: string): Runner {
  return async (...argv: string[]): Promise<RunResult> => {
    let stdout = "";
    let stderr = "";
    const code = await runCli(argv, {
      cwd,
      stdout: (text) => {
        stdout += text;
      },
      stderr: (text) => {
        stderr += text;
      },
      interactive: false,
    });
    return { code, stdout, stderr };
  };
}

/** Creates a temp project, runs `init`, and cleans up even when an assertion throws. */
export async function withProject(
  fn: (dir: string, run: Runner) => Promise<void>,
  options: { init?: boolean } = {},
): Promise<void> {
  const dir = await Deno.makeTempDir({ prefix: "{{name}}-test-" });
  try {
    const run = makeRunner(dir);
    if (options.init !== false) {
      const result = await run("init");
      if (result.code !== 0) {
        throw new Error(`init failed (${result.code}): ${result.stderr}`);
      }
    }
    await fn(dir, run);
  } finally {
    await Deno.remove(dir, { recursive: true });
  }
}

export async function mustRun(
  run: Runner,
  ...argv: string[]
): Promise<RunResult> {
  const result = await run(...argv);
  if (result.code !== 0) {
    throw new Error(
      `command failed (${result.code}): ${argv.join(" ")}\n${result.stderr}`,
    );
  }
  return result;
}

export const MAIN = fileURLToPath(new URL("../main.ts", import.meta.url));
