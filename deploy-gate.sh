#!/usr/bin/env bash
# Deploy gate: prove the bytes that landed are the bytes on this disk.
#
# Why this exists: on 17 Dec 01:55 IST a book.js was committed from content assembled inside the
# GitHub web upload page. It landed as 60,566 characters from a 22,335 character source, parsed in
# Node and failed in Chrome, and the BOOK panel was dead for three minutes. The check I ran before
# committing measured the text I had built, not the file that arrived, so it could not fail.
#
# Usage:  ./deploy-gate.sh <commit-sha> <path> [<path> ...]
#         ./deploy-gate.sh HEAD terminal/js/app.js terminal/index.html version.json
# Exits non-zero if any served file differs from the local copy, or if a JS file does not parse.
set -u
SHA="${1:?usage: ./deploy-gate.sh <commit-sha> <path>...}"; shift
REPO="dakshpanchal22/krypto-shesha"
if [ "$SHA" = "HEAD" ]; then
  # The commits endpoint is cached, and a cached answer once made this gate report a false mismatch
  # against a head that was already deployed. The cache-buster is not cosmetic: without it the gate
  # refuses good deploys, which is the safe direction but wastes the deploy window.
  SHA=$(curl -s "https://api.github.com/repos/$REPO/commits/main?t=$(date +%s)" | sed -n 's/.*"sha": "\([0-9a-f]\{40\}\)".*/\1/p' | head -1)
fi
# fail loudly on a commit that does not exist, rather than hashing a 404 body and calling it a diff
if [ ${#SHA} -ne 40 ] || ! curl -sf -o /dev/null "https://api.github.com/repos/$REPO/commits/$SHA?t=$(date +%s)"; then
  echo "GATE FAILED: $SHA is not a commit in $REPO"; exit 2
fi
echo "gate: $REPO @ $SHA  (verified: commit exists)"
FAIL=0
for f in "$@"; do
  [ -f "$f" ] || { echo "MISSING LOCALLY  $f"; FAIL=1; continue; }
  local_sha=$(sha256sum "$f" | cut -d' ' -f1)
  URL="https://raw.githubusercontent.com/$REPO/$SHA/$f"
  served_sha=$(curl -sL "$URL" | sha256sum | cut -d' ' -f1)
  if [ "$local_sha" != "$served_sha" ]; then
    echo "MISMATCH          $f  local=$local_sha served=$served_sha  from $URL"; FAIL=1; continue
  fi
  case "$f" in
    *.js) curl -sL "https://raw.githubusercontent.com/$REPO/$SHA/$f" > /tmp/gate-served.js
          if ! node --check /tmp/gate-served.js 2>/dev/null; then
            echo "SERVED JS BROKEN  $f  (parses locally, does not parse as served)"; FAIL=1; continue
          fi ;;
  esac
  echo "OK                $f  $local_sha  from $URL"
done
if [ "$FAIL" -ne 0 ]; then echo "GATE FAILED: do not call this deploy good"; exit 1; fi
echo "gate passed at $SHA: served bytes match this working copy"
echo "still required: smoke test in the browser (no 'panel failed' text, every panel mounts)"
