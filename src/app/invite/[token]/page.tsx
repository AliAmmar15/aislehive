import { asSession } from "@/lib/db";
import { hashToken } from "@/lib/secrets";
import { InviteForm } from "./form";

export default async function InvitePage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const { rows: [invite] } = await asSession("", (db) =>
    db.query("select name, store_name, email from app.invite_info($1)", [hashToken(token)]));
  if (!invite) {
    return (
      <main className="page">
        <h1>This link no longer works</h1>
        <p>Links work once and last 7 days. Ask your store’s admin for a new one.</p>
        <a href="/">Go to sign in</a>
      </main>
    );
  }
  return (
    <main className="page">
      <div className="tight">
        <p className="muted">{invite.store_name}</p>
        <h1>Hi {invite.name}, set up your login</h1>
        <p className="muted">It works on your own phone and stays signed in.</p>
      </div>
      <InviteForm token={token} email={invite.email ?? ""} />
    </main>
  );
}
