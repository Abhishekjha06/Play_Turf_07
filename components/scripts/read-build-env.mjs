import { fileURLToPath } from "node:url";
import { loadEnv } from "vite";

export const appRoot = fileURLToPath(new URL("../", import.meta.url));

export function readBuildEnv() {
  const env = loadEnv("production", appRoot, "");
  for (const name of Object.keys(env)) {
    if (/^VITE_.*(?:SECRET|TOKEN|PASSWORD|SERVICE_ROLE|API_KEY|PRIVATE_KEY|DATABASE_URL)/i.test(name) && env[name]) {
      throw new Error(`Remove ${name} from the frontend build environment. VITE_ values are public.`);
    }
  }
  return env;
}
