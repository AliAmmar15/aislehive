import type { NextConfig } from "next";

const config: NextConfig = {
  poweredByHeader: false,
  // Project instructions live in CLAUDE.md, so Next.js should not write its own AGENTS.md.
  agentRules: false,
  experimental: { agentUpgrade: false },
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          // Invite links carry a secret in the address, so never pass addresses on.
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
        ],
      },
    ];
  },
};

export default config;
