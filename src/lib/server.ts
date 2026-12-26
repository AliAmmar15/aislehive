import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import type { PoolClient } from "pg";
import { asSession } from "./db";
import { hashToken } from "./secrets";
import { readMe, type Me } from "./store-data";

const SESSION = "aislehive_session";
const DEVICE = "aislehive_device";

const cookieRules = {
  httpOnly: true, // page scripts cannot read it
  sameSite: "lax",
  secure: process.env.NODE_ENV === "production",
  path: "/",
} as const;

export async function tokens() {
  const jar = await cookies();
  return {
    session: hashToken(jar.get(SESSION)?.value),
    device: hashToken(jar.get(DEVICE)?.value),
  };
}

export async function setSessionCookie(token: string) {
  // The server decides when a session really ends; this only stops the browser forgetting early.
  (await cookies()).set(SESSION, token, { ...cookieRules, maxAge: 400 * 24 * 3600 });
}
export async function setDeviceCookie(token: string) {
  (await cookies()).set(DEVICE, token, { ...cookieRules, maxAge: 400 * 24 * 3600 });
}
export async function clearSessionCookie() {
  (await cookies()).delete(SESSION);
}

/** For pages: loads data for the signed-in person, or sends them to the right place. */
export async function pageData<T>(load: (db: PoolClient, me: Me) => Promise<T>, need?: "admin") {
  const { session } = await tokens();
  const result = await asSession(session, async (db) => {
    const me = await readMe(db);
    if (!me || me.needsNewPin || (need === "admin" && !me.isAdmin)) return { me };
    return { me, data: await load(db, me) };
  });
  if (!result.me) redirect("/");
  if (result.me.needsNewPin) redirect("/new-pin");
  if (!("data" in result)) redirect("/home");
  return { me: result.me, data: result.data as T };
}

export class Refused extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

const reply = (status: number, body: unknown) =>
  Response.json(body, { status, headers: { "Cache-Control": "no-store" } });

async function respond(work: () => Promise<unknown>) {
  try {
    return reply(200, (await work()) ?? { ok: true });
  } catch (error) {
    if (error instanceof Refused) return reply(error.status, { error: error.message });
    // The database refused: the person's role does not allow this.
    if ((error as { code?: string }).code === "42501") {
      return reply(403, { error: "Your sign-in does not allow this." });
    }
    console.error(error);
    return reply(500, { error: "Something went wrong. Try again." });
  }
}

/** For API routes that read store data. */
export const readRoute = (load: (db: PoolClient, me: Me) => Promise<unknown>, need?: "admin") =>
  respond(async () => {
    const { session } = await tokens();
    return asSession(session, async (db) => {
      const me = await readMe(db);
      if (!me) throw new Refused(401, "Sign in first.");
      if (me.needsNewPin) throw new Refused(403, "Choose a new PIN first.");
      if (need === "admin" && !me.isAdmin) throw new Refused(403, "Your sign-in does not allow this.");
      return load(db, me);
    });
  });

type Body = Record<string, unknown>;

/** For API routes that change something. */
export const writeRoute = (
  request: Request,
  work: (db: PoolClient, body: Body, device: string) => Promise<unknown>,
) =>
  respond(async () => {
    // Other websites cannot send JSON here without the browser asking us first, and we say no.
    if (!request.headers.get("content-type")?.startsWith("application/json")) {
      throw new Refused(415, "Send JSON.");
    }
    const body = await request.json().catch(() => null);
    if (!body || typeof body !== "object") throw new Refused(400, "Send JSON.");
    const { session, device } = await tokens();
    return asSession(session, async (db) => {
      await db.query("select app.touch_session()");
      return work(db, body as Body, device);
    });
  });

/** Calls one of the checked database functions and returns its answer, such as "ok". */
export async function call(db: PoolClient, name: string, ...args: unknown[]): Promise<string> {
  const { rows } = await db.query(
    `select app.${name}(${args.map((_, i) => `$${i + 1}`).join(", ")}) as answer`, args);
  return rows[0].answer;
}

/** Checks a text field sent by the browser. */
export function text(value: unknown, label: string, max: number) {
  const clean = typeof value === "string" ? value.trim() : "";
  if (!clean || clean.length > max || clean.includes("\0")) {
    throw new Refused(400, `${label} must be 1 to ${max} characters.`);
  }
  return clean;
}

export function uuid(value: unknown) {
  if (typeof value !== "string" || !/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i.test(value)) {
    throw new Refused(404, "Not found.");
  }
  return value;
}
