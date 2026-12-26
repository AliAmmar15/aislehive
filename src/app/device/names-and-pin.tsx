"use client";
import { useState } from "react";
import { PinPad } from "@/components/pin-pad";
import { go, send } from "@/components/send";

type Person = { id: string; name: string };

export function NamesAndPin({ storeName, people }: { storeName: string; people: Person[] }) {
  const [person, setPerson] = useState<Person>();

  if (person) {
    return (
      <>
        <div className="tight">
          <p className="muted">{storeName}</p>
          <h1>{person.name}, enter your PIN</h1>
        </div>
        <PinPad onPin={async (pin) => {
          const answer = await send("/api/pin-sign-in", { staffId: person.id, pin });
          if (!answer.ok) return answer.error;
          go("/home");
        }} />
        <button onClick={() => setPerson(undefined)}>Not {person.name}? Go back</button>
      </>
    );
  }
  return (
    <>
      <div className="tight">
        <p className="muted">{storeName}</p>
        <h1>Who’s working?</h1>
      </div>
      <div className="tags">
        {people.map((p) => <button key={p.id} onClick={() => setPerson(p)}>{p.name}</button>)}
      </div>
      <a href="/sign-in">Sign in with email instead</a>
    </>
  );
}
