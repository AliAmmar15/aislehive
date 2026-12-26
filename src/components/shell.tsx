import type { ReactNode } from "react";
import { ROLES } from "@/lib/roles";
import type { Me } from "@/lib/store-data";
import { IdleSignOut } from "./idle-sign-out";
import { SignOutButton } from "./sign-out-button";

export function Shell({ me, current, children }: { me: Me; current: string; children: ReactNode }) {
  const tabs = [["/home", "Home"], ["/items", "Items"], ...(me.isAdmin ? [["/team", "Team"]] : [])];
  return (
    <>
      {me.onSharedDevice && <IdleSignOut />}
      <header className="bar">
        <div className="row">
          <div>
            <strong>{me.storeName}</strong>
            <span>{me.name}, {ROLES[me.role].label}</span>
          </div>
          <SignOutButton />
        </div>
      </header>
      <nav className="nav" aria-label="Main">
        <ul>
          {tabs.map(([href, label]) => (
            // Plain links: every tab is loaded fresh, with access checked again.
            <li key={href}><a href={href} aria-current={href === current ? "page" : undefined}>{label}</a></li>
          ))}
        </ul>
      </nav>
      <main className="page">{children}</main>
    </>
  );
}
