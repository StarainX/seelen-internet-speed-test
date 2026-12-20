import { mount } from "../src/ui.mjs";
import { TestError } from "../src/meter.mjs";
import { runTest } from "../src/run.mjs";
import { nodes } from "../src/nodes.mjs";

// This test fixture is bundled separately and never installed.
const mode = location.hash.slice(1);
const events = (window.samples = []);
let pingIndex = 0,
  clock = 0;
const mock = async (kind, size, signal, timeout, node) => {
  events.push([kind, size, node.id]);
  const rtt = kind === "ping" ? [18, 19, 21, 18, 20, 19, 20][pingIndex++ % 7] : 19;
  const bodyMs = kind === "ping" ? 0 : (size * 8) / (kind === "down" ? 276400 : 4200);
  await new Promise((resolve) =>
    setTimeout(resolve, mode === "realtime" ? rtt + bodyMs : mode === "slow" ? 350 : 35),
  );
  signal.throwIfAborted();
  if ((mode === "fail" && kind === "up") || (mode === "switch" && ["ks", "cf"].includes(node.id)))
    throw new TestError("请求超时，请重试");
  clock += rtt + bodyMs;
  return { elapsed: rtt + bodyMs, bodyMs };
};
const fakeIP = (node) => ({
  ip:
    mode === "ipv6"
      ? "2001:db8:1234:5678:abcd:ef12:9876:dcba"
      : node.libre
        ? "198.51.100.25"
        : "203.0.113.18",
  colo: "LAX",
});
const adapter = mount({
  hide: () => (document.body.hidden = true),
  locale: new URLSearchParams(location.search).get("lang") || navigator.language,
  rank: async () => nodes.map((node, i) => ({ node, ms: 19 + i * 7 })),
  run: (signal, update, options) =>
    runTest(signal, update, {
      ...options,
      sample: mock,
      lookup: async (node) => fakeIP(node),
      connect: async (node) => ({
        lookup: async () => fakeIP(node),
        close: () => {},
        sample: (k, n, t) => mock(k, n, signal, t, node),
      }),
      ...(location.hash === "#realtime" ? {} : { now: () => clock }),
    }),
});
window.hidePanel = adapter.stop;
