import { runCli } from "./src/cli.ts";

// Keep the entrypoint trivial: all dispatch lives in src/cli.ts so tests can call it directly.
Deno.exit(await runCli(Deno.args));
