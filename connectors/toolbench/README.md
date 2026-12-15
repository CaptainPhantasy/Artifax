# ToolBench plug — publish to the local shelf (serve or funnel)

The first hosting plug written for this platform. It publishes a finished site
to the ToolBench shelf on the `inference` server, inside the tailnet, with no
account, no API key, and no third party in the path.

`connectors/openai/` remains as received. This is ours.

## What it does

1. Packs the exact validated build (`skills/sites-hosting/scripts/package-site.sh`
   already stages `dist/` only).
2. Renders the finished site into a plain static bundle
   (`scripts/static-export.mjs`) — the pages plus the built client assets.
3. Places that bundle at one folder on the shelf, and records how it was
   released in `_publish.json` beside it.

Nothing else travels: no source, no drafts, no discarded options, no
`node_modules`, no build output from other sites.

## Ask the human first — every publish, every time

Two words, two different promises. Use these words; do not paraphrase them into
"public" and "private".

> **Serve** — only your own devices can open it. It is not on the public
> internet, and nobody you have not already invited can reach it.
>
> **Funnel** — anyone on the internet who has the link can open it, from
> anywhere, without logging in. There is no way to un-share a link people have
> already seen.

Then ask, in one line:

> "Which do you want for this one — **serve** (only your devices) or **funnel**
> (anyone with the link)?"

- Default to **serve** when the human does not answer, or answers ambiguously.
  Asking again later is cheap; publishing to the world is not.
- **Funnel requires the human's explicit yes in that exchange.** Do not treat a
  previous approval, a general "make it public", or your own judgment as
  approval for this site. A yes for one site never covers another.
- Never mention slugs, ports, routes, Tailscale, or file paths while asking.
  Those are yours to handle, not theirs to decide.

The mechanical half of that rule is enforced: `publish-site.sh` refuses
`--mode funnel` unless `--approved-public` is also passed.

## Publish

```bash
scripts/publish-site.sh PROJECT_DIR SLUG --mode serve|funnel [options]
```

- `SLUG` — one lowercase word for the site (`abyss`, `forge`, `jenn-day`). It
  becomes the address, so it should name the thing with no guesswork. Reuse the
  slug for re-publishing the same site; never reuse it for a different one.
- `--route PATH` — a page to render (repeatable; default `/`). Pass every real
  route; only what you name is exported.
- `--shelf DIR` — the shelf root. Defaults to `$TOOLBENCH_APPS_DIR`, else the
  mounted canonical path.
- `--dry-run` — render and validate, write nothing.
- `--force` — take a slug over from a different site. The release it displaces
  is moved aside, not deleted.

`--mode funnel` also needs `--approved-public`, and only after the human said
yes in that exchange.

Then:

- `serve` — done. The site is live to the mesh the moment it is on the shelf.
- `funnel` — the site is on the shelf, but **still tailnet-only**. One route
  has to be added on the server itself (see below). Never report a site as
  public before that route answers.

## Where it lands

| | |
|---|---|
| Shelf (canonical) | `/srv/organized/services/tailserve-dashboard/static/apps/<slug>/` |
| Shelf (mounted on a workstation) | `/Volumes/organized/services/tailserve-dashboard/static/apps/<slug>/` |
| Address on the mesh | `http://inference/apps/<slug>/` |
| Served by | the ToolBench service (FastAPI on `127.0.0.1:8087`), `static/` is its web root |
| Reach | tailnet only. No login — being on the mesh is the gate (`SERVER-MODEL.md`) |

An exported site is a folder of plain files, so it works the same under a static
server, `tailscale serve`, or `tailscale funnel`.

### The one server-side step, for public only

Run once, on `inference`, by someone with a shell there:

```bash
tailscale funnel --bg --set-path /apps/<slug>/ http://127.0.0.1:8087/apps/<slug>/
```

It proxies exactly one path out through Funnel, so only `/apps/<slug>/` becomes
public — not the shelf, and not any other site on it. Confirm the route answers
before telling the human the site is public.

Tailscale Funnel must be enabled for the tailnet (`funnel` node attribute) and
the route points at a loopback address, so the shelf itself stays unexposed.

## Contract

The plug obeys `skills/sites-hosting/SKILL.md`:

1. Takes the packaged archive unchanged.
2. Registers the site once — the slug is the registration, recorded in
   `_publish.json`; reuse it instead of rediscovering it.
3. Releases a copy tied to the exact validated source (the build's commit is
   recorded in `_publish.json`).
4. Reports one resolvable URL, or one plain-language reason and next step.
5. Prefers private access; public access needs the human's approval, captured in
   that exchange and recorded in the manifest.

## Failure modes

| Symptom | Meaning | Action |
|---|---|---|
| `Refused: --mode funnel ... needs --approved-public` | Approval was not captured | Ask the human, then publish with the flag |
| `Refused: '<slug>' is already published by '<site>'` | Slug collision | Pick a different word, or `--force` deliberately |
| `Shelf not reachable: <path>` | The mount is down (or the share is not attached) | Fix the mount or pass `--shelf`; do not publish "locally" and call it done |
| Site loads but assets 404 | A route served from a sub-path without re-exporting | Re-run the publish; the export rewrites asset URLs per page depth |
| Funnel requested, still unreachable off-mesh | The server-side route was never added | Add the route, re-test from outside the mesh, then report |

## Residual risk (stated, not hidden)

- The shelf serves every published app from one web root and one service. A
  public route exposes one path, but the whole shelf answers on the mesh.
- No login is a deliberate choice (`SERVER-MODEL.md`): reach is the gate. A
  slug that is easy to guess is therefore easy to enumerate by anyone who can
  reach the mesh.
- A Funnel route is per-path, not per-site, state on the server. It is not
  removed when a site is superseded; retiring a public site means removing its
  route on purpose.
