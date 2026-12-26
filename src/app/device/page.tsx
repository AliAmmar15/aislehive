import { redirect } from "next/navigation";
import { asSession } from "@/lib/db";
import { tokens } from "@/lib/server";
import { NamesAndPin } from "./names-and-pin";

export default async function DevicePage() {
  const { session, device } = await tokens();
  const { rows } = await asSession(session, (db) =>
    db.query(`select store_name, staff_id as id, name from app.device_people($1)`, [device]));
  if (!rows.length) redirect("/sign-in");
  return (
    <main className="page">
      <NamesAndPin storeName={rows[0].store_name} people={rows.map(({ id, name }) => ({ id, name }))} />
    </main>
  );
}
