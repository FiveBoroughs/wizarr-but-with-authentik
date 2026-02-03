#!/usr/bin/env bash
set -euo pipefail

TARGET_DIR="${1:-blueprints}"
mkdir -p "$TARGET_DIR"

curl -fsSL "https://goauthentik.io/blueprints/example/flows-invitation-enrollment.yaml" \
  -o "$TARGET_DIR/flows-invitation-enrollment.yaml"

echo "Saved: $TARGET_DIR/flows-invitation-enrollment.yaml"
