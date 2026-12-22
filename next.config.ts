import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  poweredByHeader: false,
  env: {
    IGEXPORTER_BUILD_REVISION: process.env.WORKERS_CI_COMMIT_SHA ?? "",
  },
};

export default nextConfig;
