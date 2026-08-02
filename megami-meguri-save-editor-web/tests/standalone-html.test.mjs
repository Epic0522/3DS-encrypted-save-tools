import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("builds the complete offline editor", async () => {
  const [built, release] = await Promise.all([
    readFile(new URL("../dist-standalone/standalone/index.html", import.meta.url), "utf8"),
    readFile(new URL("../Megami Meguri Save Editor.html", import.meta.url), "utf8"),
  ]);
  assert.equal(release, built);
  assert.match(built, /<html lang="zh-CN">/);
  assert.match(built, /<title>女神巡礼存档修改器<\/title>/i);
  assert.match(built, /女神巡礼/);
  assert.match(built, /生成存档包/);
  assert.doesNotMatch(built, /<script[^>]+\bsrc=/i);
  assert.doesNotMatch(built, /<link[^>]+\bhref=/i);
});

test("contains no hosted-service runtime", async () => {
  const [editor, core, packageJson] = await Promise.all([
    readFile(new URL("../app/editor.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/megami.ts", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(editor + core, /\bfetch\s*\(/);
  assert.doesNotMatch(packageJson, /next|vinext|wrangler|cloudflare|drizzle/i);
});
