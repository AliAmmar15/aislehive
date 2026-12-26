export const ROLES = {
  admin: { label: "Admin", can: "Everything, including staff access and settings." },
  manager: { label: "Manager", can: "Daily operations, reports and approvals up to the admin’s limit." },
  accounting: { label: "Accounting", can: "Invoices, credits, costs and financial reports." },
  team_member: { label: "Team member", can: "Receiving, counting and assigned tasks. No costs or profit." },
} as const;

export type Role = keyof typeof ROLES;

export const isRole = (value: unknown): value is Role =>
  typeof value === "string" && Object.hasOwn(ROLES, value);
