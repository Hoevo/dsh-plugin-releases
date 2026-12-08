#!/bin/sh
set -eu
index_url="${1:?catalog index URL is required}"
case "$index_url" in
  http://127.0.0.1:*|http://localhost:*|https://raw.githubusercontent.com/Hoevo/dsh-plugin-releases/*) ;;
  *) echo "Refusing unexpected catalog URL" >&2; exit 2 ;;
esac
scratch="$(mktemp -d)"
trap 'rm -rf "$scratch"' EXIT
npm install --prefix "$scratch" --no-audit --no-fund --ignore-scripts @deepseek-ai/dsh@0.2.3-alpha.4 pnpm@10.22.0
mkdir "$scratch/home"
export HOME="$scratch/home" DSH_HOME="$scratch/profile" PATH="$scratch/node_modules/.bin:$PATH"
export GIT_CONFIG_NOSYSTEM=1 GIT_TERMINAL_PROMPT=0 GIT_SSH_COMMAND=false
cat > "$scratch/verify.patch.yml" <<PATCH
- insert:
    - id: plugin-market
      name: '@deepseek-ai/dsh-plugin-market'
      config:
        indexes: ['$index_url']
    - id: verify-public-catalog
      name: '$PWD/scripts/verify-catalog.mjs'
PATCH
if timeout 110s dsh web --patch "$scratch/verify.patch.yml" --host 127.0.0.1 --port 0 --no-open > "$scratch/dsh.log" 2>&1; then
  grep -F 'from the company index' "$scratch/dsh.log"
else
  grep -v '^dsh web: http' "$scratch/dsh.log"
  exit 1
fi
