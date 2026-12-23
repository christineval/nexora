import type { NextConfig } from "next";
const nextConfig: NextConfig = {
  experimental: { agentUpgrade: "security" },
  poweredByHeader: false,
  async headers() {
    return [{ source: "/:path*", headers: [
      { key: "X-Content-Type-Options", value: "nosniff" },
      { key: "X-Frame-Options", value: "DENY" },
      { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
      { key: "Permissions-Policy", value: "camera=(), microphone=(), geolocation=()" },
      { key: "Content-Security-Policy", value: "frame-ancestors 'none'; object-src 'none'; base-uri 'self'; form-action 'self'" },
    ] }];
  },
  async redirects() {
    return [
      { source: "/products", destination: "/inventory/products", permanent: true },
      { source: "/purchases", destination: "/purchasing", permanent: true },
      { source: "/report", destination: "/reports", permanent: true },
    ];
  },
};
export default nextConfig;
