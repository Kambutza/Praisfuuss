#!/usr/bin/env bash
# Speichert docs/data. Hat inzwischen jemand anderes Daten gepusht (z. B. ein erfasster Preis),
# werden unsere Shop-Daten auf den neuesten Stand gesetzt und die eigenen Preise neu eingelesen.
set -u
msg="$1"
git config user.name "preis-bot"
git config user.email "41898282+github-actions[bot]@users.noreply.github.com"
git add docs/data
if git diff --cached --quiet; then echo "Keine Änderungen."; exit 0; fi
git commit -q -m "$msg"
for i in 1 2 3 4 5; do
  if git pull --rebase -q; then
    git push && exit 0
  else
    git rebase --abort 2>/dev/null || true
    echo "Konflikt mit neueren Daten, führe zusammen (Versuch $i)"
    rm -rf /tmp/daten-neu && cp -r docs/data /tmp/daten-neu
    git fetch -q origin main
    git reset -q --hard origin/main
    cp -r /tmp/daten-neu/. docs/data/
    git checkout origin/main -- docs/data/zuordnung.json 2>/dev/null || true
    python -m scraper.run eigene
    git add docs/data
    git diff --cached --quiet && exit 0
    git commit -q -m "$msg"
  fi
  sleep $((i * 3))
done
exit 1
