import { hashToken, newToken, scramble } from "@/lib/secrets";
import { call, setSessionCookie, text, writeRoute } from "@/lib/server";

export const POST = async (request: Request) => {
  const token = newToken();
  const response = await writeRoute(request, async (db, body, device) => {
    const email = text(body.email, "Email", 200);
    const password = typeof body.password === "string" ? body.password.slice(0, 1000) : "";
    // The answer is returned, not thrown, so the failed try is saved.
    return { answer: await call(db, "sign_in_password", email, scramble(password), device, hashToken(token)) };
  });
  if (response.status !== 200) return response;
  if ((await response.json()).answer === "ok") {
    await setSessionCookie(token);
    return Response.json({ ok: true });
  }
  // One message for every case, so nobody can use it to find out which emails exist.
  return Response.json(
    { error: "That email and password did not work. After 10 tries, wait 15 minutes." }, { status: 401 });
};
