#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/deploy-pianogami.sh [--no-build] [--help]

Builds the app for https://noah.lincke.org/pianogami/ and deploys dist/ to the remote host with rsync.

Optional environment overrides:
  SSH_KEY     (default: ~/.ssh/id_ed25519)
  SSH_TARGET  (default: noah#lincke.org@ssh.lincke.org)
  REMOTE_DIR  (default: /home/noah/public_html/pianogami)
  VITE_SUPABASE_URL
  VITE_SUPABASE_PUBLISHABLE_KEY
  VITE_SUPABASE_ANON_KEY
EOF
}

SKIP_BUILD=0
case "${1:-}" in
  --no-build)
    SKIP_BUILD=1
    ;;
  --help|-h)
    usage
    exit 0
    ;;
  "")
    ;;
  *)
    echo "Unknown option: $1" >&2
    usage
    exit 1
    ;;
esac

SSH_KEY="${SSH_KEY:-$HOME/.ssh/id_ed25519}"
SSH_TARGET="${SSH_TARGET:-noah#lincke.org@ssh.lincke.org}"
REMOTE_DIR="${REMOTE_DIR:-/home/noah/public_html/pianogami}"

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
APP_DIR="$(cd "$SCRIPT_DIR/.." && pwd)"
cd "$APP_DIR"

if [[ ! -f package.json ]]; then
  echo "Could not find package.json in the repo root." >&2
  exit 1
fi

command -v npm >/dev/null 2>&1 || { echo "npm is required." >&2; exit 1; }
command -v ssh >/dev/null 2>&1 || { echo "ssh is required." >&2; exit 1; }
command -v rsync >/dev/null 2>&1 || { echo "rsync is required." >&2; exit 1; }

if [[ "$SKIP_BUILD" -eq 0 ]]; then
  npm run build:deploy:pianogami
fi

[[ "$REMOTE_DIR" =~ ^/[a-zA-Z0-9_./-]+/pianogami$ && "$REMOTE_DIR" != *..* ]] || {
  echo "Expected an absolute path ending in /pianogami" >&2
  exit 1
}
node scripts/check-web-build.mjs /pianogami/

ssh -i "$SSH_KEY" "$SSH_TARGET" "set -e
mkdir -p '$REMOTE_DIR'
umask 077
mkdir -p ~/pianogami-backups
backup=\$(mktemp -d ~/pianogami-backups/release.XXXXXXXX)
cp -a '$REMOTE_DIR' \$backup/pianogami
echo Previous release saved to \$backup/pianogami"

# openrsync may ignore --chmod during recursive transfers. Only the public build is readable.
chmod -R u=rwX,go=rX dist
# rsync renames each completed temporary file into place. Keep open tabs working.
rsync -a --exclude=index.html --exclude=.DS_Store -e "ssh -i $SSH_KEY" dist/ "$SSH_TARGET:$REMOTE_DIR/"
rsync -a --checksum -e "ssh -i $SSH_KEY" dist/index.html "$SSH_TARGET:$REMOTE_DIR/"

echo "Deployed to https://noah.lincke.org/pianogami/"
