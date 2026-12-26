// Calls the running server directly, without the screens, as each role.
import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import type pg from "pg";
import { freshDatabase, startServer, Browser } from "./helpers.ts";

let admin: pg.Pool, server: { url: string; stop: () => Promise<void> };
before(async () => {
  const db = await freshDatabase("aislehive_test_server");
  admin = db.admin;
  server = await startServer(db.appUrl, 3917);
});
after(async () => { await server?.stop(); await admin?.end(); });

const browser = () => new Browser(server.url);
async function signedIn(who: string) {
  const b = browser();
  assert.equal((await b.signIn(who)).status, 200);
  return b;
}
const staffId = async (name: string) =>
  (await admin.query("select id from staff where name = $1", [name])).rows[0].id as string;

/** A tablet that Nora has registered for Maple Corner Market. */
async function sharedDevice(name = "Back door tablet") {
  const b = await signedIn("nora");
  assert.equal((await b.post("/api/devices", { name })).status, 200);
  return b;
}
const enterPin = async (b: Browser, name: string, pin: string) =>
  b.post("/api/pin-sign-in", { staffId: await staffId(name), pin });

const mapleItems = /Sandwich bread|Whole milk/;
const harborItems = /Sourdough loaf|Oat milk/;

test("nothing opens without signing in", async () => {
  const b = browser();
  for (const path of ["/api/me", "/api/items", "/api/team"]) assert.equal((await b.get(path)).status, 401, path);
  for (const path of ["/home", "/items", "/team", "/new-pin", "/device"]) {
    const page = await b.get(path);
    assert.equal(page.status, 307, path);
    assert.doesNotMatch(page.raw, mapleItems);
  }
  assert.equal((await b.post("/api/team", { name: "X", role: "admin" })).status, 403);
  assert.equal((await b.post("/api/devices", { name: "X" })).status, 403);
  assert.equal((await b.post("/api/new-pin", { pin: "2468" })).status, 403);
});

test("a wrong password or unknown email gets the same answer", async () => {
  const wrong = await browser().signIn("iris", "nope");
  const unknown = await browser().signIn("nobody", "nope");
  assert.equal(wrong.status, 401);
  assert.deepEqual([wrong.status, wrong.json], [unknown.status, unknown.json]);
});

test("DONE WHEN: one store cannot see another store's records", async () => {
  const [nora, lena] = await Promise.all([signedIn("nora"), signedIn("lena")]);
  for (const path of ["/api/items", "/items"]) {
    const [maple, harbor] = await Promise.all([nora.get(path), lena.get(path)]);
    assert.match(maple.raw, mapleItems);
    assert.doesNotMatch(maple.raw, harborItems);
    assert.match(harbor.raw, harborItems);
    assert.doesNotMatch(harbor.raw, mapleItems);
  }
  assert.deepEqual((await lena.get("/api/team")).json.people.map((p: { name: string }) => p.name), ["Lena Brook", "Max Reed"]);
});

test("an admin cannot change people or devices in another store", async () => {
  const tablet = await sharedDevice("Maple test tablet");
  const lena = await signedIn("lena");
  const sam = await staffId("Sam Ortiz");
  for (const body of [{ action: "reset_pin" }, { action: "invite" }, { action: "change_role", role: "admin" }, { action: "remove_access" }]) {
    assert.equal((await lena.post(`/api/team/${sam}`, body)).status, 404, body.action);
  }
  const { rows: [device] } = await admin.query("select id from devices where name = 'Maple test tablet'");
  assert.equal((await lena.request(`/api/devices/${device.id}`, { method: "DELETE", body: {} })).status, 404);
  assert.equal((await enterPin(tablet, "Sam Ortiz", "4172")).status, 200, "Sam and the tablet are untouched");
  assert.equal((await enterPin(tablet, "Max Reed", "9518")).status, 401, "another store's PIN does not work here");
});

test("each role gets exactly what it should, from the API and the pages", async () => {
  for (const [who, costs, team] of [["nora", true, true], ["theo", true, false], ["iris", true, false], ["sam", false, false]] as const) {
    const b = await signedIn(who);
    const { json } = await b.get("/api/items");
    assert.equal(json.items.length, 6);
    for (const item of json.items) assert.equal("costCents" in item, costs, who);

    const page = await b.get("/items");
    assert.equal(page.status, 200);
    assert.equal(page.raw.includes("$2.45"), costs, `${who}: bread cost on the page`);
    assert.equal(/costCents|>Cost</.test(page.raw), costs, `${who}: any trace of cost in the page`);

    assert.equal((await b.get("/api/team")).status, team ? 200 : 403, who);
    assert.equal((await b.get("/team")).status, team ? 200 : 307, who);
    if (team) continue;
    const jo = await staffId("Jo Park");
    assert.equal((await b.post("/api/team", { name: "X", role: "admin" })).status, 403);
    assert.equal((await b.post(`/api/team/${jo}`, { action: "remove_access" })).status, 403);
    assert.equal((await b.post(`/api/team/${await staffId("Sam Ortiz")}`, { action: "change_role", role: "admin" })).status, 403);
    assert.equal((await b.post("/api/devices", { name: "X" })).status, 403);
  }
});

test("a PIN works only on a registered device", async () => {
  assert.equal((await enterPin(browser(), "Sam Ortiz", "4172")).status, 401);
});

test("on a shared device a PIN never opens costs or admin work, even for the owner", async () => {
  const tablet = await sharedDevice("Costs tablet");
  assert.equal((await tablet.get("/api/me")).status, 401, "registering signs the admin out");
  for (const [name, pin] of [["Nora Fields", "2846"], ["Theo Grant", "7391"], ["Iris Cole", "5064"]]) {
    assert.equal((await enterPin(tablet, name, pin)).status, 200);
    const items = await tablet.get("/api/items");
    assert.equal(items.json.items.length, 6);
    assert.doesNotMatch(items.raw, /cost/i);
    assert.doesNotMatch((await tablet.get("/items")).raw, /costCents|>Cost</);
    assert.equal((await tablet.get("/api/team")).status, 403);
    assert.equal((await tablet.post("/api/team", { name: "X", role: "admin" })).status, 403);
  }
  // Their own login on the same tablet does show costs.
  assert.equal((await tablet.signIn("theo")).status, 200);
  assert.match((await tablet.get("/api/items")).raw, /costCents/);
});

test("a shared device signs out after 5 idle minutes; a personal phone does not", async () => {
  const tablet = await sharedDevice("Idle tablet");
  const phone = await signedIn("iris");
  const age = (minutes: number) =>
    admin.query("update sessions set last_seen_at = now() - make_interval(mins => $1)", [minutes]);

  await enterPin(tablet, "Sam Ortiz", "4172");
  await age(4);
  assert.equal((await tablet.get("/api/me")).status, 200);
  await age(6);
  assert.equal((await tablet.get("/api/me")).status, 401);
  assert.equal((await phone.get("/api/me")).status, 200);

  await tablet.signIn("theo");
  await age(6);
  assert.equal((await tablet.get("/api/items")).status, 401, "a personal login on a shared device also goes idle");
});

test("five wrong PINs lock it, and an admin reset opens it with a new temporary PIN", async () => {
  const tablet = await sharedDevice("Lock tablet");
  const nora = await signedIn("nora");
  const { temporaryPin: first } = (await nora.post("/api/team", { name: "Lee Lock", role: "team_member" })).json;
  const wrong = first === "2468" ? "8642" : "2468";
  for (let i = 1; i <= 5; i++) {
    const { json } = await enterPin(tablet, "Lee Lock", wrong);
    assert.match(json.error, i < 5 ? /did not work/ : /Too many/);
  }
  assert.match((await enterPin(tablet, "Lee Lock", first)).json.error, /Too many/, "the right PIN is refused while locked");

  const { temporaryPin } = (await nora.post(`/api/team/${await staffId("Lee Lock")}`, { action: "reset_pin" })).json;
  assert.equal((await enterPin(tablet, "Lee Lock", temporaryPin)).status, 200);
});

test("ten wrong passwords lock the login", async () => {
  for (let i = 0; i < 10; i++) await browser().signIn("max", "wrong");
  assert.equal((await browser().signIn("max")).status, 401);
  await admin.query("update staff set password_locked_until = now() where email = 'max@example.com'");
  assert.equal((await browser().signIn("max")).status, 200);
});

test("a temporary PIN opens nothing until the person picks their own", async () => {
  const tablet = await sharedDevice("New PIN tablet");
  assert.equal((await enterPin(tablet, "Jo Park", "8035")).status, 200);
  assert.equal((await tablet.get("/api/items")).status, 403);
  assert.equal((await tablet.get("/home")).location, "/new-pin");
  for (const pin of ["1234", "0000", "12", "8035"]) {
    assert.equal((await tablet.post("/api/new-pin", { pin })).status, 400, pin);
  }
  assert.equal((await tablet.post("/api/new-pin", { pin: "6149" })).status, 200);
  assert.equal((await tablet.get("/api/items")).status, 200);
  assert.equal((await tablet.post("/api/new-pin", { pin: "7250" })).status, 403, "only once per reset");
  assert.equal((await enterPin(tablet, "Jo Park", "8035")).status, 401);
  assert.equal((await enterPin(tablet, "Jo Park", "6149")).status, 200);
});

test("an invite link creates a login once, and a new link replaces the password", async () => {
  const nora = await signedIn("nora");
  await nora.post("/api/team", { name: "Ana Invite", role: "team_member" });
  const id = await staffId("Ana Invite");
  const invite = async () => (await nora.post(`/api/team/${id}`, { action: "invite" })).json.invitePath.split("/").pop();
  const accept = (b: Browser, token: string, email: string, password: string) => b.post("/api/invite", { token, email, password });

  const old = await invite();
  const token = await invite();
  const phone = browser();
  assert.equal((await accept(phone, old, "ana@example.com", "a-long-password")).status, 410, "an older link stops working");
  assert.match((await phone.get(`/invite/${token}`)).raw, /Ana Invite/);
  assert.equal((await accept(phone, token, "ana@example.com", "short")).status, 400);
  assert.equal((await accept(phone, token, "lena@example.com", "a-long-password")).status, 409);
  assert.equal((await accept(phone, token, "Ana@Example.com", "a-long-password")).status, 200);
  assert.deepEqual((await phone.get("/api/me")).json.role, "team_member");
  assert.equal((await accept(browser(), token, "ana@example.com", "another-password")).status, 410, "used links stop working");

  const again = browser();
  assert.equal((await accept(again, await invite(), "ana@example.com", "another-password")).status, 200);
  assert.equal((await phone.get("/api/me")).status, 401, "the old password's sessions end");
  assert.equal((await browser().signIn("ana", "a-long-password")).status, 401);

  const late = await invite();
  await admin.query("update invites set expires_at = now() where staff_id = $1", [id]);
  assert.equal((await accept(browser(), late, "ana@example.com", "third-password")).status, 410);
});

test("role changes and removal apply right away, and are logged", async () => {
  const nora = await signedIn("nora");
  await nora.post("/api/team", { name: "Pat Change", role: "manager" });
  const id = await staffId("Pat Change");
  const token = (await nora.post(`/api/team/${id}`, { action: "invite" })).json.invitePath.split("/").pop();
  const pat = browser();
  await pat.post("/api/invite", { token, email: "pat@example.com", password: "a-long-password" });
  assert.match((await pat.get("/api/items")).raw, /costCents/);

  assert.equal((await nora.post(`/api/team/${id}`, { action: "change_role", role: "team_member" })).status, 200);
  assert.doesNotMatch((await pat.get("/api/items")).raw, /costCents/);
  assert.equal((await nora.post(`/api/team/${id}`, { action: "remove_access" })).status, 200);
  assert.equal((await pat.get("/api/items")).status, 401);
  assert.equal((await browser().signIn("pat", "a-long-password")).status, 401);

  const { rows } = await admin.query("select action from access_log where subject_id = $1 order by id", [id]);
  assert.deepEqual(rows.map((r) => r.action), ["added", "invited", "login_created", "role_changed", "access_removed"]);
});

test("admins cannot change their own access, and names stay distinct", async () => {
  const nora = await signedIn("nora");
  const me = await staffId("Nora Fields");
  assert.equal((await nora.post(`/api/team/${me}`, { action: "remove_access" })).status, 409);
  assert.equal((await nora.post(`/api/team/${me}`, { action: "change_role", role: "manager" })).status, 409);
  assert.equal((await nora.post("/api/team", { name: "sam ortiz", role: "manager" })).status, 409);
  assert.equal((await nora.post("/api/team", { name: "Zed", role: "owner" })).status, 400);
});

test("removing a shared device ends its session and its PIN sign-in", async () => {
  const tablet = await sharedDevice("Lost tablet");
  await enterPin(tablet, "Sam Ortiz", "4172");
  const nora = await signedIn("nora");
  const { devices } = (await nora.get("/api/team")).json;
  const { id } = devices.find((d: { name: string }) => d.name === "Lost tablet");
  assert.equal((await nora.request(`/api/devices/${id}`, { method: "DELETE", body: {} })).status, 200);
  assert.equal((await tablet.get("/api/me")).status, 401);
  assert.equal((await enterPin(tablet, "Sam Ortiz", "4172")).status, 401);
  assert.equal((await tablet.get("/")).location, "/sign-in");
});

test("signing out ends the session on the server, not only in the browser", async () => {
  const b = await signedIn("iris");
  const stolen = browser();
  stolen.cookies = new Map(b.cookies);
  assert.equal((await b.post("/api/sign-out")).status, 200);
  assert.equal((await stolen.get("/api/me")).status, 401);
});

test("cookies are protected and other websites cannot send changes", async () => {
  const b = browser();
  const { headers } = await b.signIn("nora");
  assert.match(headers.getSetCookie()[0], /Secure; HttpOnly; SameSite=lax/i);
  const form = await b.request("/api/sign-out", { method: "POST", headers: { "content-type": "text/plain" } });
  assert.equal(form.status, 415);
  assert.equal((await b.get("/api/me")).status, 200);
});
