#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")/.."
: "${VPS_KEY:?Set VPS_KEY to the local SSH private key path}"
host=${VPS_HOST:-ubuntu@129.154.242.239}
ssh_args=(-i "$VPS_KEY" -o ClearAllForwardings=yes -o ForwardAgent=no -o ForwardX11=no -o IdentitiesOnly=yes -o StrictHostKeyChecking=yes -o BatchMode=yes)
revision=$(git rev-parse HEAD)
test "$(git branch --show-current)" = main
if [[ -n $(git status --porcelain) || $(git ls-remote origin refs/heads/main | cut -f1) != "$revision" ]]; then
  echo 'Use a clean checkout matching GitHub main.' >&2
  exit 1
fi
npm test
npm run build:release
tmp=$(mktemp -d)
trap 'rm -f "$tmp/release.tgz"; rmdir "$tmp"' EXIT
COPYFILE_DISABLE=1 tar -czf "$tmp/release.tgz" -C release server.mjs dist RELEASE.txt
digest=$(shasum -a 256 "$tmp/release.tgz" | cut -d' ' -f1)
id="$(date -u +%Y%m%dT%H%M%SZ)-${revision:0:12}"
remote=$(ssh "${ssh_args[@]}" "$host" 'umask 077; mktemp -d /tmp/krikbuzz.XXXXXXXX')
[[ $remote =~ ^/tmp/krikbuzz\.[a-zA-Z0-9]+$ ]] || exit 1
scp "${ssh_args[@]}" "$tmp/release.tgz" scripts/vps-stage.sh "$host:$remote/"
ssh "${ssh_args[@]}" "$host" "cd $remote && sudo -n flock -n /run/krikbuzz-sync.lock bash -s -- $id $digest" < scripts/vps-update.sh
ssh "${ssh_args[@]}" "$host" "cd $remote && rm release.tgz vps-stage.sh && rmdir $remote"
echo "Deployed $id"
