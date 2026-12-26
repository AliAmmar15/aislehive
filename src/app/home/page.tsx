import { Shell } from "@/components/shell";
import { ROLES } from "@/lib/roles";
import { pageData } from "@/lib/server";

export default async function Home() {
  const { me } = await pageData(async () => null);
  const costRole = me.role !== "team_member";
  return (
    <Shell me={me} current="/home">
      <h1>Hello, {me.name.split(" ")[0]}</h1>
      <section className="panel tight">
        <h2>Your access: {ROLES[me.role].label}</h2>
        <p>{ROLES[me.role].can}</p>
      </section>
      {costRole && !me.canSeeCosts && (
        <p className="notice">
          Costs are hidden because you used a PIN. To see them, sign out and use your email and password.
        </p>
      )}
      {me.onSharedDevice && (
        <p className="muted">This is a shared device. It signs you out after 5 minutes without a touch.</p>
      )}
      <p className="muted">Deliveries, counts and the daily briefing will appear here as they are built.</p>
    </Shell>
  );
}
