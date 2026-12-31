#!/usr/bin/env bash
# Waits for the test site, then shows its address and logins.
cd "$(dirname "$0")/.." || exit 1
bash .devcontainer/start.sh
echo "Getting the test site ready. This takes a minute or two..."
for _ in $(seq 150); do
  if curl -fs --max-time 5 http://127.0.0.1:3000/api/alive > /dev/null; then
    cat .local/START-HERE.md
    # Opens the same page as a tab, where the address can be tapped.
    code .local/START-HERE.md 2> /dev/null
    exit 0
  fi
  sleep 2
done
echo "The test site didn't start. The last lines of its log:"
tail -n 20 .local/demo.log
