import { spawnSync } from "node:child_process";

function runNpm(...args) {
  const result = spawnSync(process.execPath, [process.env.npm_execpath, ...args], { stdio: "inherit" });
  if (result.error) throw result.error;
  return result.status ?? 1;
}

if (process.env.WORKERS_CI === "1") {
  // Workers Builds installs the root package before invoking the build command.
  const installStatus = runNpm("ci", "--prefix", "components", "--include=dev");
  process.exitCode = installStatus || runNpm("run", "build:cloudflare");
} else {
  process.exitCode = runNpm("--prefix", "components", "run", "build", "--", ...process.argv.slice(2));
}
