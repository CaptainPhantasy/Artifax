# Authentication

Sites built from this platform ship with **no login**. Every page is public.
Who can reach a site is decided by the host that serves it, not by the app.

## Default: no login

Do not add a sign-in flow, an auth provider, or auth routes to a site unless
the product explicitly needs per-person accounts.

"Per-person accounts" means the site must remember a specific individual
across visits — saved records, a personal dashboard, or writes attributed to
a named user. A portfolio, landing page, or brochure site never needs this.

## Sharing without login

Two levels cover almost everything, and neither needs an account:

- **Public** — anyone with the address can open the site. Nothing to build.
- **Specific people** — hand each person an unguessable address (or a secret
  link). The host enforces this; the app stays anonymous.

Both are enforced by the host, so the same build works under either setting
with no code change.

## If a product needs real accounts

Do not default to any provider, and do not scaffold an auth stack from a
starter. Confirm the platform's chosen auth path first, then implement it as
its own scoped change. Keep authorization decisions in server-side code.

## Access control is the host's job

The site does not decide who may see it. Set access at the host: private
first; open or shared only on explicit approval.
