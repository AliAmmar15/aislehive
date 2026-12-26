export type Answer = { ok: true; data: Record<string, string> } | { ok: false; error: string };

export async function send(path: string, body: object = {}, method = "POST"): Promise<Answer> {
  try {
    const response = await fetch(path, {
      method,
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(body),
    });
    const data = await response.json();
    return response.ok ? { ok: true, data } : { ok: false, error: data.error };
  } catch {
    return { ok: false, error: "No connection. Check the internet and try again." };
  }
}

/** A full page load, so nothing from the previous person stays in the browser's memory. */
export const go = (path: string) => window.location.replace(path);
