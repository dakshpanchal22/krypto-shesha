#!/usr/bin/env bash
# Bump the asset version everywhere so a deploy is never served from cache.
set -e
V="${1:?usage: ./deploy.sh <version>}"
cd "$(dirname "$0")"
find terminal/js -name '*.js' -print0 | xargs -0 sed -i -E "s#(from '\.{1,2}/[^']*\.js)(\?v=[0-9]+)?'#\1?v=${V}'#g"
sed -i -E "s#(js/app\.js)(\?v=[0-9]+)?\"#\1?v=${V}\"#" terminal/index.html
sed -i -E "s#(css/terminal\.css)(\?v=[0-9]+)?\"#\1?v=${V}\"#" terminal/index.html
printf '{"build": %s}\n' "${V}" > version.json
echo "versioned at v=${V} and version.json written"
