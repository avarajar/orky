#!/usr/bin/env bash
# Assembles the landing page into site/dist, with the recordings when site/videos holds them.
set -euo pipefail
cd "$(dirname "$0")"

rm -rf dist
mkdir -p dist
cp index.html styles.css main.js dist/
cp ../packages/console/public/favicon.svg dist/
if [ -f videos/manifest.json ]; then
  mkdir -p dist/videos
  cp videos/*.mp4 videos/*.jpg videos/manifest.json dist/videos/
fi
echo "Built site/dist"
