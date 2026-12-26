import { isEasyPin, scramble } from "@/lib/secrets";
import { call, Refused, writeRoute } from "@/lib/server";

export const POST = (request: Request) =>
  writeRoute(request, async (db, { pin }) => {
    if (typeof pin !== "string" || !/^\d{4}$/.test(pin)) throw new Refused(400, "A PIN is 4 digits.");
    if (isEasyPin(pin)) throw new Refused(400, "That PIN is too easy to guess. Pick another.");
    if ((await call(db, "choose_pin", scramble(pin))) === "same") {
      throw new Refused(400, "That is the temporary PIN. Pick a different one.");
    }
  });
