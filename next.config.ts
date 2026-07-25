import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "standalone",
  typedRoutes: true,
  allowedDevOrigins: ["dev.example.org"],
};

export default nextConfig;
