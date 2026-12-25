#!/usr/bin/env bash
# Neue Fassung der App (nicht des Spiels) veröffentlichen: scripts/update-veroeffentlichen.sh [patch|minor|major]
# Erhöht die Versionsnummer und pusht nach main. GitHub Actions baut den Installer, installierte Apps holen sich das Update selbst.
set -euo pipefail
cd "$(dirname "$0")/.."
VERSION=$(npm version "${1:-patch}" --no-git-tag-version)
git add -A
git commit -m "App ${VERSION}"
git push origin HEAD:main
echo "Veröffentlicht: $VERSION (Installer erscheint in ein paar Minuten unter Releases)"
