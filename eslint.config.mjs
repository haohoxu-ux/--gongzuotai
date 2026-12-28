import { defineConfig, globalIgnores } from "eslint/config";
import next from "eslint-config-next/core-web-vitals";
import typescript from "eslint-config-next/typescript";
export default defineConfig([...next, ...typescript, globalIgnores([".local/**", "release/**", ".pnpm-store/**", ".npm-cache/**", ".next/**", "next-env.d.ts", "playwright-report/**", "test-results/**"])]);
