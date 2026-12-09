#!/bin/bash
# Render og-card.html to public/og-image.jpg (1200x630) with headless Chrome.
set -e
cd "$(dirname "$0")"
CHROME="${CHROME:-/Applications/Google Chrome.app/Contents/MacOS/Google Chrome}"
"$CHROME" --headless=new --disable-gpu --hide-scrollbars \
    --force-device-scale-factor=1 --window-size=1200,630 \
    --virtual-time-budget=2000 \
    --screenshot="$PWD/../public/og-image.png" \
    "file://$PWD/og-card.html"

# JPEG keeps the card small (WhatsApp and some chat apps skip big previews)
cd ..
node -e "require('sharp')('public/og-image.png').jpeg({ quality: 86, mozjpeg: true }).toFile('public/og-image.jpg').then(() => require('fs').unlinkSync('public/og-image.png'))"
