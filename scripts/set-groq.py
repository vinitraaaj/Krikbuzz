#!/usr/bin/python3
import getpass, os, pathlib, tempfile, urllib.request, urllib.error, json, sys, re
path = pathlib.Path('/opt/krikbuzz/private/groq/key')
if not sys.stdin.isatty() or not sys.stderr.isatty():
    sys.exit('Use an interactive SSH terminal.')
if path.exists() or path.is_symlink():
    sys.exit('Key already installed. No change.')
if input('Confirm this key belongs to a Groq Free organization by typing FREE: ').strip() != 'FREE':
    sys.exit('Cancelled. No change.')
def parse_key(raw):
    value = raw.strip().strip("​﻿").strip()
    if not value:
        raise ValueError("Nothing was pasted. Use Command-V at the hidden prompt.")
    value = re.sub(r"^(?:export\s+)?(?:GROQ_API_KEY|LLM_API_KEY)\s*=\s*", "", value)
    value = re.sub(r"^(?:Authorization:\s*)?Bearer\s+", "", value, flags=re.I).strip()
    if len(value) >= 2 and value[0] in ("'", '"') and value[-1] == value[0]:
        value = value[1:-1].strip()
    if any(mark in value for mark in ("…", "...", "*", "•", "●")):
        raise ValueError("This looks like a masked key. Copy the full secret when creating a new key.")
    if not value.startswith("gsk_"):
        raise ValueError("Expected a Groq secret starting with gsk_. Copy the secret, not its name or ID.")
    if len(value) < 20:
        raise ValueError("The secret looks incomplete. Copy the entire key.")
    if not value.isascii() or not value.isprintable() or any(c.isspace() for c in value):
        raise ValueError("The key contains extra characters. Use the copy button for the secret.")
    return value

for attempt in range(3):
    try:
        key = parse_key(getpass.getpass("Paste Groq key (hidden), then press Return: "))
        break
    except ValueError as exc:
        print(str(exc), file=sys.stderr)
    except (EOFError, KeyboardInterrupt):
        sys.exit("Cancelled. No change.")
else:
    sys.exit("No key saved.")
class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self,*args): return None
try:
    payload={'model':'openai/gpt-oss-20b','messages':[{'role':'user','content':'Return only JSON {"ok":true}'}],
             'reasoning_effort':'low','include_reasoning':False,'max_completion_tokens':1024,
             'response_format':{'type':'json_object'}}
    req=urllib.request.Request('https://api.groq.com/openai/v1/chat/completions',
        data=json.dumps(payload).encode(),headers={'Authorization':'Bearer '+key,'Content-Type':'application/json','User-Agent':'Krikbuzz/1.0'})
    with urllib.request.build_opener(NoRedirect).open(req,timeout=30) as result:
        answer=json.loads(json.load(result)['choices'][0]['message']['content'])
        if answer.get('ok') is not True:
            sys.exit('Unexpected response. No change.')
except urllib.error.HTTPError as exc:
    sys.exit('Groq returned HTTP '+str(exc.code)+'. No change.')
except Exception:
    sys.exit('Groq check failed. No change.')
with tempfile.NamedTemporaryFile(mode='w',dir=path.parent,delete=False) as f:
    f.write(key)
    f.flush()
    os.fsync(f.fileno())
    os.fchown(f.fileno(),0,1000)
    os.fchmod(f.fileno(),0o440)
os.replace(f.name,path)
print('Groq inference verified. Groq key installed. No restart needed.')
