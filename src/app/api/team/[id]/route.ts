import { isRole } from "@/lib/roles";
import { hashToken, newTemporaryPin, newToken, scramble } from "@/lib/secrets";
import { call, Refused, uuid, writeRoute } from "@/lib/server";

export const POST = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  writeRoute(request, async (db, body) => {
    const id = uuid((await params).id);
    const check = (answer: string) => {
      if (answer === "self") throw new Refused(409, "You cannot change your own access. Ask another admin.");
      if (answer !== "ok") throw new Refused(404, "Not found.");
    };
    switch (body.action) {
      case "reset_pin": {
        const pin = newTemporaryPin();
        check(await call(db, "reset_pin", id, scramble(pin)));
        return { temporaryPin: pin };
      }
      case "invite": {
        const token = newToken();
        check(await call(db, "create_invite", id, hashToken(token)));
        return { invitePath: `/invite/${token}` };
      }
      case "change_role":
        if (!isRole(body.role)) throw new Refused(400, "Choose a role.");
        return check(await call(db, "change_role", id, body.role));
      case "remove_access":
        return check(await call(db, "remove_access", id));
      default:
        throw new Refused(400, "Unknown action.");
    }
  });
