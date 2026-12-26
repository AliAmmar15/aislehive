import { readRoute } from "@/lib/server";
import { readItems } from "@/lib/store-data";

export const GET = () => readRoute(async (db, me) => ({ items: await readItems(db, me) }));
