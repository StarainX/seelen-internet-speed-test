import { test } from "node:test";
import assert from "node:assert/strict";
import { nodes } from "../src/nodes.mjs";
import { compareLatency } from "../src/directory.mjs";
import { connectSpeed } from "../src/socket.mjs";
import { runTest } from "../src/run.mjs";
import { TestError } from "../src/meter.mjs";

const fresh = () => new AbortController().signal;
const ks = nodes.find((n) => n.id === "ks"),
  hk = nodes.find((n) => n.id === "hk");
const cf = nodes[0];

test("only use the five bundled TLS endpoints", () => {
  assert.equal(nodes.length, 5);
  assert.equal(new Set(nodes.map((n) => n.id)).size, nodes.length);
  for (const n of nodes) {
    const url = new URL(n.ws || n.origin);
    assert.equal(url.protocol, n.ws ? "wss:" : "https:");
    assert.ok(!url.username && !url.password && !url.search && !url.hash);
  }
});
test("rank HTTP and WebSocket servers with warmup, no IP lookup or bandwidth test", async () => {
  const closed = [],
    pings = [];
  const result = await compareLatency(
    fresh(),
    [ks, hk, cf],
    async (node) => {
      if (node === hk) throw new TestError("offline");
      return {
        sample: async (kind) => {
          pings.push(kind);
          return { elapsed: 20 };
        },
        close: () => closed.push(node.id),
      };
    },
    async (kind, n, signal, timeout, node) => {
      assert.equal(node, cf);
      assert.equal(n, 32);
      pings.push(kind);
      return { elapsed: 12 };
    },
  );
  assert.deepEqual(closed, ["ks"]);
  assert.deepEqual(pings, Array(5).fill("ping"));
  assert.deepEqual(result, [
    { node: cf, ms: 12 },
    { node: ks, ms: 20 },
  ]);
});
test("cancel latency comparison even if a connection just opened", async () => {
  const ctrl = new AbortController();
  let closed = false;
  await assert.rejects(
    compareLatency(ctrl.signal, [ks], async () => {
      ctrl.abort();
      return {
        close() {
          closed = true;
        },
        sample: () => assert.fail("late ping"),
      };
    }),
    { name: "AbortError" },
  );
  assert.ok(closed);
});
test("without a ranking the lookup stays on the first successful HTTP server", async () => {
  let result;
  await runTest(fresh(), (s) => (result = s), {
    source: "nearby",
    ipOnly: true,
    rank: () => assert.fail("unwanted ranking"),
    lookup: async (n) => {
      assert.equal(n, cf);
      return { ip: "203.0.113.18" };
    },
  });
  assert.equal(result.ip, "203.0.113.18");
});
test("region priority wins over latency rankings and manual choices never switch", async () => {
  for (const [source, expected] of [
    ["china", [ks, hk]],
    ["nearby", [hk]],
    ["ks", [ks]],
    ["hk", [hk]],
  ]) {
    const calls = [],
      closed = [];
    let latest,
      clock = 0;
    const execution = runTest(
      fresh(),
      (s) => {
        latest = s;
      },
      {
        source,
        ranking: [{ node: hk, ms: 10 }],
        mode: "quick",
        now: () => clock,
        rank: () => assert.fail("reranked"),
        connect: async (node) => {
          calls.push(node);
          if (node.cc === "CN") throw new TestError("closed");
          return {
            lookup: async () => ({ ip: "203.0.113.18" }),
            close: () => closed.push(node),
            sample: async (kind, n) => {
              clock += 250;
              return { bytes: kind === "ping" ? 0 : n, elapsed: 250, bodyMs: 125 };
            },
          };
        },
      },
    );
    if (source === "ks") await assert.rejects(execution, /closed/);
    else {
      await execution;
      assert.equal(latest.stage, "done");
      assert.equal(latest.protocol, "WSS");
      assert.equal(latest.switched, source === "china");
      assert.deepEqual(closed, [expected.at(-1)]);
    }
    assert.deepEqual(calls, expected);
  }
});

test("IP only skips ranking, upload and download; no requests after stop", async () => {
  let n = 0,
    closed = 0,
    last;
  const ctrl = new AbortController();
  const connect = async () => {
    n++;
    return {
      lookup: async () => ({ ip: "203.0.113.18" }),
      close: () => closed++,
      sample: async () => assert.fail("unexpected sample"),
    };
  };
  await runTest(
    ctrl.signal,
    (s) => {
      last = s;
    },
    { source: "china", ipOnly: true, connect, rank: () => assert.fail("rank") },
  );
  assert.equal(last.ip, "203.0.113.18");
  assert.equal(n, 1);
  assert.equal(closed, 1);
  await assert.rejects(
    runTest(ctrl.signal, () => {}, {
      source: "china",
      connect: async () => {
        ctrl.abort();
        throw new TestError("closed");
      },
    }),
    { name: "AbortError" },
  );
});

function mockWs(t) {
  const state = { sent: [], closed: 0 };
  class Mock {
    constructor(url) {
      assert.equal(url, ks.ws);
      queueMicrotask(() => this.onopen?.());
    }
    close() {
      state.closed++;
    }
    send(data) {
      state.sent.push(data);
      let response;
      if (data === "HI") response = "HELLO 2.11";
      else if (data === "GETIP") response = "YOURIP 203.0.113.18";
      else if (state.ignore) return;
      else if (typeof data === "string" && data.startsWith("PING ")) response = "PONG 123\n";
      else if (typeof data === "string" && data.startsWith("DOWNLOAD "))
        response = new ArrayBuffer(Number(data.split(" ")[1]));
      else {
        const prefix = "UPLOAD " + data.length + " ";
        assert.equal(new TextDecoder().decode(data.slice(0, prefix.length)), prefix);
        response = "OK " + (state.invalid ? 1 : data.length) + " 125\n";
      }
      queueMicrotask(() => this.onmessage?.({ data: response }));
    }
  }
  const original = globalThis.WebSocket;
  globalThis.WebSocket = Mock;
  t.after(() => {
    globalThis.WebSocket = original;
  });
  return state;
}
test("persistent connection checks exact lengths, tiny final frames and upload ACK", async (t) => {
  const ws = mockWs(t),
    client = await connectSpeed(ks, fresh());
  assert.equal((await client.lookup()).ip, "203.0.113.18");
  assert.equal((await client.sample("ping", 32)).bytes, 0);
  for (const n of [32, 131073, 400000]) {
    assert.equal((await client.sample("up", n)).bytes, n);
    assert.equal((await client.sample("down", n)).bytes, n);
  }
  ws.invalid = true;
  await assert.rejects(client.sample("up", 32), /字节数/);
  client.close();
  assert.equal(ws.closed, 1);
});
test("cancellation and timeout close the socket", async (t) => {
  const ws = mockWs(t),
    ctrl = new AbortController(),
    client = await connectSpeed(ks, ctrl.signal);
  ws.ignore = true;
  const pending = client.sample("down", 32);
  ctrl.abort();
  await assert.rejects(pending, { name: "AbortError" });
  const other = await connectSpeed(ks, fresh());
  await assert.rejects(other.sample("ping", 32, 10), /超时/);
  assert.equal(ws.closed, 2);
});

test("lowest latency probes once and falls back on failure, with independent measurements", async () => {
  let calls = 0,
    clock = 0,
    last;
  const tried = [];
  await runTest(fresh(), (s) => (last = s), {
    source: "nearby",
    mode: "quick",
    now: () => clock,
    rank: async () => {
      calls++;
      return [{ node: ks, ms: 12 }];
    },
    connect: async (n) => {
      tried.push(n.id);
      throw new TestError("closed");
    },
    lookup: async (n) => {
      tried.push(n.id);
      return {};
    },
    sample: async () => {
      clock += 400;
      return { elapsed: 400, bodyMs: 200 };
    },
  });
  assert.equal(calls, 1);
  assert.deepEqual(tried, ["ks", "cf"]);
  assert.equal(last.switched, true);
  assert.equal(last.stage, "done");
});
