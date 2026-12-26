import { addDemoStores, setupDatabase } from "./setup-database.ts";

const { DATABASE_ADMIN_URL, DATABASE_URL } = process.env;
if (!DATABASE_ADMIN_URL || !DATABASE_URL) throw new Error("Copy .env.example to .env first.");

await setupDatabase(DATABASE_ADMIN_URL, DATABASE_URL, { reset: process.argv[2] === "reset" });
console.log((await addDemoStores(DATABASE_ADMIN_URL))
  ? "Database ready, with two made-up stores."
  : "Database ready. No made-up stores were added.");
