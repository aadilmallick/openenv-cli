#!/usr/bin/env -S deno run --allow-read --allow-write --allow-env --allow-run --allow-sys --allow-net=127.0.0.1,github.com,api.github.com,objects.githubusercontent.com,release-assets.githubusercontent.com
import { runCli } from "./src/cli.ts";

if (import.meta.main) {
  Deno.exit(await runCli(Deno.args));
}
