import { hashToken, newToken, scramble } from "@/lib/secrets";
import { call, setSessionCookie, uuid, writeRoute } from "@/lib/server";

const problems: Record<string, string> = {
  wrong: "That PIN did not work. Try again.",
  locked: "Too many tries. Wait 15 minutes or ask an admin to reset the PIN.",
  no_device: "This device is not registered. Ask an admin to set it up.",
};

export const POST = async (request: Request) => {
  const token = newToken();
  const response = await writeRoute(request, async (db, body, device) => {
    const pin = typeof body.pin === "string" ? body.pin.slice(0, 20) : "";
    // The answer is returned, not thrown, so the failed try is saved.
    return { answer: await call(db, "sign_in_pin", device, uuid(body.staffId), scramble(pin), hashToken(token)) };
  });
  if (response.status !== 200) return response;
  const { answer } = await response.json();
  if (answer !== "ok") return Response.json({ error: problems[answer] }, { status: 401 });
  await setSessionCookie(token);
  return Response.json({ ok: true });
};
