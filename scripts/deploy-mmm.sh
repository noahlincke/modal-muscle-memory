#!/usr/bin/env bash
set -euo pipefail

usage() {
  cat <<'EOF'
Usage: scripts/deploy-mmm.sh [--no-build] [--help]

Builds the app for https://noah.lincke.org/mmm/ and deploys dist/ to the remote host with rsync.

Optional environment overrides:
  SSH_KEY     (default: ~/.ssh/id_ed25519)
  SSH_TARGET  (default: noah#lincke.org@ssh.lincke.org)
  REMOTE_DIR  (default: /home/noah/public_html/mmm)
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
REMOTE_DIR="${REMOTE_DIR:-/home/noah/public_html/mmm}"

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
  npm run build:deploy:mmm
fi

[[ "$REMOTE_DIR" =~ ^/[a-zA-Z0-9_./-]+/mmm$ && "$REMOTE_DIR" != *..* ]] || {
  echo "Expected an absolute path ending in /mmm" >&2
  exit 1
}
node --input-type=module <<'JS'
import fs from 'node:fs';
import { loadEnv } from 'vite';
const env = loadEnv('production', process.cwd());
const url = new URL(env.VITE_SUPABASE_URL);
const key = (env.VITE_SUPABASE_PUBLISHABLE_KEY ?? env.VITE_SUPABASE_ANON_KEY ?? '').trim();
let role;
try { role = JSON.parse(Buffer.from(key.split('.')[1], 'base64url')).role; } catch { /* opaque key */ }
const html = fs.readFileSync('dist/index.html', 'utf8');
const scripts = [...html.matchAll(/src="(\/mmm\/assets\/[\w.-]+\.js)"/g)]
  .map(m => fs.readFileSync(m[1].replace('/mmm/', 'dist/'), 'utf8')).join('');
if (url.protocol !== 'https:' || (!key.startsWith('sb_publishable_') && role !== 'anon')
    || !scripts.includes(url.origin) || !scripts.includes(key) || scripts.includes('sb_secret_')) {
  throw new Error('Deploy requires a matching HTTPS project and public client key in the bundle.');
}
JS

ssh -i "$SSH_KEY" "$SSH_TARGET" "set -e
mkdir -p '$REMOTE_DIR'
umask 077
mkdir -p ~/mmm-backups
backup=\$(mktemp -d ~/mmm-backups/release.XXXXXXXX)
cp -a '$REMOTE_DIR' \$backup/mmm
echo Previous release saved to \$backup/mmm"

# rsync renames each completed temporary file into place. Keep open tabs working.
rsync -a --exclude=index.html --exclude=.DS_Store -e "ssh -i $SSH_KEY" dist/ "$SSH_TARGET:$REMOTE_DIR/"
rsync -a --checksum -e "ssh -i $SSH_KEY" dist/index.html "$SSH_TARGET:$REMOTE_DIR/"

echo "Deployed to https://noah.lincke.org/mmm/"
