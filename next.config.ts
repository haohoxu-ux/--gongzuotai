import type { NextConfig } from "next";
import { randomUUID } from "node:crypto";

// Shared by the client bundle and the local API for this build only.
process.env.NEXT_PUBLIC_ORBIT_BUILD ??= process.env.NODE_ENV==="production"?randomUUID():"dev";

const excluded = [".local/**/*", "release/**/*", "待发布视频/**/*", "**/*.sqlite", "**/*.clip"];
const config: NextConfig = { devIndicators: false,serverExternalPackages:["playwright-core"],
  outputFileTracingExcludes: {"/*": excluded, "next-server": excluded},
  ...(process.env.ORBIT_PACK==="1" ? {output:"standalone" as const} : {}) };
export default config;

