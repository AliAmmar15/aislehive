# AisleHive

An AI manager for independent grocery stores that connects to the register they already use.

The product plan is in [docs/plan.md](docs/plan.md).

## What works so far

The Foundation step: sign-in, four roles, staff PINs on shared devices, and separate data for each store. All stores and people are made up.

## Try it on your computer

You need [Node.js](https://nodejs.org) 22.18 or newer and [Docker](https://www.docker.com/products/docker-desktop/), or your own Postgres 16.

```
cp .env.example .env
docker compose up -d
npm install
npm run db:setup
npm run dev
```

Then open http://localhost:3000. The password for every login below is `made-up-password`.

| Store | Person | Role | Email | PIN |
| --- | --- | --- | --- | --- |
| Maple Corner Market | Nora Fields | Admin | nora@example.com | 2846 |
| Maple Corner Market | Theo Grant | Manager | theo@example.com | 7391 |
| Maple Corner Market | Iris Cole | Accounting | iris@example.com | 5064 |
| Maple Corner Market | Sam Ortiz | Team member | sam@example.com | 4172 |
| Maple Corner Market | Jo Park | Team member | none | 8035 (temporary) |
| Harbor Street Grocery | Lena Brook | Admin | lena@example.com | 6203 |
| Harbor Street Grocery | Max Reed | Team member | max@example.com | 9518 |

PINs work only on a shared device. To make one, sign in as Nora, open Team and choose "Use this device for everyone".

Run the tests with `npm test`.
