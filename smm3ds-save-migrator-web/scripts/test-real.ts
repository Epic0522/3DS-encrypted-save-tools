import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import {
  FileSet,
  finalizeMigration,
  inspectBackup,
  prepareMigration,
} from "../lib/smm3ds";

const root = process.env.SMM3DS_FIXTURES;

if (!root) {
  console.log("SKIP: set SMM3DS_FIXTURES to run the hardware-save regression");
  process.exit(0);
}

function fileSet(directory: string): FileSet {
  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!entry.isFile()) continue;
    const data = new Uint8Array(fs.readFileSync(path.join(directory, entry.name)));
    files.set(entry.name, data);
    totalBytes += data.byteLength;
  }
  return { label: path.basename(directory), files, totalBytes };
}

function hash(data: Uint8Array) {
  return crypto.createHash("sha256").update(data).digest("hex");
}

const required = [
  path.join(root, "W smm", "Progress"),
  path.join(root, "W smm ext", "course220"),
  path.join(root, "G smm", "Progress"),
  path.join(root, "G smm new", "Progress"),
  path.join(root, "G smm ext new", "course220"),
];

if (required.some((file) => !fs.existsSync(file))) {
  console.log("SKIP: real migration fixtures are not available");
  process.exit(0);
}

const sourceSave = fileSet(path.join(root, "W smm"));
const sourceExt = fileSet(path.join(root, "W smm ext"));
const originalTargetSave = fileSet(path.join(root, "G smm"));
const pairedSave = fileSet(path.join(root, "G smm new"));
const pairedExt = fileSet(path.join(root, "G smm ext new"));

const inspection = await inspectBackup(sourceSave, sourceExt);
assert.equal(inspection.visibleSlots, 50);
assert.equal(inspection.activeCourses, 50);
assert.equal(inspection.checks.filter((check) => !check.ok).length, 0);

const stage1 = await prepareMigration(sourceSave, originalTargetSave);
assert.equal(
  hash(stage1.progress),
  "fe5df438794503c72615bf04f80f7baa8ffb5dac9ce06ade4ed7289a7d08922b",
);

const final = await finalizeMigration(sourceSave, sourceExt, pairedSave, pairedExt);
assert.equal(
  hash(final.progress),
  "59834b2e8be925b729e604cf9e7c22489c5fd79a1dd59ec9df11ad8bd526183a",
);
assert.equal(
  hash(final.courses.get("course000")!),
  "c971e4a478a90515f6f55f8d83b15406300abf66e1ff8d2f394dc7c153bbbadb",
);
assert.equal(
  hash(final.courses.get("course220")!),
  "8a0941dc17832e8f289fb330048fc358807def47c94ef028a72255ac49a714a2",
);

await assert.rejects(
  () => finalizeMigration(sourceSave, sourceExt, originalTargetSave, fileSet(path.join(root, "G smm ext"))),
  /不是刚重建的空白关卡仓库/,
);

console.log("PASS: browser core matches the hardware-verified v4 output");
