import { spawn } from "node:child_process";
import { once } from "node:events";
import pg from "pg";
import { addDemoStores, DEMO_PASSWORD, setupDatabase } from "../scripts/setup-database.ts";

/** A fresh database with the made-up stores. Each test file uses its own. */
export async function freshDatabase(name: string) {
  const at = (url: string | undefined) => {
    const u = new URL(url!);
    u.pathname = `/${name}`;
    return u.href;
  };
  const adminUrl = at(process.env.DATABASE_ADMIN_URL);
  const appUrl = at(process.env.DATABASE_URL);
  await setupDatabase(adminUrl, appUrl, { reset: true });
  await addDemoStores(adminUrl);
  const admin = new pg.Pool({ connectionString: adminUrl, max: 2 });
  return { admin, adminUrl, appUrl };
}

export async function startServer(databaseUrl: string, port: number) {
  const child = spawn(process.execPath, ["node_modules/next/dist/bin/next", "start", "-p", String(port)], {
    env: { ...process.env, DATABASE_URL: databaseUrl, NODE_ENV: "production" },
    stdio: ["ignore", "ignore", "inherit"],
  });
  const url = `http://localhost:${port}`;
  for (let i = 0; ; i++) {
    if (child.exitCode !== null || i > 100) throw new Error("The server did not start.");
    if (await fetch(`${url}/sign-in`).then((r) => r.ok, () => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  return { url, stop: async () => { child.kill(); await once(child, "exit"); } };
}

/** A pretend browser: keeps its own cookies. */
export class Browser {
  cookies = new Map<string, string>();
  base: string;
  constructor(base: string) { this.base = base; }

  async request(path: string, options: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) {
    const response = await fetch(this.base + path, {
      method: options.method ?? (options.body ? "POST" : "GET"),
      redirect: "manual",
      headers: {
        cookie: [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; "),
        ...(options.body ? { "content-type": "application/json" } : {}),
        ...options.headers,
      },
      body: options.body ? JSON.stringify(options.body) : undefined,
    });
    for (const line of response.headers.getSetCookie()) {
      const [, name, value] = /^([^=]+)=([^;]*)/.exec(line)!;
      if (value) this.cookies.set(name, value); else this.cookies.delete(name);
    }
    const raw = await response.text();
    let json;
    try { json = JSON.parse(raw); } catch { /* a page, not data */ }
    return { status: response.status, raw, json, location: response.headers.get("location"), headers: response.headers };
  }

  get = (path: string) => this.request(path);
  post = (path: string, body: object = {}) => this.request(path, { body });
  signIn = (who: string, password = DEMO_PASSWORD) =>
    this.post("/api/sign-in", { email: `${who}@example.com`, password });
}
