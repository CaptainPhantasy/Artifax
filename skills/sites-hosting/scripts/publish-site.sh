#!/usr/bin/env bash
set -euo pipefail

# Publish a finished Sites project to the ToolBench shelf on `inference`.
#
#   publish-site.sh PROJECT_DIR SLUG --mode serve|funnel [options]
#
#   --mode serve            tailnet-only: your own devices reach it. (private)
#   --mode funnel           anyone with the link. REQUIRES --approved-public.
#   --approved-public       records the human's explicit approval to go public.
#   --route PATH            page to export (repeatable; default "/")
#   --shelf DIR             shelf root (default $TOOLBENCH_APPS_DIR, else the
#                           canonical path below)
#   --dry-run               render and validate; write nothing to the shelf
#   --force                 replace a slug that a different site already owns
#
# Publishes only the finished site: the rendered pages plus the built client
# assets. Sources, drafts, and discarded options are never copied.
#
# Exit: 0 published (or dry run), 1 refused, 2 bad usage/missing build.

# The shelf is the static app root of the ToolBench service on `inference`:
# /srv/organized/services/tailserve-dashboard/static/apps — one folder per app,
# served as /apps/<slug>/. It is mounted on a workstation as shown below.
DEFAULT_SHELF="/Volumes/organized/services/tailserve-dashboard/static/apps"

project="${1:-}"
slug="${2:-}"
[[ -n "$project" && -n "$slug" ]] || {
  echo "usage: publish-site.sh PROJECT_DIR SLUG --mode serve|funnel [--approved-public] [--route PATH] [--shelf DIR] [--dry-run] [--force]" >&2
  exit 2
}
shift 2

mode=""
approved_public=0
dry_run=0
force=0
shelf="${TOOLBENCH_APPS_DIR:-$DEFAULT_SHELF}"
routes=()

while [[ $# -gt 0 ]]; do
  case "$1" in
    --mode) mode="${2:?--mode needs serve or funnel}"; shift 2 ;;
    --approved-public) approved_public=1; shift ;;
    --route) routes+=("${2:?--route needs a path}"); shift 2 ;;
    --shelf) shelf="${2:?--shelf needs a directory}"; shift 2 ;;
    --dry-run) dry_run=1; shift ;;
    --force) force=1; shift ;;
    *) echo "unknown option: $1" >&2; exit 2 ;;
  esac
done

[[ "$mode" == "serve" || "$mode" == "funnel" ]] || {
  echo "Refused: publish needs an explicit mode — --mode serve (tailnet only) or --mode funnel (public, needs --approved-public)." >&2
  exit 1
}

# Public access is a decision, never a side effect. The agent asks; the human
# answers; only then does this flag exist.
if [[ "$mode" == "funnel" && "$approved_public" != "1" ]]; then
  echo "Refused: --mode funnel makes the site public and needs --approved-public, set only after the human approved it." >&2
  echo "Serve it tailnet-only first (--mode serve) if approval has not been given." >&2
  exit 1
fi

[[ "$slug" =~ ^[a-z0-9][a-z0-9-]*$ ]] || {
  echo "Refused: slug must be lowercase kebab-case (letters, digits, dashes): got '$slug'." >&2
  exit 1
}

script_dir="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
project="$(cd "$project" && pwd)"

test -f "$project/dist/server/index.js" || {
  echo "Missing $project/dist/server/index.js — run \`npm run build\` first." >&2
  exit 2
}

if [[ ${#routes[@]} -eq 0 ]]; then
  routes=("/")
fi

# --- 1. package the exact validated build (dist only) ------------------------
archive="$(mktemp -t "sites-$slug-XXXXXX").tar.gz"
trap 'rm -f "$archive"; rm -rf "${stage:-}"' EXIT
"$script_dir/package-site.sh" "$project" "$archive" >/dev/null

# --- 2. render the finished site into a static bundle ------------------------
stage="$(mktemp -d)"
bundle="$stage/bundle"
mkdir -p "$bundle"
node "$script_dir/static-export.mjs" "$project" "$bundle" "${routes[@]}" >"$stage/export.json"

file_count="$(find "$bundle" -type f | wc -l | tr -d ' ')"
bytes="$(du -sk "$bundle" | awk '{print $1 * 1024}')"
commit="$(git -C "$project" rev-parse --short HEAD 2>/dev/null || echo "")"
published_at="$(date -u +%Y-%m-%dT%H:%M:%SZ)"

cat >"$bundle/_publish.json" <<JSON
{
  "slug": "$slug",
  "site": "$(basename "$project")",
  "mode": "$mode",
  "public": $([[ "$mode" == "funnel" ]] && echo true || echo false),
  "approved_public": $([[ "$approved_public" == "1" ]] && echo true || echo false),
  "routes": [$(
    printf '%s\n' "${routes[@]}" | sed 's/.*/"&"/' | paste -sd, -
  )],
  "commit": "$commit",
  "files": $file_count,
  "bytes": $bytes,
  "published_at": "$published_at",
  "published_by": "${USER:-unknown}",
  "owner_slug_path": "$slug"
}
JSON

url="http://inference/apps/$slug/"

if [[ "$dry_run" == "1" ]]; then
  echo "Dry run — nothing written to the shelf."
  echo "Would publish $file_count files ($((bytes / 1024)) KB) as '$slug' in $mode mode."
  echo "URL would be: $url"
  exit 0
fi

# --- 3. place it on the shelf ------------------------------------------------
test -d "$shelf" || {
  echo "Shelf not reachable: $shelf" >&2
  echo "Set TOOLBENCH_APPS_DIR or pass --shelf; the shelf lives on the inference server." >&2
  exit 2
}

target="$shelf/$slug"
if [[ -e "$target" ]]; then
  owner="$(sed -n 's/.*"site": "\([^"]*\)".*/\1/p' "$target/_publish.json" 2>/dev/null || true)"
  if [[ -n "$owner" && "$owner" != "$(basename "$project")" && "$force" != "1" ]]; then
    echo "Refused: '$slug' is already published by '$owner'." >&2
    echo "Pick another slug, or pass --force to take the name over (the current one is kept, not deleted)." >&2
    exit 1
  fi
  # Nothing is deleted on this server: the superseded release is moved aside.
  mv "$target" "$shelf/$slug.superseded-$published_at"
fi

mv "$bundle" "$target"

echo "Published '$slug' in $mode mode: $file_count files, $((bytes / 1024)) KB, commit ${commit:-none}."
echo "URL: $url"
if [[ "$mode" == "serve" ]]; then
  echo "Reach: your own devices only. Nobody else can open it."
else
  echo "Reach: anyone with the link, once the public route is switched on."
  echo "One command still has to run on the server itself (Tailscale Funnel needs a route there):"
  echo "  tailscale funnel --bg --set-path /apps/$slug/ http://127.0.0.1:8087/apps/$slug/"
  echo "Until it runs, the site stays reachable only to your own devices."
fi
