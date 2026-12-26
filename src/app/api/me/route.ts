import { readRoute } from "@/lib/server";

export const GET = () => readRoute(async (_db, me) => me);
