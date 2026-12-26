"use client";
import { useRouter } from "next/navigation";
import { useState, type FormEvent } from "react";
import { go, send, type Answer } from "@/components/send";
import { ROLES } from "@/lib/roles";
import type { Device, Person } from "@/lib/store-data";

function useAction() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function run(request: Promise<Answer>) {
    setBusy(true);
    setError("");
    const answer = await request;
    setBusy(false);
    if (answer.ok) router.refresh(); else setError(answer.error);
    return answer.ok ? answer.data : null;
  }
  return { busy, error: error && <p className="error" role="alert">{error}</p>, run };
}

const RoleOptions = () => Object.entries(ROLES).map(([id, { label }]) => <option key={id} value={id}>{label}</option>);

function PinNotice({ name, pin }: { name: string; pin: string }) {
  return (
    <div className="notice" role="status">
      <p>Temporary PIN for {name}. It is shown only now.</p>
      <p className="code num">{pin}</p>
      <p className="small">They choose their own PIN the first time they use it.</p>
    </div>
  );
}

export function PersonRow({ person, isMe }: { person: Person; isMe: boolean }) {
  const { busy, error, run } = useAction();
  const [pin, setPin] = useState("");
  const [link, setLink] = useState("");
  const [confirming, setConfirming] = useState(false);
  const act = (body: object) => run(send(`/api/team/${person.id}`, body));

  const signIn = [
    person.email ? "Own login" : null,
    person.pinLocked ? "PIN locked" : person.pinIsTemporary ? "Temporary PIN" : "PIN set",
  ].filter(Boolean).join(", ");

  return (
    <li>
      <details>
        <summary>
          <div>
            <strong>{person.name}{isMe && " (you)"}</strong>
            <p className="muted small">{ROLES[person.role].label}. {signIn}.</p>
          </div>
        </summary>
        <div className="stack">
          <div className="actions">
            {!isMe && (
              <label className="wide">
                Role
                <select value={person.role} disabled={busy}
                  onChange={(e) => act({ action: "change_role", role: e.target.value })}>
                  <RoleOptions />
                </select>
              </label>
            )}
            <button disabled={busy} onClick={async () => {
              setLink("");
              setPin((await act({ action: "reset_pin" }))?.temporaryPin ?? "");
            }}>Reset PIN</button>
            <button disabled={busy} onClick={async () => {
              setPin("");
              const data = await act({ action: "invite" });
              setLink(data ? window.location.origin + data.invitePath : "");
            }}>{person.email ? "New password link" : "Invite link"}</button>
            {!isMe && !confirming && (
              <button className="danger wide" disabled={busy} onClick={() => setConfirming(true)}>Remove access</button>
            )}
            {confirming && (
              <>
                <p className="wide">Remove {person.name}? They are signed out everywhere right away.</p>
                <button onClick={() => setConfirming(false)}>Keep</button>
                <button className="danger" disabled={busy} onClick={() => act({ action: "remove_access" })}>Yes, remove</button>
              </>
            )}
          </div>
          {pin && <PinNotice name={person.name} pin={pin} />}
          {link && (
            <div className="notice" role="status">
              <p>Send this link to {person.name} only. It works once and lasts 7 days.</p>
              <p className="link">{link}</p>
            </div>
          )}
          {error}
        </div>
      </details>
    </li>
  );
}

export function AddPerson() {
  const { busy, error, run } = useAction();
  const [added, setAdded] = useState<{ name: string; pin: string }>();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const form = event.currentTarget;
    const body = Object.fromEntries(new FormData(form));
    setAdded(undefined);
    const data = await run(send("/api/team", body));
    if (!data) return;
    setAdded({ name: String(body.name), pin: data.temporaryPin });
    form.reset();
  }

  return (
    <section className="panel stack">
      <h2>Add a person</h2>
      <form className="stack" onSubmit={submit}>
        <label>Name<input name="name" maxLength={60} autoComplete="off" required /></label>
        <label>Role<select name="role" defaultValue="team_member"><RoleOptions /></select></label>
        <button className="main" disabled={busy}>Add person</button>
      </form>
      {error}
      {added && <PinNotice {...added} />}
    </section>
  );
}

export function DeviceList({ devices }: { devices: Device[] }) {
  const { busy, error, run } = useAction();
  return (
    <section className="stack">
      <h2>Shared devices</h2>
      {devices.length === 0 && <p className="muted">None yet.</p>}
      {devices.length > 0 && (
        <ul className="list">
          {devices.map((d) => (
            <li key={d.id} className="row">
              <strong>{d.name}</strong>
              <button className="danger" disabled={busy}
                onClick={() => run(send(`/api/devices/${d.id}`, {}, "DELETE"))}>Remove</button>
            </li>
          ))}
        </ul>
      )}
      {error}
    </section>
  );
}

export function SetUpDevice() {
  const { busy, error, run } = useAction();

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (await run(send("/api/devices", Object.fromEntries(new FormData(event.currentTarget))))) go("/device");
  }

  return (
    <section className="panel stack">
      <h2>Make this a shared device</h2>
      <p>Do this on the store’s own tablet or phone. You will be signed out, and staff can then tap their name and enter a PIN.</p>
      <form className="stack" onSubmit={submit}>
        <label>Device name<input name="name" maxLength={60} placeholder="Back door tablet" autoComplete="off" required /></label>
        <button disabled={busy}>Use this device for everyone</button>
      </form>
      {error}
    </section>
  );
}
