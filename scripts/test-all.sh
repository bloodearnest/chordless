#!/usr/bin/env bash
# `just test`: two runners at once, each with half the workers one would have by itself (scripts/test-workers.ts), so that it
# takes no more of the machine than `just ci` does. The node and then the browser unit
# tests run in the background while the Help pictures are taken and then the Playwright tests run
# (after the pictures: tests/help.playwright.ts loads them). The background suites' output is kept
# in .stats/<suite>.log and shown when they are done: all of it for a suite that failed.
set -uo pipefail

mkdir -p .stats
# (none of a run before this one)
rm -f .stats/node.status .stats/unit.status

# The servers the Playwright runs use, on ports chosen for this run (playwright.ports.ts reads them
# from the environment), started first so they start while other things run: a run uses a server
# that is already on its port. Each in a session of its own, so it can be stopped with what it
# started (vite, workerd)
export CHORDLESS_SERVERS_STARTED=1
CHORDLESS_E2E_PORT=$(node scripts/free-port.ts)
CHORDLESS_E2E_BUILT_PORT=$(node scripts/free-port.ts)
while [ "$CHORDLESS_E2E_BUILT_PORT" = "$CHORDLESS_E2E_PORT" ]; do
  CHORDLESS_E2E_BUILT_PORT=$(node scripts/free-port.ts)
done
export CHORDLESS_E2E_PORT CHORDLESS_E2E_BUILT_PORT
CHORDLESS_PORT=$CHORDLESS_E2E_PORT CHORDLESS_VITE_CACHE=e2e setsid npm run dev >.stats/dev-server.log 2>&1 &
servers=($!)
setsid bash -c 'npm run build:preview && npm run preview -- --port "$CHORDLESS_E2E_BUILT_PORT" --strictPort' >.stats/built-server.log 2>&1 &
servers+=($!)
stop_servers() {
  for server in "${servers[@]}"; do kill -- -"$server" 2>/dev/null; done
}
trap stop_servers EXIT
# (a run that found nothing on its port would start a server of its own there, and fail)
wait_for() {
  for _ in $(seq 240); do
    curl -sf -o /dev/null "$1" && return 0
    sleep 0.5
  done
  echo "Nothing answered at $1: see .stats/$2"
  return 1
}

workers=$(node scripts/test-workers.ts)
export CHORDLESS_WORKERS=$((workers > 1 ? workers / 2 : 1))
{
  just test-node >.stats/node.log 2>&1
  echo $? >.stats/node.status
  just test-unit >.stats/unit.log 2>&1
  echo $? >.stats/unit.status
} &
background=$!

wait_for "http://localhost:$CHORDLESS_E2E_PORT" dev-server.log &&
  just help-images &&
  wait_for "http://localhost:$CHORDLESS_E2E_BUILT_PORT" built-server.log &&
  just test-browser-headless
e2e=$?
wait $background
# (one that never got to its end failed)
node_status=$(cat .stats/node.status 2>/dev/null || echo 1)
unit_status=$(cat .stats/unit.status 2>/dev/null || echo 1)

report() {
  local name=$1 status=$2 log=$3 summary=$4
  if [ "$status" -ne 0 ]; then
    echo
    echo "==== $name failed: its output (also in $log)"
    cat "$log"
  else
    echo "$name: $(grep -E "$summary" "$log" | tr -s ' ' | paste -sd ' ')"
  fi
}
echo
report "Node tests" $node_status .stats/node.log '^ℹ (tests|pass|fail) '
report "Browser unit tests" $unit_status .stats/unit.log 'Finished running tests'
[ $e2e -eq 0 ] || echo "Playwright tests (or the Help pictures) failed: see above"

[ $node_status -eq 0 ] && [ $unit_status -eq 0 ] && [ $e2e -eq 0 ]
