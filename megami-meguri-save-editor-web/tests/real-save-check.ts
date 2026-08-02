import assert from "node:assert/strict";
import fs from "node:fs";
import { readdir, readFile } from "node:fs/promises";
import path from "node:path";
import { buildEditedSave, FileSet, inspectBackup } from "../lib/megami";

async function load(directory: string): Promise<FileSet> {
  const files = new Map<string, Uint8Array>();
  let totalBytes = 0;
  for (const name of await readdir(directory)) {
    const data = new Uint8Array(await readFile(path.join(directory, name)));
    files.set(name, data);
    totalBytes += data.byteLength;
  }
  return { label: path.basename(directory), files, totalBytes };
}

const fixtures = process.env.MEGAMI_FIXTURES;
const w = process.env.MEGAMI_SOURCE_ID;
const g = process.env.MEGAMI_TARGET_ID;
if (!fixtures || !w || !g) {
  console.log("SKIP: set MEGAMI_FIXTURES, MEGAMI_SOURCE_ID and MEGAMI_TARGET_ID to run the hardware-save regression");
  process.exit(0);
}

const root = path.join(fixtures, "W mega - complete collection v3 FINAL");
const targetPath = path.join(fixtures, "G mega S");
const provenRoot = path.join(fixtures, "G mega - W migrated target-wm v3 TEST");
if (![root, targetPath, provenRoot].every(fs.existsSync)) {
  console.log("SKIP: hardware-save fixtures are not available");
  process.exit(0);
}

const ext = await load(path.join(root, "W mega ext N"));
const normal = await load(path.join(root, "W mega N"));
const targetNormal = await load(targetPath);
const info = inspectBackup(ext, normal, w);
assert.equal(info.orb, 45125);
assert.equal(info.orbSpent, 205);
assert.equal(info.coin, 44552);

const base = { completeCollection: true, maxIngredients: true, names: null, maxOrbs: false, coin: 999999 };
const edited = buildEditedSave(ext, normal, null, w, "", base);
assert.equal(edited.manifest.targetConsoleChanged, false);
assert.equal(edited.manifest.orb.balance, 45125);
assert.equal(edited.manifest.orb.spentLedger, 205);
assert.equal(edited.manifest.coin.after, 999999);

assert.throws(() => buildEditedSave(ext, normal, null, w, g, base), /目标机亲自新建/);
const migrated = buildEditedSave(ext, normal, targetNormal, w, g, { ...base, maxOrbs: true });
assert.equal(migrated.manifest.targetConsoleChanged, true);
assert.equal(migrated.manifest.inventoryRecordsRebound, 2048);
assert.equal(migrated.manifest.orb.balance, 45330);
assert.equal(migrated.manifest.orb.spentLedger, 0);
assert.equal(migrated.manifest.wmScaffold, "fresh-target");

const maxed = buildEditedSave(ext, normal, null, w, "", { ...base, maxOrbs: true });
assert.equal(maxed.manifest.orb.balance, 45330);
assert.equal(maxed.manifest.orb.spentLedger, 0);

const renamed = buildEditedSave(ext, normal, null, w, "", { ...base, names: { girlName: "テスト", girlReading: "ﾃ'ｽﾄ", playerAddress: "player", playerReading: "ﾌﾟﾚ'ｲﾔｰ" } });
const renamedExt: FileSet = { label: "renamed-ext", files: new Map(), totalBytes: 0 };
const renamedNormal: FileSet = { label: "renamed-save", files: new Map(), totalBytes: 0 };
for (const [filePath, data] of renamed.files) {
  if (filePath.startsWith("extdata/")) renamedExt.files.set(path.basename(filePath), data);
  if (filePath.startsWith("save/")) renamedNormal.files.set(path.basename(filePath), data);
}
const renamedInfo = inspectBackup(renamedExt, renamedNormal, w);
assert.deepEqual(renamedInfo.names, { girlName: "テスト", girlReading: "ﾃ'ｽﾄ", playerAddress: "player", playerReading: "ﾌﾟﾚ'ｲﾔｰ" });

for (const [filePath, data] of migrated.files) {
  const expectedPath = filePath.startsWith("extdata/")
    ? path.join(provenRoot, "G mega ext", path.basename(filePath))
    : filePath.startsWith("save/")
      ? path.join(provenRoot, "G mega", path.basename(filePath))
      : path.join(provenRoot, filePath);
  assert.deepEqual(data, new Uint8Array(await readFile(expectedPath)), `${filePath} differs from the hardware-proven package`);
}
console.log(JSON.stringify({ info, edited: edited.manifest, migrated: migrated.manifest, maxed: maxed.manifest, renamed: renamedInfo.names }, null, 2));
