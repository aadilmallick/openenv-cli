/**
 * Edit this file only. Layout, timing, and the visual system live in Launch.tsx,
 * so the copy can change without touching animation code.
 */
export const content = {
  name: "{{name}}",
  tagline: "{{tagline}}",
  problem: ["Your project config is", "one wrong edit away", "from a broken deploy."],
  commands: [
    { command: "{{name}} init", result: "✓ created {{name}}.json" },
    { command: "{{name}} set API_URL https://api.example.com", result: "Added API_URL" },
    { command: "{{name}} list", result: "API_URL  LOG_LEVEL  two keys, one file" },
  ],
  guarantees: [
    { icon: "◈", title: "Atomic", caption: "writes never truncate" },
    { icon: "{}", title: "Scriptable", caption: "json + stable exit codes" },
    { icon: "✦", title: "Portable", caption: "one binary, six targets" },
  ],
  repo: "github.com/{{repo}}",
  site: "{{site}}",
};
