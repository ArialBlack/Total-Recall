#!/bin/bash
# The Android app's instrumented tests on a connected phone, against the local Docker stack (:3000).
#
#   bash android/scripts/device-test.sh [gradle args, e.g. -Pandroid.testInstrumentationRunnerArguments.class=…]
#
# Makes a throwaway @e2e.local user with two tokens, runs the tests (the phone reaches the stack through
# `adb reverse`), then deletes the user's memories through the API (their files too) and the user.
set -euo pipefail
REPO="$(cd "$(dirname "$0")/../.." && pwd)"
. "$HOME/android/env.sh"
PORT="${PORT:-3000}"
SERVER="http://localhost:$PORT"
export DATABASE_URL="${DATABASE_URL:-postgresql://postgres:postgres@localhost:7433/total_recall}"

curl -fsS "$SERVER/api/health" > /dev/null || { echo "No Total Recall at $SERVER — start docker-compose.local.yml"; exit 1; }
[ "$(adb devices | grep -cw device)" -ge 1 ] || { echo "No phone: adb devices lists none"; exit 1; }
adb reverse "tcp:$PORT" "tcp:$PORT" > /dev/null

cd "$REPO"
USER_JSON="$(npx tsx scripts/android-test-user.ts create)"
field() { node -e "const u=JSON.parse(process.argv[1]); console.log($1)" "$USER_JSON"; }
USER_ID="$(field u.id)"
EMAIL="$(field u.email)"
TOKEN="$(field 'u.tokens[0]')"
SIGN_OUT_TOKEN="$(field 'u.tokens[1]')"
echo "test user: $EMAIL"

cleanup() {
  # The first token may be revoked by now only if a test failed oddly; try both
  # Page by page until none are left (a few rounds at most)
  for t in "$TOKEN" "$SIGN_OUT_TOKEN"; do
    deleted=0
    for _ in $(seq 1 20); do
      ids="$(curl -fsS -H "Authorization: Bearer $t" "$SERVER/api/v1/memories?limit=100" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>{try{console.log(JSON.parse(s).items.map(m=>m.id).join(" "))}catch{}})')" || ids=""
      [ -n "$ids" ] || break
      for id in $ids; do curl -fsS -X DELETE -H "Authorization: Bearer $t" "$SERVER/api/v1/memories/$id" > /dev/null || true; done
      deleted=1
    done
    [ "$deleted" = 1 ] && break
  done
  (cd "$REPO" && npx tsx scripts/android-test-user.ts delete "$USER_ID") || true
  adb reverse --remove "tcp:$PORT" > /dev/null 2>&1 || true
}
trap cleanup EXIT

cd "$REPO/android"
./gradlew --console=plain connectedDebugAndroidTest \
  -Pandroid.testInstrumentationRunnerArguments.server="$SERVER" \
  -Pandroid.testInstrumentationRunnerArguments.token="$TOKEN" \
  -Pandroid.testInstrumentationRunnerArguments.signOutToken="$SIGN_OUT_TOKEN" \
  -Pandroid.testInstrumentationRunnerArguments.email="$EMAIL" \
  "$@"
