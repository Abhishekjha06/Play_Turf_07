import { readFile } from "node:fs/promises";
import handleWelcomeEmail from "../server/welcome-email.mjs";

export const config = { api: { bodyParser: false } };

export default function welcomeEmail(req, res) {
  return handleWelcomeEmail(req, res, process.env, () =>
    readFile(new URL("../supabase/templates/welcome.html", import.meta.url), "utf8")
  );
}
