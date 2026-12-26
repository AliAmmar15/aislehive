"use client";
import { useEffect } from "react";
import { go, send } from "./send";

const IDLE = 5 * 60_000; // the database applies the same limit in app.live_session()

/** On a shared device, clears the screen after five minutes without a touch. */
export function IdleSignOut() {
  useEffect(() => {
    let lastTouch = Date.now();
    let lastReport = Date.now();
    let leaving = false;

    const check = async () => {
      if (leaving || Date.now() - lastTouch < IDLE) return;
      leaving = true;
      document.body.replaceChildren(); // hide the store's data even if the internet is down
      await send("/api/sign-out");
      go("/");
    };
    const touched = () => {
      if (Date.now() - lastTouch >= IDLE) return void check(); // the tablet was asleep
      lastTouch = Date.now();
      if (lastTouch - lastReport > 60_000) {
        lastReport = lastTouch;
        fetch("/api/me").then((r) => { if (r.status === 401) go("/"); }, () => {});
      }
    };
    const restored = (event: PageTransitionEvent) => { if (event.persisted) window.location.reload(); };

    const timer = setInterval(check, 5_000);
    window.addEventListener("pointerdown", touched);
    window.addEventListener("keydown", touched);
    window.addEventListener("scroll", touched, { passive: true });
    document.addEventListener("visibilitychange", check);
    window.addEventListener("pageshow", restored);
    return () => {
      clearInterval(timer);
      window.removeEventListener("pointerdown", touched);
      window.removeEventListener("keydown", touched);
      window.removeEventListener("scroll", touched);
      document.removeEventListener("visibilitychange", check);
      window.removeEventListener("pageshow", restored);
    };
  }, []);
  return null;
}
