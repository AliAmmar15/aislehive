import { asSession } from "@/lib/db";
import { tokens } from "@/lib/server";
import { SignInForm } from "./form";

export default async function SignIn() {
  const { session, device } = await tokens();
  const shared = await asSession(session, async (db) =>
    (await db.query("select from app.device_people($1)", [device])).rowCount);
  return (
    <main className="page">
      <div className="tight">
        <h1>Sign in to AisleHive</h1>
        <p className="muted">Use your own email and password.</p>
      </div>
      <SignInForm />
      {shared
        ? <a href="/device">Back to names and PINs</a>
        : <p className="muted small">New here, or forgot your password? Ask your store’s admin for a link.</p>}
    </main>
  );
}
