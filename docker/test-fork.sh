#!/usr/bin/env bash
# Starts the fork's image as FORK.md says and looks at it from outside and inside.
# Usage: docker/test-fork.sh IMAGE
set -euo pipefail
image=${1:?image}
name=paseo-fork-test
trap 'docker rm -f -v $name >/dev/null 2>&1' EXIT
fail() { echo "FAIL: $*" >&2; docker logs --tail 30 $name >&2 || true; exit 1; }

docker run -d --name $name -p 127.0.0.1:6767:6767 -e PASEO_PASSWORD=made-up-password "$image" >/dev/null
for _ in $(seq 60); do curl -fsS http://127.0.0.1:6767/api/health >/dev/null 2>&1 && break; sleep 1; done
curl -fsS http://127.0.0.1:6767/api/health >/dev/null || fail "it doesn't answer"
curl -fsS http://127.0.0.1:6767/ | grep -qi '<html' || fail "no web app"
echo "ok: it answers and serves the web app"
paseo() { docker exec -u paseo -e PASEO_PASSWORD="${password-made-up-password}" $name paseo "$@"; }
if password=wrong paseo project ls >/dev/null 2>&1; then fail "a wrong password is let in"; fi
paseo project ls >/dev/null || fail "the right password isn't let in"
echo "ok: it wants the password"
for _ in $(seq 20); do listed=$(paseo provider ls 2>/dev/null || true); [ "$(grep -cE '^(claude|codex) .* available ' <<<"$listed")" = 2 ] && break; sleep 3; done
[ "$(grep -cE '^(claude|codex) .* available ' <<<"$listed")" = 2 ] || fail "not both agents: $listed"
users=$(docker exec -u paseo $name ps -eo user=,args= | grep -v ' ps -eo ')
grep -q '^paseo ' <<<"$users" || fail "no process of paseo: $users"
if grep '^root ' <<<"$users" | grep -qv tini; then fail "something runs as root: $users"; fi
echo "ok: Claude Code and Codex are there, and nothing runs as root"

# On a CPU without AVX2. The emulation must refuse what such a CPU lacks, or it shows nothing.
docker run --rm -i --entrypoint bash "$image" -s <<'S'
set -euo pipefail
cd /tmp && export HOME=/tmp
apt-get update -qq >/dev/null && apt-get install -y -qq qemu-user-static gcc libc6-dev >/dev/null 2>&1
emulated() { timeout 120 qemu-x86_64-static -cpu Westmere "$@"; }
echo 'int main() { __asm__("vpaddd %ymm0, %ymm1, %ymm2"); }' >avx2.c && gcc avx2.c -o avx2
if emulated ./avx2 >/dev/null 2>&1; then echo "FAIL: the emulated CPU runs AVX2"; exit 1; fi
modules=$(npm root -g)
for program in "$(command -v node)" "$(readlink -f "$(command -v claude)")" "$(find "$modules/@openai" -type f -path '*/bin/codex' | head -1)"; do
  emulated "$program" --version >out 2>&1 || { echo "FAIL: $program: $(tail -c 300 out)"; exit 1; }
  echo "ok without AVX2: $program"
done
S
echo PASS
