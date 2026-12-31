#!/usr/bin/env bash
# Starts the test site in the background. Running it again while the site is up does nothing.
cd "$(dirname "$0")/.." || exit 1
mkdir -p .local
# The lock lasts as long as the site does. -o keeps the site itself from holding on to it.
setsid nohup flock -n -o .local/demo.lock \
  bash -c 'npm run demo -- --built > .local/demo.log 2>&1' > /dev/null 2>&1 < /dev/null &
sleep 1
