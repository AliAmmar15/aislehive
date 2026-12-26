import "@fontsource-variable/archivo/standard.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";

export const metadata: Metadata = { title: "AisleHive", description: "The AI manager for independent grocery stores." };
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#17211b" };

export default function Layout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>{children}</body>
    </html>
  );
}
