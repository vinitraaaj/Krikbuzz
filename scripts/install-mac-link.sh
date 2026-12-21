#!/bin/bash
# One-time installation for the operator's Mac. No login item or network listener.
set -euo pipefail
launcher="$(cd "$(dirname "$0")/../.." && pwd)/Start-Krikbuzz-AI.command"
test -x "$launcher"
app="$HOME/Applications/Krikbuzz Connect.app"
if [[ -e "$app" ]]; then echo 'Krikbuzz Connect is already installed.'; exit 1; fi
mkdir -p "$HOME/Applications"
osacompile -o "$app" <<'APPLESCRIPT'
on open location incoming
  if incoming is not "krikbuzz-mac://connect/" then return
  activate
  display dialog "Connect this Mac to the public Krikbuzz demo? Qwen will process match facts, fan questions and chat. Press Control-C in Terminal to disconnect." buttons {"Cancel", "Connect"} default button "Cancel" cancel button "Cancel" with title "Krikbuzz Connect"
  set configPath to (POSIX path of (path to me)) & "Contents/Resources/launcher.txt"
  set launcher to read (POSIX file configPath) as «class utf8»
  do shell script "/usr/bin/open -a Terminal " & quoted form of launcher
end open location
APPLESCRIPT
printf '%s' "$launcher" > "$app/Contents/Resources/launcher.txt"
info="$app/Contents/Info.plist"
plutil -replace CFBundleIdentifier -string io.krikbuzz.macconnect "$info"
plutil -replace CFBundleURLTypes -json '[{"CFBundleURLName":"Krikbuzz Connect","CFBundleURLSchemes":["krikbuzz-mac"]}]' "$info"
codesign --force --sign - "$app"
codesign --verify "$app"
/System/Library/Frameworks/CoreServices.framework/Frameworks/LaunchServices.framework/Support/lsregister -f "$app"
