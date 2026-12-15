# Style selection: the Legacy Design Studio Stylebook

Before this skill invents a look, check whether the owner already has a chosen
one. The Stylebook is a browser gallery of **117 ready-made styles** — 67 design
skills from `awesome-design-skills` and 50 Hallmark themes — and it can fit a
project's own content into any of them and export the result as a handoff.

Use it when the answer to "what should this site look like?" should come from a
catalog rather than from a blank page. Skip it when the project already has a
design system the owner wants kept.

## Where it lives

- Application: `/Volumes/Storage/Legacy_Design_Studio/stylebook`
  (repository: `CaptainPhantasy/legacy-design-studio-stylebook`, private)
- It reads two sibling catalogs from the studio root: `awesome-design-skills`
  and `hallmark`. It does not vendor or modify them.

This is a machine-local tool, not part of the Artifax repository. Artifax's
skills describe *how* to build a site; the Stylebook is *where the look comes
from* when the owner wants a catalog choice.

## Running it

```bash
cd /Volumes/Storage/Legacy_Design_Studio
python3 stylebook/server.py --port 8123
```

Then open `http://127.0.0.1:8123/stylebook/`. The bare root redirects there, so
both URLs work. Opening `stylebook/index.html` directly works in Chromium too,
but the bundled server is required for saved-HTML import, URL import, and
share links.

One-time dependency for the saved-HTML renderer:

```bash
cd /Volumes/Storage/Legacy_Design_Studio/stylebook/render && npm install --omit=dev
```

That renderer needs Node.js and a system Chrome/Chromium. Live design-skill
demos are external Vercel pages and need a network connection.

## The four ways to read a style

| Mode | What it shows |
| --- | --- |
| **Live demo** (default) | the real page behind the catalog thumbnail, responsive at every width |
| **Your project** | the owner's own content fitted into the actual style page |
| **Capture** | the catalog's 1022 × 636 marketing screenshot, for an exact reference |
| **Specimen** | an offline page generated from the skill's `DESIGN.md` tokens |

Five widths are checked for every style: iPhone 390, iPad 834, Desktop 1440,
Wide 1920, Ultrawide 2560.

## Making it the project's design

1. **Make it yours** opens a project form: name, tagline, description, CTA,
   logo, hero image.
2. **Import** an existing site — a folder in the browser, a saved HTML export
   through the headless renderer, or a public URL through the server. Nothing
   from a folder import is uploaded.
3. **Multi-page fit** — choose Home, Services, Contact and any imported pages;
   each is fitted into the same style layout.
4. **Style appearance** — As designed, Light, Dark or System. A style with no
   real toggle shows a labeled simulation, and the designed appearance stays
   the reference.
5. **Export handoff** — a ZIP containing `HANDOFF.md`, `preview.html`, numbered
   fitted page files, `pages.json`, the selected `SKILL.md` / `DESIGN.md`
   source, project metadata, assets, and a prompt for an implementing agent.

## How this connects to this skill

An exported handoff gives you the chosen style's real CSS and assets. Treat
that as the source of truth and translate it into the token contract in
[design system](design-system.md) — do not inline the style's raw values into
site code, which the non-negotiables in `SKILL.md` forbid. Where the style and
the token system disagree, the token system wins and the style informs the
choices of scale, colour and typography.

If a style cannot be expressed without raw values, add the missing tokens
rather than bypassing the system.

## Refreshing the catalog

The catalog data is embedded in `index.html`, so it goes stale when the parent
catalogs change. Regenerate it from the studio root:

```bash
python3 stylebook/build.py
```

It reads `../awesome-design-skills/skills/<slug>/DESIGN.md`, the marketing PNG
per slug, `../hallmark/site/themes/<slug>/`, the Hallmark webp assets, and
`stylebook/stylebook-demos.json` (the live demo URL for each design skill).

## What it cannot do

- It is not reachable from a hosted agent or over the internet; it runs on the
  Mac and is reached through loopback or the tailnet.
- The fitted preview references the style's real CSS and assets, so it needs
  network access to the live demo or theme.
- It does not modify the catalogs, and it does not write into the site project
  it is fitting; the export is a separate ZIP.
