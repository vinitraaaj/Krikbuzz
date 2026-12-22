#!/usr/bin/env bash
# Executed by sync-vps.sh under an exclusive lock.
set -euo pipefail
id=$1
echo "$2  release.tgz" | sha256sum -c -
test -f /opt/krikbuzz/shared/app.env
test -f /opt/krikbuzz/shared/data/krikbuzz.sqlite
test "$(docker inspect -f '{{.State.Running}}' krikbuzz-live)" = true
previous="krikbuzz-previous-$id"
backup="/opt/krikbuzz/backups/$id.sqlite"
install -d -m 700 /opt/krikbuzz/backups
python3 - "$backup" <<'PY'
import sqlite3, sys, os
os.umask(0o077)
source=sqlite3.connect('file:/opt/krikbuzz/shared/data/krikbuzz.sqlite?mode=ro',uri=True)
dest=sqlite3.connect(sys.argv[1])
source.backup(dest)
if dest.execute('pragma integrity_check').fetchall()!=[('ok',)]:
    raise SystemExit('Backup integrity check failed')
PY
docker rename krikbuzz-live "$previous"
recover() {
  echo 'Release failed. Restarting previous container.' >&2
  docker rm -f krikbuzz-live >/dev/null 2>&1 || true
  docker rename "$previous" krikbuzz-live
  docker start krikbuzz-live
}
trap recover EXIT
docker stop -t 20 "$previous"
# The WAL backup runs while the previous release serves fans. Record the
# exact delivery boundary separately after the simulator has stopped.
python3 - <<'PYTHON'
import sqlite3
db=sqlite3.connect('file:/opt/krikbuzz/shared/data/krikbuzz.sqlite?mode=ro',uri=True)
print('Last previous delivery',db.execute("SELECT seq FROM matches WHERE id='demo'").fetchone()[0])
PYTHON
bash vps-stage.sh release.tgz "$id"
curl -fsS http://127.0.0.1:3101/api/matches/demo > /dev/null
trap - EXIT
docker rm "$previous"
