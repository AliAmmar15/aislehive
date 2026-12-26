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

Press Ctrl+C to stop. To start over with fresh made-up stores, stop the app and delete the `.local` folder.

## Check it

```
npm test
```

This builds the app and tests it against a temporary database that is deleted afterwards.
