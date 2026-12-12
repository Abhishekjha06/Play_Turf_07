import { readdir, realpath, stat } from "node:fs/promises";
import { join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { unstable_readConfig } from "wrangler";

const root = fileURLToPath(new URL("../../", import.meta.url));
const configPath = join(root, "wrangler.jsonc");
const expectedDirectory = join(root, "components", "dist");
const maxAssetBytes = 25 * 1024 * 1024;
const maxAssetFiles = 20_000; // Workers Free limit also keeps the artifact portable.
const internalDirectories = new Set(["node_modules", ".git", ".vite", "src"]);
const controlFiles = new Set([".assetsignore", "_headers", "_redirects"]);

async function checkAssets() {
  if (!(await stat(configPath).catch(() => null))?.isFile()) {
    throw new Error("wrangler.jsonc is missing from the repository root.");
  }
  const { assets } = unstable_readConfig({ config: configPath });
  if (!assets?.directory || resolve(root, assets.directory) !== expectedDirectory) {
    throw new Error("wrangler.jsonc must point assets.directory to ./components/dist.");
  }
  if (process.argv.includes("--config-only")) {
    console.log("Cloudflare preflight: root Wrangler config targets components/dist.");
    return;
  }
  const physicalDirectory = await realpath(expectedDirectory).catch(() => null);
  const physicalRoot = await realpath(root);
  if (physicalDirectory !== join(physicalRoot, "components", "dist")) {
    throw new Error("Run the Cloudflare build to create components/dist as a real directory.");
  }
  for (const name of ["index.html", ".assetsignore"]) {
    if (!(await stat(join(expectedDirectory, name)).catch(() => null))?.isFile()) {
      throw new Error(`components/dist/${name} is missing. Run npm run build:cloudflare.`);
    }
  }

  let count = 0;
  let total = 0;
  let largest = 0;
  const directories = [expectedDirectory];
  while (directories.length > 0) {
    const directory = directories.pop();
    for (const entry of await readdir(directory, { withFileTypes: true })) {
      const path = join(directory, entry.name);
      const asset = relative(expectedDirectory, path);
      if (entry.isSymbolicLink() || internalDirectories.has(entry.name) || /^\.env/i.test(entry.name)) {
        throw new Error(`Unexpected build output: ${asset}`);
      }
      if (entry.isDirectory()) {
        directories.push(path);
        continue;
      }
      if (!entry.isFile()) throw new Error(`Unexpected build output: ${asset}`);
      if (directory === expectedDirectory && controlFiles.has(entry.name)) continue;
      if (/\.(?:map|br|gz|tsx?|jsx)$/i.test(entry.name)) {
        throw new Error(`Unexpected source, debug, or compressed file: ${asset}`);
      }
      const { size } = await stat(path);
      if (size > maxAssetBytes) throw new Error(`${asset} is ${size} bytes and exceeds the 25 MiB asset limit.`);
      count += 1;
      total += size;
      largest = Math.max(largest, size);
    }
  }
  if (count > maxAssetFiles) throw new Error(`${count} files exceed the ${maxAssetFiles} Workers Free asset limit.`);
  console.log(`Cloudflare preflight: ${count} asset files in components/dist (largest: ${largest} bytes).`);
  console.log(`Cloudflare preflight: ${total} bytes of candidate static assets.`);
}

try {
  await checkAssets();
} catch (error) {
  console.error(`Cloudflare preflight failed: ${error.message}`);
  process.exitCode = 1;
}
