import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

async function render() {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request("http://localhost/", {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("server-renders the finished migrator shell", async () => {
  const response = await render();
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-type") ?? "", /^text\/html\b/i);

  const html = await response.text();
  assert.match(html, /<html lang="zh-CN">/);
  assert.match(html, /<title>SMM3DS Save Migrator<\/title>/i);
  assert.match(html, /SMM3DS/);
  assert.match(html, /MIGRATOR/);
  assert.doesNotMatch(html, /LOCAL PROCESSING|存档不会离开这台设备/);
  assert.match(html, /检查备份/);
  assert.match(html, /建立目标身份/);
  assert.match(html, /迁移关卡/);
  assert.doesNotMatch(html, /codex-preview|Your site is taking shape|react-loading-skeleton/i);
});

test("keeps all save processing in the client bundle", async () => {
  const [page, core, layout, packageJson, standalone] = await Promise.all([
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/smm3ds.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../standalone-dist/index.html", import.meta.url), "utf8"),
  ]);

  assert.match(page, /^"use client";/);
  assert.match(page, /readBrowserFiles/);
  assert.match(page, /JSZip/);
  assert.match(core, /from "js-sha256"/);
  assert.match(core, /finalizeMigration/);
  assert.doesNotMatch(page + core, /\bfetch\s*\(/);
  assert.match(layout, /SMM3DS Save Migrator/);
  assert.doesNotMatch(layout, /Starter Project|codex-preview|_sites-preview/);
  assert.doesNotMatch(packageJson, /react-loading-skeleton/);
  assert.match(standalone, /SMM3DS Save Migrator · 离线版/);
  assert.doesNotMatch(standalone, /LOCAL PROCESSING|存档不会离开这台设备/);
  assert.doesNotMatch(standalone, /<script[^>]+\bsrc=/i);
  assert.doesNotMatch(standalone, /<link[^>]+\bhref=/i);
});
