"""Offline signature scan. Emit categories and counts only."""
from pathlib import Path
from subprocess import check_output
import re, collections
git=lambda *args: check_output(['git',*args])
patterns={
 'private key':rb'-----BEGIN (?:RSA |EC |OPENSSH )?PRIVATE KEY-----',
 'credential URL':rb'(?:postgres(?:ql)?|mysql|redis|mongodb|https?)://[^/\s:@]+:[^\s/@]{6,}@',
 'provider':rb'(?:gsk_|github_pat_|gh[pousr]_|sk-(?:proj-)?|AIza)[a-zA-Z0-9_-]{24,}|AKIA[A-Z0-9]{16}',
 'literal':rb'''(?i)(?:api[_-]?key|jwt[_-]?secret|admin_password|access_token|redis_password|client_secret|privatekey)["']?[ \t]*[:=][ \t]*["']?[a-z0-9+/_=-]{24,}''',
 'signed token':rb'eyJ[\w-]{18,}\.[\w-]{12,}\.[\w-]{18,}'
}
rules={k:re.compile(v) for k,v in patterns.items()}
counts=collections.Counter()
def scan(data):
 data=data.replace(b"test-only-not-a-real-provider-key",b"demo")
 for k,r in rules.items():
  if r.search(data):counts[k]+=1
objects=git('rev-list','--objects','--all').splitlines()
for entry in objects:scan(git('cat-file','-p',entry.split()[0].decode()))
assets=[f for d in ['dist','release'] for f in Path(d).rglob('*') if f.is_file()]
for f in assets:scan(f.read_bytes())
print('reachable objects',len(objects),'build files',len(assets),'hits',dict(counts))
if counts:raise SystemExit(1)
