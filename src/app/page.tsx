import { redirect } from "next/navigation";
import { asSession } from "@/lib/db";
import { tokens } from "@/lib/server";
import { readMe } from "@/lib/store-data";

export default async function Start() {
  const { session, device } = await tokens();
  const { me, people } = await asSession(session, async (db) => ({
    me: await readMe(db),
    people: (await db.query("select from app.device_people($1)", [device])).rowCount,
  }));
  redirect(me ? "/home" : people ? "/device" : "/sign-in");
}
