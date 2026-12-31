#!/usr/bin/env bash
# Runs the tests in Docker (no Node needed on the host).
#
#   ./scripts/test.sh                      unit, functional (fake camera) and browser tests
#   ./scripts/test.sh unit                 unit tests only (a few seconds)
#   ./scripts/test.sh functional           functional tests, fake camera (a few minutes)
#   ./scripts/test.sh browser              the tablet and login pages in headless Chromium (fake camera)
#   ./scripts/test.sh functional --real    functional tests with the camera plugged in (it fires!)
#
# Options (functional and browser tests):
#   --real         use the camera on USB instead of the fake one: the app container is stopped
#                  during the tests (one program at a time on the camera), then started again
#   -y, --yes      no confirmation before firing the real camera
#   --only TEXT    only the test files whose name contains TEXT (e.g. --only queue)
#                  (browser tests: always with the fake camera, not run with --real)
#   --keep         keep the test photos, server logs and timings (folder printed at the end)
#
# The tests run as you, like the app (PUID:PGID); with --real, also with the group of the camera's
# USB device, USB_GID (46 = plugdev by default, as in docker-compose.yml).
set -euo pipefail
cd "$(dirname "$0")/.."

IMAGE=flash-and-furious:test
APP_CONTAINER=flash-and-furious
suite=all real=false yes=false only='' keep=false
while (($#)); do
  case "$1" in
    unit | functional | browser | all) suite=$1 ;;
    --real) real=true ;;
    -y | --yes) yes=true ;;
    --only) only=${2:?--only needs a text}; shift ;;
    --keep) keep=true ;;
    -h | --help) sed -n '2,19p' "$0" | sed 's/^# \{0,1\}//'; exit 0 ;;
    *) echo "Unknown argument: $1 (see --help)" >&2; exit 2 ;;
  esac
  shift
done
if $real && [[ $suite == unit || $suite == browser ]]; then echo "--real only applies to the functional tests" >&2; exit 2; fi

tz=$(cat /etc/timezone 2>/dev/null || echo UTC)
run_node() { # run_node [--image IMAGE] <docker options...> -- <node arguments...>
  local image=$IMAGE opts=()
  if [[ $1 == --image ]]; then image=$2; shift 2; fi
  while [[ $1 != -- ]]; do opts+=("$1"); shift; done
  shift
  docker run --rm -e TZ="$tz" -e HOME=/tmp -v "$PWD/tests:/app/tests:ro" -v "$PWD/src:/app/src:ro" --entrypoint node "${opts[@]}" "$image" "$@"
}
# test files of a folder pattern, filtered by --only
pick() {
  local f
  for f in "$@"; do
    [[ -e $f && ( -z $only || $(basename "$f") == *"$only"* ) ]] && echo "$f"
  done
  return 0
}

echo "== Building the image =="
docker build -q -t "$IMAGE" . >/dev/null
failed=()
run_functional=false run_browser=false
[[ $suite == functional || $suite == all ]] && run_functional=true
[[ ($suite == browser || $suite == all) && $real == false ]] && run_browser=true
if $real && [[ $suite == all ]]; then echo "(browser tests not run with --real: they use the fake camera)"; fi

if [[ $suite == unit || $suite == all ]]; then
  echo "== Unit tests =="
  run_node -u "$(id -u):$(id -g)" -- --test --test-reporter=spec 'tests/unit/**/*.test.js' 'src/features/*/tests/unit/*.test.js' || failed+=(unit)
fi

if $run_functional || $run_browser; then
  files=() browser_files=()
  # the app's, then those of the feature modules (src/features/<id>/tests/functional/)
  if $run_functional; then mapfile -t files < <(pick tests/functional/*.test.js src/features/*/tests/functional/*.test.js); fi
  if $run_browser; then mapfile -t browser_files < <(pick tests/browser/*.test.js); fi
  if ((${#files[@]} + ${#browser_files[@]} == 0)); then echo "No test file matches '$only'" >&2; exit 2; fi
  work=$(mktemp -d -t flash-and-furious-tests.XXXXXX)
  # as the user, like the app in its container
  opts=(-u "$(id -u):$(id -g)" -v "$work:/work" -e TEST_WORK_DIR=/work -e PUID="$(id -u)" -e PGID="$(id -g)")
  restart_app=false

  cleanup() {
    if $restart_app; then
      echo "== Starting the app again =="
      docker start "$APP_CONTAINER" >/dev/null && echo "$APP_CONTAINER started"
    fi
    if $keep; then echo "Test files kept in $work"; else rm -rf "$work"; fi
  }
  trap cleanup EXIT

  if $real; then
    echo "== Functional tests with the REAL camera =="
    echo "The camera will fire about 12 times. Point it at something lit (autofocus)."
    if ! $yes; then
      read -r -p "Continue? [y/N] " answer
      [[ $answer == [yYoO]* ]] || { echo "Cancelled."; exit 1; }
    fi
    if [[ -n $(docker ps -q -f "name=^${APP_CONTAINER}$") ]]; then
      echo "Stopping $APP_CONTAINER during the tests (it holds the camera)…"
      docker stop "$APP_CONTAINER" >/dev/null
      restart_app=true
    fi
    # the Ubuntu desktop automount (gvfs) locks the camera: release it
    if command -v gio >/dev/null; then
      for uri in $(gio mount -l 2>/dev/null | grep -o 'gphoto2://[^ ]*' | sort -u || true); do
        echo "Releasing the camera from the desktop automount ($uri)"
        gio mount -u "$uri" || true
      done
    fi
    # camera access through the group of its USB device, as for the app (not as root)
    opts+=(--group-add "${USB_GID:-46}" -e CAMERA=real -v /dev/bus/usb:/dev/bus/usb --device-cgroup-rule 'c 189:* rmw')
  else
    opts+=(-e CAMERA=fake)
  fi

  if ((${#files[@]})); then
    $real || echo "== Functional tests with the fake camera =="
    run_node "${opts[@]}" -- --test --test-concurrency=1 --test-reporter=spec "${files[@]}" || failed+=(functional)
    run_node -v "$work:/work:ro" -- tests/functional/report.js /work || true
  fi

  if ((${#browser_files[@]})); then
    echo "== Browser tests (headless Chromium, fake camera) =="
    docker build -q -t "$IMAGE-browser" tests/browser >/dev/null
    run_node --image "$IMAGE-browser" -u "$(id -u):$(id -g)" -v "$work:/work" -e TEST_WORK_DIR=/work -e CAMERA=fake \
      -- --test --test-concurrency=1 --test-reporter=spec "${browser_files[@]}" || failed+=(browser)
  fi
fi

echo
if ((${#failed[@]})); then
  echo "✗ Failed: ${failed[*]}"
  exit 1
fi
echo "✓ All tests passed"
