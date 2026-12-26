import { isRole } from "@/lib/roles";
import { newTemporaryPin, scramble } from "@/lib/secrets";
import { call, readRoute, Refused, text, writeRoute } from "@/lib/server";
import { readTeam } from "@/lib/store-data";

export const GET = () => readRoute((db) => readTeam(db), "admin");

export const POST = (request: Request) =>
  writeRoute(request, async (db, body) => {
    const name = text(body.name, "Name", 60);
    if (!isRole(body.role)) throw new Refused(400, "Choose a role.");
    const pin = newTemporaryPin();
    if ((await call(db, "add_staff", name, body.role, scramble(pin))) === "name_taken") {
      throw new Refused(409, `Someone called ${name} is already on the team. Add a last initial.`);
    }
    return { temporaryPin: pin };
  });
