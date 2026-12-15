#!/usr/bin/env bash
# Deploys this checkout to Cloudflare Pages and checks what it serves. CI and release.yml run it.
#
#   BRANCH=main COMMIT=<sha> scripts/deploy.sh     production, https://peon.gg, for release.yml only
#   BRANCH=staging COMMIT=<sha> scripts/deploy.sh  what is on main, with the preview database
#   BRANCH=<branch> COMMIT=<sha> scripts/deploy.sh a preview, with the preview database
#
# Needs CLOUDFLARE_API_TOKEN and CLOUDFLARE_ACCOUNT_ID.
set -euo pipefail
cd "$(dirname "$0")/.."

# Two merges close together can finish their checks in the other order. Only the newest goes to staging.
if [ "$BRANCH" = staging ]; then
	newest="$(git ls-remote origin refs/heads/main | cut -f1)"
	if [ "$newest" != "$COMMIT" ]; then
		echo "main has moved on to $newest, which deploys itself"
		exit 0
	fi
fi

output="$(mktemp)"
trap 'rm -f "$output" public/release.json' EXIT
jq -n --arg version "$(jq -r .version package.json)" --arg commit "$COMMIT" '{version: $version, commit: $commit}' >public/release.json
WRANGLER_OUTPUT_FILE_PATH="$output" npx --no-install wrangler pages deploy --branch "$BRANCH" --commit-hash "$COMMIT"
url="$(jq -r 'select(.type == "pages-deploy").url' "$output")"

# The deployment's own address first: it shows this version even while peon.gg still answers with the last one.
node scripts/smoke.js "$url" "$COMMIT"
if [ "$BRANCH" = main ]; then
	node scripts/smoke.js https://peon.gg "$COMMIT"
	npx --no-install wrangler deploy -c workers/finder/wrangler.jsonc
fi
