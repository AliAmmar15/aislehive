import { hashToken, newToken, scramble } from "@/lib/secrets";
import { call, Refused, setSessionCookie, text, writeRoute } from "@/lib/server";

export const POST = (request: Request) =>
  writeRoute(request, async (db, body, device) => {
    const email = text(body.email, "Email", 200);
    if (!/^\S+@\S+\.\S+$/.test(email)) throw new Refused(400, "Check the email address.");
    const { password } = body;
    if (typeof password !== "string" || password.length < 10 || password.length > 1000) {
      throw new Refused(400, "Use a password of at least 10 characters.");
    }
    const token = newToken();
    const invite = hashToken(typeof body.token === "string" ? body.token : "");
    const answer = await call(db, "accept_invite", invite, email, scramble(password), device, hashToken(token));
    if (answer === "bad_invite") throw new Refused(410, "This link has expired. Ask an admin for a new one.");
    if (answer === "email_taken") throw new Refused(409, "That email cannot be used. Try another.");
    await setSessionCookie(token);
  });
