#!/usr/bin/env bash
# One open issue per problem, for a scheduled check: GitHub emails its owner when it opens and when it closes.
#
#   TITLE=... RUN_URL=... scripts/alert-issue.sh failed "what to do about it"   open it, unless it is open already
#   TITLE=... RUN_URL=... scripts/alert-issue.sh passed                         close it, if it is open
#
# Needs gh with issues: write, and GITHUB_REPOSITORY and GITHUB_REPOSITORY_OWNER as Actions sets them.
set -euo pipefail

issues="repos/$GITHUB_REPOSITORY/issues"
# Only issues this workflow opened: anyone can open one with the same title.
open="$(gh api --paginate "$issues?state=open&creator=github-actions%5Bbot%5D&per_page=100" | jq -r '.[] | select(.title == env.TITLE) | .number' | sed -n 1p)"

case "$1" in
failed)
	[ -z "$open" ] || exit 0
	gh api -X POST "$issues" -f title="$TITLE" -f body="$2

Failing run: $RUN_URL

The next scheduled run that passes closes this issue." -f "assignees[]=$GITHUB_REPOSITORY_OWNER" >/dev/null
	;;
passed)
	[ -n "$open" ] || exit 0
	gh api -X POST "$issues/$open/comments" -f body="Passing again: $RUN_URL" >/dev/null
	gh api -X PATCH "$issues/$open" -f state=closed -f state_reason=completed >/dev/null
	;;
*)
	echo "usage: $0 failed <message> | passed" >&2
	exit 2
	;;
esac
