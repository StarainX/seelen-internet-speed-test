import { build } from "esbuild";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import { parse, stringify } from "yaml";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";

process.chdir(fileURLToPath(new URL(".", import.meta.url)));
const { version, homepage } = JSON.parse(await readFile("package.json", "utf8"));
const bundle = async (entry) =>
  (
    await build({
      entryPoints: [entry],
      bundle: true,
      format: "esm",
      platform: "browser",
      target: "chrome109",
      minify: true,
      write: false,
      legalComments: "inline",
      charset: "utf8",
      banner: {
        js:
          "/*! Internet Speed Test v" +
          version +
          " | AGPL-3.0-only | Source & notices: " +
          homepage +
          " */",
      },
    })
  ).outputFiles[0].text;
const text = (en, zh) => ({ en, zh, "zh-CN": zh });
const metadata = {
  displayName: text("Internet Speed Test", "网络测速"),
  description: text(
    "Test download, upload, latency and jitter on demand. Select a server or compare response times. Includes optional public IP lookup.",
    "在顶栏测试下载、上传、延迟和抖动。支持自动选点、手动选择和公网 IP 查询。",
  ),
  appTargetVersion: [2, 8, 13],
  extras: { source: homepage, version, license: "AGPL-3.0-only" },
};
const icon = "MdSpeed";
const html = await readFile("src/popup.html", "utf8"),
  css = await readFile("src/popup.css", "utf8");
const resource = {
  id: "@starainx/internet-speed-test",
  icon,
  metadata,
  instances: "Single",
  loader: "ThirdParty",
  preset: "Popup",
  lazy: true,
  hidden: true,
  plugins: [
    {
      id: "@starainx/tb-internet-speed-test",
      icon,
      metadata: structuredClone(metadata),
      target: "@seelen/fancy-toolbar",
      plugin: {
        scopes: [],
        template: 'return Icon({ name: "MdSpeed" });',
        tooltip: 'return "Internet Speed Test · 网络测速";',
        // Seelen resolves this at load time to either the local ID or the store UUID.
        onClick: 'trigger("${self.id}");',
      },
    },
  ],
  html,
  css,
  js: await bundle("src/main.mjs"),
};
const yaml = stringify(resource, { lineWidth: 0, aliasDuplicateObjects: false });
assert.deepEqual(parse(yaml), resource);
assert.doesNotMatch(yaml, /SpeedTestNodes|@local\/|[A-Z]:[\\/]Users[\\/]|@qq\.com/i);
await mkdir("dist", { recursive: true });
await writeFile("dist/speed-test.yml", yaml);
console.log("Widget size:", Buffer.byteLength(yaml), "bytes");
if (process.argv.includes("--preview")) {
  const js = await bundle("test/preview.mjs");
  await mkdir("preview", { recursive: true });
  await writeFile(
    "preview/index.html",
    '<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><link rel="icon" href="data:,"><title>Internet Speed Test · Demo</title><style>body{background:#e3e8ee!important}@media(prefers-color-scheme:dark){body{background:#17181b!important}}' +
      css +
      "</style><body>" +
      html +
      '<script type="module">' +
      js +
      "</script></body></html>",
  );
}
