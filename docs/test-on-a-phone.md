# Test AisleHive on a phone

This uses GitHub Codespaces. The app runs on a computer at GitHub, and only your GitHub account can open it. Use it with made-up stores and invoices only.

## Start it the first time

1. In your phone's browser (Safari on iPhone, Chrome on Android), sign in at [github.com](https://github.com).
2. Open [codespaces.new/AliAmmar15/aislehive/tree/codespaces](https://codespaces.new/AliAmmar15/aislehive/tree/codespaces?quickstart=1).
3. Check that the machine type is **2-core**, then tap **Create codespace**.
4. Wait a few minutes and keep the page open. A page called **START-HERE** opens with the address and the logins. If it doesn't, scroll up in the black terminal panel at the bottom, which shows the same thing.
5. Tap **Open the test site**. If GitHub asks, sign in or tap Continue. Bookmark the site.
6. Sign in with an email and password from START-HERE. When the phone asks about the camera, tap Allow.

To try PIN sign-in, sign in as an admin, open More, then Settings, and choose "Make this a shared device".

To try losing the signal, open Deliveries once with a signal, wait about 10 seconds, then turn on airplane mode.

## Stop it

Closing the tab doesn't stop it right away.

1. Open [github.com/codespaces](https://github.com/codespaces).
2. Tap the three dots next to the codespace, then **Stop codespace**.
3. Reload the page and check that it no longer says Active.

## Use it again

1. Open [github.com/codespaces](https://github.com/codespaces) and tap the same codespace. Don't create a new one, because that starts with new stores, logins and address.
2. Wait a minute or two, then open your bookmark. Your deliveries and logins are still there.

## If something is wrong

- **It says "No signal" but the phone has one:** the codespace has stopped, or GitHub signed you out. Open the codespace again, then tap Try again.
- **It never gets ready:** the terminal panel shows why. Send a screenshot of it, but not of the logins.
- **Sign-in says "This request came from another website":** open `.local/demo.log` in the codespace and send the line that starts with "Refused".

Leave port 3000 on **Private**. GitHub deletes a codespace nobody has used for 30 days, unless you changed that setting, and its made-up data goes with it.
