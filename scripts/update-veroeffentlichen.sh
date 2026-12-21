#!/usr/bin/env bash
# Neue Spielversion als App-Update veröffentlichen:
#   scripts/update-veroeffentlichen.sh [patch|minor|major] [Quelle]
# Holt die aktuelle Browser-Version des Spiels, erhöht die Versionsnummer, erstellt Tag und pusht.
# GitHub Actions baut daraus den Windows-Installer; installierte Apps holen sich das Update selbst.
set -euo pipefail
cd "$(dirname "$0")/.."
STUFE="${1:-patch}"
QUELLE="${2:-/mnt/project-files/drachenwelt/site}"
if [ -d "$QUELLE" ]; then
  rm -rf spiel-quelle && mkdir spiel-quelle && cp -r "$QUELLE"/. spiel-quelle/
  find spiel-quelle -name '*.glb' -delete
fi
npm run spiel >/dev/null   # prüft, dass sich das Spiel noch bauen lässt
VERSION=$(npm version "$STUFE" --no-git-tag-version)
git add -A
git commit -m "Spiel-Update ${VERSION}"
git tag "$VERSION"
git push origin HEAD "$VERSION"
echo "Veröffentlicht: $VERSION (Installer erscheint in ein paar Minuten unter Releases)"
