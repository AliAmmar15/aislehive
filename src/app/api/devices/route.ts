import { hashToken, newToken } from "@/lib/secrets";
import { call, clearSessionCookie, setDeviceCookie, text, writeRoute } from "@/lib/server";

/** Turns the browser this is called from into a shared store device. */
export const POST = (request: Request) =>
  writeRoute(request, async (db, body) => {
    const token = newToken();
    await call(db, "register_device", text(body.name, "Device name", 60), hashToken(token));
    await setDeviceCookie(token);
    await clearSessionCookie();
  });
