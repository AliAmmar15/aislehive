# AisleHive

An AI manager for independent grocery stores that connects to the register they already use.

The product plan is in [docs/plan.md](docs/plan.md).

## Run it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer. Everything else is free and installs itself, including the database.

```
npm install
npm run demo
```

Open <http://localhost:3000>. The terminal lists made-up people you can sign in as. Their passwords and PINs are created at random on your computer and saved in `.local/demo-logins.txt`, which never goes into the repo.

**To try PIN sign-in:** sign in as an admin, open More, then Settings, and choose "Make this a shared device". The browser then shows names and a PIN pad. "Use my own login" switches back to email and password.

**To try inviting someone:** sign in as an admin, open More, then Team. Add a person, open their name and make an invite link. Open the link in a private window, because your own window is already signed in.

**To try losing the signal:** run `npm run demo -- --built`, open Deliveries once, then switch the network off in the browser's developer tools (Network, then Offline).

Phones only allow the camera and offline saving on a secure `https` address. To try it on a real phone, follow [docs/test-on-a-phone.md](docs/test-on-a-phone.md).

Press Ctrl+C to stop. To start over with fresh made-up stores, stop the app and delete the `.local` folder.

## The photo key

Devices lock photos before saving them, and only the server's private key opens them. The server reads its keys from the `PHOTO_KEYS` setting, never from the repo or the database. The demo keeps them in `.local/secrets.json`.

To change the key, put a new one first in the list and **keep the old ones after it**. Saved photos and work still waiting on a device need the old keys. Losing a key loses the photos locked with it, so keep a private backup. In the demo, `npm run demo -- --new-photo-key` does this for you.

## Check it

```
npm test
```

This builds the app and tests it against a temporary database that is deleted afterwards. The screen tests use Chrome with a pretend camera pointed at the made-up invoice in `samples/`. They are skipped if Chrome isn't installed.
