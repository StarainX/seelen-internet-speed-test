import { test } from "node:test";
import assert from "node:assert/strict";
import { nodes, lookupInfo, nodeLabel, publicIP, serverName } from "../src/nodes.mjs";
import { requestSample, TestError } from "../src/meter.mjs";
import { runTest } from "../src/run.mjs";

const fresh = () => new AbortController().signal;
const noop = () => {};
const meta = async (n) => ({ ip: n.libre ? "198.51.100.25" : "203.0.113.18", colo: "LAX" });

test("validate the reported public IP, including IPv6 and IPv4-mapped addresses", () => {
  assert.equal(publicIP(" 203.0.113.18 "), "203.0.113.18");
  assert.equal(publicIP("2001:DB8:0::abc"), "2001:db8::abc");
  assert.equal(publicIP("::ffff:203.0.113.18"), "203.0.113.18");
  for (const input of [
    null,
    "127.0.0.1",
    "10.1.2.3",
    "192.168.1.1",
    "999.1.2.3",
    "fe80::1",
    "fc00::4",
    "::1",
    "100.64.0.1",
    "203.0.113.18<script>",
  ])
    assert.equal(publicIP(input), "");
  assert.match(nodeLabel(nodes[0], "LAX"), /洛杉矶/);
  assert.match(nodeLabel(nodes[0], "XYZ"), /XYZ/);
  assert.match(nodeLabel(nodes[0], ""), /位置未知/);
});
test("metadata is limited to the chosen server; do not request ISP information", async (t) => {
  t.mock.method(globalThis, "fetch", async (url, init) => {
    assert.equal(init.credentials, "omit");
    assert.equal(init.redirect, "error");
    const parsed = new URL(url);
    if (parsed.origin === nodes[0].origin) {
      assert.equal(parsed.pathname, "/cdn-cgi/trace");
      return new Response("ip=203.0.113.18\ncolo=LAX\n");
    }
    assert.equal(parsed.origin, nodes[1].origin);
    assert.equal(parsed.pathname, "/backend/getIP.php");
    assert.equal(parsed.searchParams.has("isp"), false);
    return Response.json({ processedString: "198.51.100.25" });
  });
  assert.deepEqual(await lookupInfo(nodes[0], fresh()), await meta(nodes[0]));
  assert.equal((await lookupInfo(nodes[1], fresh())).ip, "198.51.100.25");
});
test("LibreSpeed uses whole MiB and rejects short bodies and portal responses", async (t) => {
  const mock = t.mock.method(globalThis, "fetch", async (url, init) => {
    const parsed = new URL(url);
    assert.equal(parsed.origin, nodes[1].origin);
    if (parsed.pathname.endsWith("/empty.php")) {
      if (init.method === "POST") assert.equal(init.body.byteLength, 1000);
      return new Response(null);
    }
    assert.equal(parsed.searchParams.get("ckSize"), "2");
    return new Response(new Uint8Array(2097152), {
      headers: { "content-type": "application/octet-stream" },
    });
  });
  const take = (kind, size) => requestSample(kind, size, fresh(), 1000, nodes[1]);
  assert.equal((await take("ping", 32)).bytes, 0);
  assert.equal((await take("up", 1000)).bytes, 1000);
  assert.equal((await take("down", 1100000)).bytes, 2097152);
  mock.mock.mockImplementation(async () => new Response("<p>Login</p>"));
  await assert.rejects(take("up", 1000), /大小异常/);
  mock.mock.mockImplementation(
    async () =>
      new Response(new Uint8Array(512), { headers: { "content-type": "application/octet-stream" } }),
  );
  await assert.rejects(take("down", 1100000), /不完整/);
});
test("IP only does not start a speed test", async () => {
  const events = [];
  await runTest(fresh(), (s) => events.push(s), {
    ipOnly: true,
    lookup: meta,
    sample: () => assert.fail("unexpected speed test"),
  });
  assert.equal(events.at(-1).ip, "203.0.113.18");
  assert.equal(events.at(-1).stage, "ip");
});
test("CF headers can provide the public IP when trace is unavailable", async () => {
  let latest;
  await runTest(
    fresh(),
    (s) => {
      latest = s;
    },
    {
      ipOnly: true,
      lookup: async () => ({}),
      sample: async (kind, n) => {
        assert.equal(kind, "ping");
        assert.equal(n, 32);
        return { ip: "203.0.113.18", colo: "LAX" };
      },
    },
  );
  assert.equal(latest.ip, "203.0.113.18");
  assert.match(latest.node, /LAX/);
});
test("late upload failure restarts all stages, resets rates and IP but retains traffic", async () => {
  let clock = 0,
    total = 0;
  const events = [];
  await runTest(fresh(), (s) => events.push(s), {
    mode: "quick",
    now: () => clock,
    lookup: meta,
    sample: async (kind, size, _, __, node) => {
      if (node.id === "cf" && kind === "up" && size > 32) throw new TestError("upload");
      if (node.id === "la") throw new TestError("unavailable");
      const ms = kind === "ping" ? 0 : size / (node.id === "cf" ? 1200 : 500);
      clock += ms + 10;
      total += size;
      return { elapsed: 10 + ms, bodyMs: ms, bytes: size };
    },
  });
  const switches = events.filter((s) => s.stage === "switch");
  assert.equal(switches.length, 2);
  assert.ok(switches.every((s) => !s.ip && !s.down && !s.latency && s.bytes > 0));
  const last = events.at(-1);
  assert.equal(last.stage, "done");
  assert.equal(last.ip, "198.51.100.25");
  assert.match(last.node, /阿姆斯特丹/);
  assert.equal(last.bytes, total);
  assert.equal(last.down, 4);
  assert.equal(last.up, 4);
});
test("manual choice cannot silently switch, auto stops after one pass", async () => {
  for (const [source, expected] of [
    ["la", ["la"]],
    ["auto", ["cf", "la", "ams"]],
  ]) {
    const attempts = [];
    await assert.rejects(
      runTest(fresh(), noop, {
        source,
        lookup: meta,
        sample: async (_, n, s, t, node) => {
          attempts.push(node.id);
          throw new TestError("failure");
        },
      }),
      TestError,
    );
    assert.deepEqual(attempts, expected);
  }
});
test("IP lookup failure does not suppress a working speed test", async () => {
  let clock = 0,
    latest;
  await runTest(
    fresh(),
    (s) => {
      latest = s;
    },
    {
      lookup: async () => ({}),
      now: () => clock,
      sample: async () => {
        clock += 400;
        return { elapsed: 400, bodyMs: 200 };
      },
    },
  );
  assert.equal(latest.stage, "done");
  assert.equal(latest.switched, false);
  assert.equal(latest.ip, "");
});
test("cancelling during a request cannot start failover", async () => {
  const ctrl = new AbortController();
  let calls = 0;
  await assert.rejects(
    runTest(ctrl.signal, noop, {
      lookup: meta,
      sample: async () => {
        calls++;
        ctrl.abort();
        throw new TestError("cancelled");
      },
    }),
    { name: "AbortError" },
  );
  assert.equal(calls, 1);
});

test("English names include all built-in nodes and a fallback for unknown airport codes", () => {
  for (const node of nodes) assert.doesNotMatch(serverName(node, true), /[^\x00-\xff·]/u);
  assert.equal(nodeLabel(nodes[0], "LAX", true), "Cloudflare · Los Angeles (LAX)");
  assert.equal(nodeLabel(nodes[0], "XYZ", true), "Cloudflare · XYZ");
  assert.match(nodeLabel(nodes[0], "", true), /Unknown location/);
});
