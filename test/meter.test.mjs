import { test } from "node:test";
import assert from "node:assert/strict";
import { measure, pingStats, requestSample } from "../src/meter.mjs";
import { formatRate, formatAmount } from "../src/ui.mjs";
import { readFile } from "node:fs/promises";
import { parse } from "yaml";

test("median round trip and chronological jitter", () => {
  assert.deepEqual(pingStats([40, 10, 20, 10]), { latency: 15, jitter: 50 / 3 });
});

const simulated = (down, up) => async (kind, size) => {
  const bodyMs = kind === "ping" ? 0 : (size * 8) / 1000 / (kind === "down" ? down : up);
  return { elapsed: 25 + bodyMs, bodyMs: kind === "up" ? 0 : bodyMs };
};
test("convert Mbps independently to decimal bytes per second", () => {
  assert.deepEqual(formatRate(undefined), { text: "—", unit: "MB/s" });
  assert.deepEqual(formatRate(100), { text: "12.50", unit: "MB/s" });
  assert.deepEqual(formatRate(8), { text: "1.00", unit: "MB/s" });
  assert.deepEqual(formatRate(7.99999), { text: "999.9", unit: "KB/s" });
  assert.deepEqual(formatRate(4.2), { text: "525.0", unit: "KB/s" });
  assert.deepEqual(formatRate(0.008), { text: "1.00", unit: "KB/s" });
  assert.deepEqual(formatRate(0.00001), { text: "<0.01", unit: "KB/s" });
});
test("display total data as KB, MB or GB", () => {
  assert.equal(formatAmount(5432), "5 KB");
  assert.equal(formatAmount(25100000), "25.1 MB");
  assert.equal(formatAmount(1240000000), "1.24 GB");
});
for (const [mode, seconds] of [
  ["standard", 15],
  ["quick", 3],
])
  for (const [down, up] of [
    [1, 0.8],
    [100, 30],
    [1000, 500],
  ])
    test(mode + " simulated " + down + "/" + up + " Mbps", async () => {
      let phase = "",
        progress = 0,
        total = 0,
        clock = 0;
      const finishes = { down: [], up: [] };
      const result = await measure(
        new AbortController().signal,
        (s) => {
          assert.ok(s.percent >= progress && s.percent <= 100);
          progress = s.percent;
          phase = s.stage;
          assert.equal(s.bytes, total);
        },
        {
          mode,
          now: () => clock,
          sample: async (kind, n) => {
            total += n;
            const data = await simulated(down, up)(kind, n);
            clock += data.elapsed;
            finishes[kind]?.push(clock);
            return data;
          },
        },
      );
      for (const times of Object.values(finishes)) {
        assert.ok(times.at(-2) - times[0] < seconds * 1000);
        assert.ok(times.at(-1) - times[0] >= seconds * 1000);
        assert.ok(times.at(-1) - times[0] < seconds * 1000 + 150);
      }
      if (down === 1000) assert.ok(total > 150_000_000 * seconds);
      assert.equal(phase, "done");
      assert.equal(progress, 100);
      assert.ok(Math.abs(result.down - down) < 0.001);
      assert.ok(Math.abs(result.up - up) < 0.001);
      assert.equal(result.latency, 25);
      assert.equal(result.jitter, 0);
    });

test("stop prevents future requests and completion", async () => {
  const ctrl = new AbortController();
  let count = 0;
  await assert.rejects(
    measure(
      ctrl.signal,
      (s) => {
        if (s.stage === "down") ctrl.abort();
      },
      {
        sample: (...args) => {
          count++;
          return simulated(90, 10)(...args);
        },
      },
    ),
    { name: "AbortError" },
  );
  assert.equal(count, 7);
});

test("default mode covers 15 s per direction, including slow requests", async () => {
  let clock = 0;
  const finishes = { down: [], up: [] };
  await measure(new AbortController().signal, () => {}, {
    now: () => clock,
    sample: async (kind) => {
      const elapsed = kind === "ping" ? 100 : 2200;
      clock += elapsed;
      finishes[kind]?.push(clock);
      return { elapsed, bodyMs: elapsed - 100 };
    },
  });
  for (const t of Object.values(finishes)) {
    assert.ok(t.length < 17 && t.at(-1) - t[0] >= 15000 && t.at(-2) - t[0] < 15000);
  }
});

test("cancel between continuous samples stops all subsequent traffic", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  await assert.rejects(
    measure(
      ctrl.signal,
      (s) => {
        if (s.down) ctrl.abort();
      },
      {
        sample: async (...args) => {
          calls++;
          return simulated(100, 50)(...args);
        },
      },
    ),
    { name: "AbortError" },
  );
  assert.equal(calls, 9);
});

test("HTTP guardrails: no redirect, no credentials, complete stream, valid upload ACK", async (t) => {
  const signal = new AbortController().signal;
  const mock = t.mock.method(globalThis, "fetch", async (url, options) => {
    assert.equal(new URL(url).origin, "https://speed.cloudflare.com");
    assert.equal(options.redirect, "error");
    assert.equal(options.credentials, "omit");
    assert.equal(options.cache, "no-store");
    assert.equal(options.referrerPolicy, "no-referrer");
    if (options.method === "POST") {
      assert.ok(options.body instanceof Uint8Array);
      assert.equal(options.body.length, 128);
      return new Response(null, { headers: { "cf-meta-upload-bytes": "128" } });
    }
    return new Response(
      new ReadableStream({
        start(c) {
          c.enqueue(new Uint8Array(12));
          c.enqueue(new Uint8Array(20));
          c.close();
        },
      }),
      { headers: { "content-type": "application/octet-stream" } },
    );
  });
  await requestSample("down", 32, signal);
  await requestSample("up", 128, signal);
  await assert.rejects(requestSample("down", 64, signal), /不完整/);
  await assert.rejects(requestSample("down", 12, signal), /大小异常/);
  mock.mock.mockImplementation(async () => new Response("captive portal"));
  await assert.rejects(requestSample("down", 32, signal), /响应异常/);
  await assert.rejects(requestSample("up", 32, signal), /未得到确认/);
  mock.mock.mockImplementation(async () => new Response(null, { status: 429 }));
  await assert.rejects(requestSample("down", 32, signal), /HTTP 429/);
});

test("timeout and manual abort interrupt outstanding operations", async (t) => {
  t.mock.method(
    globalThis,
    "fetch",
    async (url, { signal }) =>
      new Promise((_, reject) => {
        signal.addEventListener("abort", () => reject(signal.reason));
      }),
  );
  const ctrl = new AbortController();
  await assert.rejects(requestSample("ping", 32, ctrl.signal, 15), /超时/);
  const pending = requestSample("up", 32, ctrl.signal);
  ctrl.abort();
  await assert.rejects(pending, { name: "AbortError" });
});
test("production widget and toolbar plugin agree and contain no preview harness", async () => {
  const w = parse(await readFile("dist/speed-test.yml", "utf8"));
  assert.ok(w.lazy && w.preset === "Popup" && w.loader === "ThirdParty");
  const tb = w.plugins[0];
  assert.equal(tb.target, "@seelen/fancy-toolbar");
  assert.equal(tb.plugin.onClick, 'trigger("${self.id}");');
  for (const id of [w.id, "020eabc2-f40f-484d-9d50-651ea4ed7202"]) {
    assert.equal(tb.plugin.onClick.replace("${self.id}", id), 'trigger("' + id + '");');
  }
  assert.equal(w.id, "@starainx/internet-speed-test");
  assert.deepEqual(w.metadata.appTargetVersion, [2, 8, 13]);
  assert.doesNotMatch(w.js, /SpeedTestNodes|servers\.json|speedtest\.net\/api/);
  assert.match(w.html, /标准 · 15 秒/);
  assert.ok(w.html.includes('id="downUnit">MB/s') && w.html.includes('id="upUnit">MB/s'));
  assert.doesNotMatch(w.html, /Mbps|32 MB|128 MB/);
  assert.ok(
    w.js.includes("speed.cloudflare.com") &&
      !w.js.includes("hidePanel") &&
      !w.js.includes("window.probe"),
  );
  assert.doesNotMatch(w.js, /from ["']@seelen-ui/);
});
