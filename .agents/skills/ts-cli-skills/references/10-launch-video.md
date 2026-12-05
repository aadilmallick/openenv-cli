# 10 — Launch video with Remotion

A 20–30 second silent film: problem, product, demo, guarantees, install. Rendered locally, uploaded to
YouTube, embedded on the site. Template: `templates/video/`.

## Scaffold

```bash
mkdir video && cd video
npm init -y
npm i remotion@4.0.548 @remotion/cli@4.0.548 @remotion/google-fonts@4.0.548 react@19 react-dom@19
npm i -D @types/react typescript @remotion/eslint-config-flat eslint prettier
```

Then create `remotion.config.ts`, `src/Root.tsx`, `src/Launch.tsx`, and `src/content.ts` from the
template. Add scripts:

```json
{
  "scripts": {
    "dev": "remotion studio",
    "build": "remotion bundle",
    "render": "remotion render Launch out/launch.mp4",
    "lint": "eslint src && tsc"
  }
}
```

Keep the `video/` directory out of the Deno workspace: add it to `deno.json` `exclude` and to
`.gitignore` for `out/` and `build/`. Remotion's TSX and the Deno project's TS must not share a
tsconfig.

Check the installed skills before authoring: Remotion's composition, font, and render skills encode
current API details that change across minors.

## Composition structure

```tsx
<Composition id="Launch" component={Launch} durationInFrames={720} fps={30} width={1920} height={1080} />
```

720 frames at 30fps = 24 seconds. Scene timings for the reference cut:

| Scene       | From | Frames | Content                                        |
| ----------- | ---- | ------ | ---------------------------------------------- |
| Problem     | 0    | 112    | The pain, one sentence, big type               |
| Introducing | 100  | 152    | Product name, tagline                          |
| Demo        | 240  | 282    | Terminal: add → masked read → exec             |
| Guarantees  | 506  | 108    | Three cards (encrypted / masked / exec-only)   |
| Install     | 596  | 124    | Name, one-liner, repo + site URLs              |

Overlap scenes by ~12 frames so the crossfade hides the cut. Each `Scene` fades in over 14 frames,
holds, and fades out over 14. `Sequence` handles the offset; don't animate absolute frames by hand.

## Visual parity with the landing page

Use the same tokens: `ink #07110f`, `panel #0b1916`, `mint #8fffc8`, `acid #c5ff75`, `line #1d3930`,
slate `#94a3b8`, dim `#64748b`. Fonts via `@remotion/google-fonts/SpaceGrotesk` and
`@remotion/google-fonts/JetBrainsMono`, loaded once at module scope:

```tsx
const display = loadFont().fontFamily;
const mono = loadMonoFont().fontFamily;
```

Reusable primitives worth keeping in the template:

- `Backdrop` — drifting 64px grid with a radial mask + breathing mint glow.
- `Scene` — fade/slide wrapper driven by `useCurrentFrame`.
- `Typed` — character-reveal with a blinking caret, for terminal commands.
- `TerminalLine` — staggered fade + slide for output lines.
- `Guarantee` — icon tile, title, caption card.

On a 1920×1080 canvas: body type 26–38px, headlines 64–116px, giant wordmark 208px. Terminal panel
1560px wide with 34px mono and 1.7 line-height reads well at 1080p and stays legible at 720p.

## Content rules

- 5 scenes maximum. Every word must be readable in under two seconds.
- One idea per scene. The demo carries the product; do not narrate it with paragraphs.
- Show real command output, including the masked value. That is the product's promise in one frame.
- End card: name, one-liner, repo URL, site URL. No QR code, no "like and subscribe".
- Silent by default. If you add music, it must be licensed for commercial use and mixed to a
  consistent level; do not ship an unlicensed track because "it's just a demo".

## Edit content only

The template separates copy from layout in `src/content.ts`:

```ts
export const content = {
  name: "mycli",
  tagline: "Does one thing well.",
  problem: ["Your config file is", "one read away from", "a transcript."],
  commands: [
    { command: "mycli add prod --protected", result: "✓ encrypted · plaintext removed" },
    { command: "mycli get prod API_KEY", result: "sk_••••••••••••3f9a  ← masked" },
    { command: "mycli exec prod -- npm run deploy", result: "✓ finished · nothing secret printed" },
  ],
  guarantees: [
    { icon: "◈", title: "Encrypted", caption: "AES-256-GCM at rest" },
    { icon: "••", title: "Masked", caption: "safe output by default" },
    { icon: "→", title: "Exec-only", caption: "secrets reach processes" },
  ],
  repo: "github.com/owner/mycli",
  site: "mycli.netlify.app",
};
```

## Preview and render

```bash
cd video
npm run dev                                  # Remotion Studio, scrub the timeline
npx remotion render Launch out/launch.mp4    # final
ffprobe -v error -show_entries format=duration:stream=width,height,r_frame_rate \
  -of default=nw=1 out/launch.mp4
```

Expected: `duration≈24.0`, `width=1920`, `height=1080`, `r_frame_rate=30/1`.

Inspect stills before uploading — do not trust the timeline alone:

```bash
npx remotion still Launch out/frame-300.png --frame=300
```

Look at first/last frame of each scene for clipped text, overlapping elements, and font fallback.
Fonts that failed to load silently fall back to a system face.

## Common failures

| Symptom                              | Cause / fix                                                    |
| ------------------------------------ | -------------------------------------------------------------- |
| `Could not find composition "Launch"` | `Root.tsx` not registered; check `src/index.ts` entry           |
| Version mismatch error               | `remotion` and `@remotion/*` versions differ; pin all to one    |
| Fonts render as serif                | Google Fonts loader imported but family not applied             |
| Black frames at scene boundaries     | `Sequence` offset + fade overlap mismatched; check `from`       |
| Render dies on memory                | Use `--concurrency=2`, close the Studio, avoid 4K              |
| MP4 huge                             | Default CRF is fine; 1080p30 under 5 MB is normal for 24s       |

## Publish

1. Upload to YouTube (unlisted until launch), title = product name + one-liner, description with repo,
   site, and install command.
2. Copy the embed URL: `https://www.youtube.com/embed/<ID>`.
3. Insert the iframe into `site/index.html` (see `09`) and deploy.
4. Keep `out/*.mp4` gitignored; the source composition is the deliverable, not the binary. If the repo
   should host the file, attach it to the GitHub release rather than committing it.
