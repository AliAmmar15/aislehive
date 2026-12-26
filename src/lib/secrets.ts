import { createHash, createHmac, randomBytes, randomInt } from "node:crypto";

/** Random value for a cookie or invite link. Only its hash is ever stored. */
export const newToken = () => randomBytes(32).toString("base64url");

export const hashToken = (token: string | undefined) =>
  token ? createHash("sha256").update(token).digest("hex") : "";

/** Scrambles a password or PIN before it goes to the database, which then hashes it again. */
export function scramble(secret: string) {
  const pepper = process.env.AUTH_PEPPER;
  if (!pepper) throw new Error("AUTH_PEPPER is not set. Copy .env.example to .env first.");
  return createHmac("sha256", pepper).update(secret).digest("base64");
}

/** 1111, 1234, 9876 and similar are the first ones anybody tries. */
export function isEasyPin(pin: string) {
  const steps = [...pin].slice(1).map((digit, i) => Number(digit) - Number(pin[i]));
  return steps.every((step) => step === steps[0] && Math.abs(step) <= 1);
}

export function newTemporaryPin(): string {
  const pin = String(randomInt(10_000)).padStart(4, "0");
  return isEasyPin(pin) ? newTemporaryPin() : pin;
}
