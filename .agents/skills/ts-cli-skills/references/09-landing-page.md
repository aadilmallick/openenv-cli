# 09 — Landing page: the signature theme

One static HTML file, no build step, Tailwind from CDN, deployed with Netlify. The full page lives at
`templates/site/index.html`; this file explains the system so you can edit it without breaking it.

## Theme tokens

```js
tailwind.config = {
  theme: {
    extend: {
      colors: { ink: "#07110f", panel: "#0b1916", mint: "#8fffc8", acid: "#c5ff75", line: "#1d3930" },
      fontFamily: {
        display: ["Space Grotesk", "ui-sans-serif", "system-ui", "sans-serif"],
        mono: ["JetBrains Mono", "ui-monospace", "SFMono-Regular", "monospace"],
      },
      boxShadow: {
        glow: "0 0 80px rgba(143,255,200,0.14)",
        card: "0 20px 60px rgba(0,0,0,0.24)",
      },
    },
  },
};
```

| Token   | Hex       | Use                                              |
| ------- | --------- | ------------------------------------------------ |
| `ink`   | `#07110f` | page background                                  |
| `panel` | `#0b1916` | cards, terminal body, code blocks                |
| `mint`  | `#8fffc8` | primary accent, links, success, primary CTA      |
| `acid`  | `#c5ff75` | secondary highlight, "fastest" chip, live dot    |
| `line`  | `#1d3930` | 1px borders, grid lines                          |
| slate-400/500 | Tailwind | body copy, meta labels                     |

Fonts: `Space Grotesk` 400–700 for display, `JetBrains Mono` 400–700 for code and labels, loaded from
Google Fonts with `preconnect` + `display=swap`.

Load Tailwind with `<script src="https://cdn.tailwindcss.com/3.4.17"></script>` and the inline config
**before** it is used. Pin the exact version: `cdn.tailwindcss.com` without a version is a moving
target and serves a build with different defaults.

## Texture and atmosphere

Two fixed background layers behind everything (`-z-10`, `pointer-events-none`):

```html
<div class="grid-fade absolute inset-x-0 top-0 h-[52rem]"></div>
<div class="absolute left-1/2 top-[-18rem] h-[38rem] w-[38rem] -translate-x-1/2 rounded-full bg-emerald-400/10 blur-3xl"></div>
```

```css
.grid-fade {
  background-image:
    linear-gradient(rgba(143,255,200,.065) 1px, transparent 1px),
    linear-gradient(90deg, rgba(143,255,200,.065) 1px, transparent 1px);
  background-size: 40px 40px;
  mask-image: linear-gradient(to bottom, black, transparent 82%);
}
.noise {
  background-image: url("data:image/svg+xml,...feTurbulence...");
}
```

Plus `::selection { background:#8fffc8; color:#07110f }` and a visible focus ring:
`:focus-visible { outline:2px solid #8fffc8; outline-offset:4px }`.

## Section recipe (in order)

1. **Sticky header** — `bg-ink/75 backdrop-blur-xl`, mono `◈` mark in a rounded mint-tinted square,
   wordmark with the second half in mint, 4–5 anchor links, pill "Install" CTA, mobile menu button
   with `aria-expanded`/`aria-controls`.
2. **Hero** — 2-column at `lg` (`1.02fr .98fr`). Left: pill eyebrow (`LOCAL-FIRST …` with a pulsing
   acid dot), h1 at `text-[5.2rem] leading-[.98] tracking-[-.055em]` with the second clause in mint,
   one paragraph, primary + secondary CTA, platform strip in uppercase mono. Right: terminal card with
   traffic lights, a `NAME / TERMINAL` title, status bar (`ENCRYPTED AT REST · MASKED BY DEFAULT`),
   and a floating stat chip.
3. **Three-step strip** — `border-y border-white/5 bg-white/[.018]`, three columns, mono `01 / verb`
   labels.
4. **Features** — 3-column grid of `rounded-2xl border border-line bg-panel/70 p-7` cards, each with a
   mono glyph tile in `bg-mint/10`, a headline, one paragraph, and a mono proof line. Hover:
   `-translate-y-1 border-mint/40`.
5. **Workflow** — numbered rows (`01`, `02`, `03`) with a code chip per row; the final row is tinted
   `border-mint/20 bg-mint/[.06]` to mark the payoff.
6. **Agent/technical section** — two columns: prose + checklist on the left, a config/code panel on
   the right with a header bar.
7. **Video** — `#video`, centered heading, then a `max-w-5xl` 16:9 iframe inside a bordered black
   card with a mint glow behind it and a meta bar underneath (title + "Watch on YouTube" link).
8. **Install** — three cards: curl (highlighted, `border-mint/40 bg-mint/[.07] shadow-glow`, "Fastest"
   chip, copy button), Homebrew (with `brew trust`), binaries. Copy button uses
   `navigator.clipboard.writeText` and an `aria-live` status.
9. **Closing CTA** — gradient band `from-mint/[.12]`, one strong line, one button.
10. **Footer** — mark, one-line positioning, links to GitHub / docs / releases.

Keep the page single-file and dependency-light: no framework, no build, no icon package. Glyphs
(`◈ •• → ⌨ {} ✦ ✓ ↗ ⧉`) are text.

## Copy rules

- Headline: a claim with a turn ("Secrets your agent can use. Not read."), not a feature list.
- Subhead: one sentence, <= 30 words, says what the tool does and the constraint it enforces.
- Every feature card ends with a concrete artifact (a filename, a masked value, a command) — proof
  beats adjectives.
- Use the real install command and the real repo URL. Placeholders are a launch blocker.

## Deploy

One-time:

```bash
netlify login
netlify sites:create --name mycli        # or link an existing site
netlify link
```

Every deploy:

```bash
netlify deploy --prod --dir=site --no-build
```

`--no-build` matters. Without it Netlify tries to install build plugins and can fail with
`npm error code EALLOWREMOTE ... Refusing to fetch ".../buildhooks.tgz"`. There is nothing to build.

`netlify.toml` at the repo root:

```toml
[build]
  publish = "site"

[[headers]]
  for = "/*"
  [headers.values]
    X-Content-Type-Options = "nosniff"
    Referrer-Policy = "strict-origin-when-cross-origin"

[[headers]]
  for = "/index.html"
  [headers.values]
    Cache-Control = "public, max-age=0, must-revalidate"
```

Verify after deploy:

```bash
curl -fsS -o /dev/null -w "%{http_code}\n" https://mycli.netlify.app
curl -fsS https://mycli.netlify.app | grep -c "mycli-linux-x86_64"
open https://mycli.netlify.app
```

## Custom domain (optional)

```bash
netlify domains:add mycli.dev          # after DNS is pointed at Netlify
```

Add the domain in the Netlify UI, wait for the Let's Encrypt certificate, then update `homepage`,
the formula, README, and the video's end card. A site that links to a stale domain is worse than no
domain.

## Accessibility and performance checks

- One `<h1>`; headings descend without skipping.
- Every icon-only control has `aria-label`; the mobile menu toggles `aria-expanded`.
- Contrast: mint on ink and white on ink pass; `text-slate-500` only for meta text.
- No layout shift from the iframe: wrap it in `aspect-video`, add `loading="lazy"`.
- Total page weight is ~40 KB of HTML plus Tailwind CDN and two font families. Do not add a hero
  video background; it fights the terminal card and doubles LCP.
- Tab through the page once before you call it done.

## Adding the video after launch

Upload to YouTube, then insert the standard embed inside the `#video` section:

```html
<div class="aspect-video">
  <iframe class="h-full w-full"
    src="https://www.youtube.com/embed/VIDEO_ID?si=..."
    title="mycli launch video" loading="lazy"
    allow="accelerometer; autoplay; clipboard-write; encrypted-media; gyroscope; picture-in-picture; web-share"
    referrerpolicy="strict-origin-when-cross-origin" allowfullscreen></iframe>
</div>
```

Deploy again and verify the iframe URL is present in the served HTML.
