# vinext-starter

A clean full-stack starter running on
[vinext](https://github.com/cloudflare/vinext), with optional Cloudflare D1
and Drizzle support.

## Prerequisites

- Node.js `>=22.13.0`

## Quick Start

```bash
npm install
npm run dev
npm run build
```

This starter does not use `wrangler.jsonc`.

## Included Shape

- edit site code under `app/`
- `.sites/hosting.json` declares optional logical D1 and R2 bindings
- `vite.config.ts` simulates declared bindings for local development
- `build/sites-vite-plugin.ts` packages deployment metadata on build
- `db/schema.ts` starts intentionally empty
- `examples/d1/` contains an optional D1 example surface
- `drizzle.config.ts` supports local migration generation when needed
- if your sandbox cannot deliver file-change events, set
  `SITES_HMR_POLLING=1` to switch HMR to polling

## No login

Sites built from this starter ship with **no authentication**. Every page is
public. Who can see a site is decided by the host that serves it — an
unguessable URL for "only these people", or open for "anyone" — never by the
app itself.

Do not add a sign-in flow, an auth provider, or auth routes unless the
product explicitly needs per-person accounts (sign-in that remembers an
individual across visits). If that need appears, confirm the platform's auth
path before building it.

## Useful Commands

- `npm run dev`: start local development
- `npm run build`: verify the vinext build output
- `npm test`: build the starter and verify its rendered loading skeleton
- `npm run lint`: eslint
- `npm run db:generate`: generate Drizzle migrations after schema changes

## Learn More

- [vinext Documentation](https://github.com/cloudflare/vinext)
- [Drizzle D1 Guide](https://orm.drizzle.team/docs/get-started/d1-new)
