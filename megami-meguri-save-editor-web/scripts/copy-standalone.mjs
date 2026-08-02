import { copyFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import path from "node:path";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
await copyFile(path.join(root, "dist-standalone", "standalone", "index.html"), path.join(root, "Megami Meguri Save Editor.html"));
