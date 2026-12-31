# Image of the browser tests: the test image of the app (flash-and-furious:test, built by
# scripts/test.sh) with Chromium, driven headless over its DevTools protocol (tests/browser/browser.js).
# Built by scripts/test.sh only: not part of the app's image.
FROM flash-and-furious:test
# hadolint ignore=DL3018
RUN apk add --no-cache chromium
