import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("builds the complete offline migrator", async () => {
  const [html, release] = await Promise.all([
    readFile(new URL("../standalone-dist/index.html", import.meta.url), "utf8"),
    readFile(new URL("../SMM3DS Save Migrator.html", import.meta.url), "utf8"),
  ]);
  assert.equal(release, html);
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>SMM3DS Save Migrator · 离线版<\/title>/i);
  assert.match(html, /SMM3DS/);
  assert.match(html, /MIGRATOR/);
  assert.doesNotMatch(html, /LOCAL PROCESSING|存档不会离开这台设备/);
  assert.match(html, /检查备份/);
  assert.match(html, /建立目标身份/);
  assert.match(html, /迁移关卡/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
  assert.doesNotMatch(html, /<script[^>]+\bsrc=/i);
  assert.doesNotMatch(html, /<link[^>]+\bhref=/i);
});

test("keeps all save processing in the client bundle", async () => {
  const [page, core, packageJson] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/smm3ds.ts", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
  ]);

  assert.match(page, /^"use client";/);
  assert.match(page, /readBrowserFiles/);
  assert.match(page, /JSZip/);
  assert.match(core, /from "js-sha256"/);
  assert.match(core, /finalizeMigration/);
  assert.doesNotMatch(page + core, /\bfetch\s*\(/);
  assert.doesNotMatch(packageJson, /next|vinext|wrangler|cloudflare|drizzle|react-loading-skeleton/i);
});
