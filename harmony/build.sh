#!/bin/bash
set -euo pipefail
cd "$(dirname "$0")"

case "${1:-}" in
  '') (cd .. && npm run build) ;;
  --no-web) ;;
  *) echo "Usage: bash harmony/build.sh [--no-web]" >&2; exit 2 ;;
esac
for file in index.html app.js app.css notices.txt; do
  test -s "entry/src/main/resources/rawfile/web/$file" || {
    echo "Missing $file. Run npm run build in the repository root." >&2
    exit 1
  }
done

# Prefer a supplied SDK, then the local checkout, then tools already on PATH.
sdk="${COMMANDLINE_TOOL_DIR:-$PWD/.toolchain/command-line-tools}"
if [[ -x "$sdk/bin/hvigorw" && -x "$sdk/bin/ohpm" ]]; then
  export DEVECO_SDK_HOME="$sdk/sdk"
  export DEVECO_NODE_HOME="$sdk/tool/node"
  export PATH="$sdk/bin:$DEVECO_NODE_HOME/bin:$PATH"
  if [[ "$sdk" == "$PWD/.toolchain/command-line-tools" ]]; then
    export HOME="$PWD/.toolchain/home"
    export JAVA_TOOL_OPTIONS="${JAVA_TOOL_OPTIONS:-} -Duser.home=\"$HOME\""
    mkdir -p "$HOME"
  fi
fi
if ! command -v hvigorw >/dev/null || ! command -v ohpm >/dev/null; then
  echo 'Set COMMANDLINE_TOOL_DIR to the extracted HarmonyOS command-line-tools directory.' >&2
  exit 1
fi
ohpm install
hvigorw --mode module -p product=default -p module=entry@default -p buildMode=release assembleHap --no-daemon
node tests/check-hap.mjs
