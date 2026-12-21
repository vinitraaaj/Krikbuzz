#!/usr/bin/env bash
set -euo pipefail

# Add a separate named Nginx site. Existing default/Huee sites are never edited.
hostname=${1:?Usage: vps-publish.sh HOSTNAME}
[[ "$hostname" =~ ^[a-zA-Z0-9.-]+$ ]] || exit 2
curl --silent --fail http://127.0.0.1:3101/api/health >/dev/null
install -d -m 755 /var/www/krikbuzz-acme

python3 - "$hostname" <<'PY'
from pathlib import Path
import sys
host=sys.argv[1]
Path('/etc/nginx/sites-available/krikbuzz-live').write_text('''server {
    listen 80;
    listen [::]:80;
    server_name HOSTNAME;
    location ^~ /.well-known/acme-challenge/ {
        root /var/www/krikbuzz-acme;
    }
    location / { return 404; }
}
'''.replace('HOSTNAME',host))
PY

if [ ! -e /etc/nginx/sites-enabled/krikbuzz-live ]; then
  ln -s /etc/nginx/sites-available/krikbuzz-live /etc/nginx/sites-enabled/krikbuzz-live
fi
nginx -t
systemctl reload nginx

# Reuse the server's existing ACME account. No private certificate key is copied.
certbot certonly --webroot -w /var/www/krikbuzz-acme \
  --domain "$hostname" --cert-name krikbuzz-live \
  --non-interactive --keep-until-expiring

python3 - "$hostname" <<'PY'
from pathlib import Path
import sys
host=sys.argv[1]
Path('/etc/nginx/sites-available/krikbuzz-live').write_text('''map $http_upgrade $krikbuzz_connection {
    default upgrade;
    '' close;
}
server {
    listen 80;
    listen [::]:80;
    server_name HOSTNAME;
    location ^~ /.well-known/acme-challenge/ {
        root /var/www/krikbuzz-acme;
    }
    location / { return 301 https://$host$request_uri; }
}
server {
    listen 443 ssl;
    listen [::]:443 ssl;
    server_name HOSTNAME;
    ssl_certificate /etc/letsencrypt/live/krikbuzz-live/fullchain.pem;
    ssl_certificate_key /etc/letsencrypt/live/krikbuzz-live/privkey.pem;
    ssl_protocols TLSv1.2 TLSv1.3;
    ssl_session_cache shared:KrikbuzzTLS:1m;
    ssl_session_timeout 1d;
    client_max_body_size 16k;
    location / {
        proxy_pass http://127.0.0.1:3101;
        proxy_http_version 1.1;
        proxy_set_header Host $host;
        proxy_set_header X-Real-IP $remote_addr;
        proxy_set_header X-Forwarded-For $remote_addr;
        proxy_set_header X-Forwarded-Proto $scheme;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection $krikbuzz_connection;
        proxy_read_timeout 75s;
        proxy_send_timeout 75s;
        proxy_buffering off;
    }
}
'''.replace('HOSTNAME',host))
hook=Path('/etc/letsencrypt/renewal-hooks/deploy/krikbuzz-nginx')
hook.parent.mkdir(parents=True,exist_ok=True)
hook.write_text('''#!/bin/sh
if [ "$RENEWED_LINEAGE" = /etc/letsencrypt/live/krikbuzz-live ]; then
    /usr/sbin/nginx -t && /bin/systemctl reload nginx
fi
''')
hook.chmod(0o755)
PY

nginx -t
systemctl reload nginx
curl --silent --show-error --fail --retry 5 --retry-all-errors --retry-delay 1 \
  --resolve "$hostname:443:127.0.0.1" "https://$hostname/api/health"
printf '\nKrikbuzz HTTPS is ready.\n'
