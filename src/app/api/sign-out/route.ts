import { call, clearSessionCookie, writeRoute } from "@/lib/server";

export const POST = (request: Request) =>
  writeRoute(request, async (db) => {
    await call(db, "sign_out");
    await clearSessionCookie();
  });
