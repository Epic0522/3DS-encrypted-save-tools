import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await copyFile(
  path.join(root, "standalone-dist", "index.html"),
  path.join(root, "SMM3DS Save Migrator.html"),
);
