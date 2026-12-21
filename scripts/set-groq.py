#!/usr/bin/python3
import getpass, os, pathlib, tempfile, urllib.request, urllib.error, json, sys, re
path = pathlib.Path('/opt/krikbuzz/private/groq/key')
if not sys.stdin.isatty() or not sys.stderr.isatty():
    sys.exit('Use an interactive SSH terminal.')
if path.exists() or path.is_symlink():
    sys.exit('Key already installed. No change.')
if input('Confirm this key belongs to a Groq Free organization by typing FREE: ').strip() != 'FREE':
    sys.exit('Cancelled. No change.')
key = getpass.getpass('Paste Groq key (hidden), then press Return: ').strip()
if not re.fullmatch(r'gsk_[a-zA-Z0-9_-]{20,200}',key):
    sys.exit('Unexpected key format. No change.')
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
print('Groq inference verified. Fallback key installed. No restart needed.')
