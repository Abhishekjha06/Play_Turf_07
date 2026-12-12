import { spawnSync } from "node:child_process";
import { appRoot } from "./read-build-env.mjs";

// Use the same npm lifecycle as Vercel, keeping dist/index.html for Workers.
const build = spawnSync(process.execPath, [process.env.npm_execpath, "run", "build"], {
  cwd: appRoot,
  env: { ...process.env, SEO_REQUIRE_VENUES: "true", VITE_BUILD_MODE: "production" },
  stdio: "inherit",
});
if (build.error) throw build.error;
process.exitCode = build.status ?? 1;
