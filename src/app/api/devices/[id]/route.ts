import { call, Refused, uuid, writeRoute } from "@/lib/server";

export const DELETE = (request: Request, { params }: { params: Promise<{ id: string }> }) =>
  writeRoute(request, async (db) => {
    if ((await call(db, "remove_device", uuid((await params).id))) !== "ok") throw new Refused(404, "Not found.");
  });
