import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  images: {
    unoptimized: true,
  },
  serverExternalPackages: ["exceljs", "jszip", "pdf-lib"],
};

export default nextConfig;
