import { redirect } from "next/navigation";
import { asSession } from "@/lib/db";
import { tokens } from "@/lib/server";
import { readMe } from "@/lib/store-data";
import { NewPin } from "./new-pin";

export default async function NewPinPage() {
  const me = await asSession((await tokens()).session, readMe);
  if (!me?.needsNewPin) redirect("/");
  return <main className="page"><NewPin /></main>;
}
