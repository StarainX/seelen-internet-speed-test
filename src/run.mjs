import { lookupInfo, nodeLabel, nodes } from "./nodes.mjs";
import { measure, requestSample, TestError } from "./meter.mjs";
import { mainland, hk, http, compareLatency } from "./directory.mjs";
import { connectSpeed } from "./socket.mjs";

// Groups are strictly ordered. Never let a faster overseas ping beat mainland priority.
export async function runTest(
  signal,
  update,
  {
    source = "auto",
    mode = "standard",
    ipOnly = false,
    english = false,
    ranking,
    connect = connectSpeed,
    rank = compareLatency,
    sample = requestSample,
    lookup = lookupInfo,
    now,
  } = {},
) {
  const fixed = nodes.find((n) => n.id === source);
  let candidates;
  if (fixed) candidates = [fixed];
  else if (source === "china") candidates = [...mainland, ...hk, ...http];
  else if (source === "auto") candidates = http;
  else if (source === "nearby") {
    // A standalone IP lookup never probes all servers.
    if (!ipOnly && !ranking?.length) {
      update({ stage: "rank", bytes: 0, percent: 0 });
      ranking = await rank(signal, nodes, connect, sample);
    }
    const best = ranking?.map((r) => r.node) || [];
    candidates = [...best, ...http.filter((n) => !best.includes(n))];
  }
  if (!candidates) throw new TestError("请选择可用的测速节点");
  let total = 0,
    attempts = 0;
  for (const node of candidates) {
    signal.throwIfAborted();
    const switched = attempts++ > 0;
    let ip = "",
      colo = "",
      client;
    const emit = (state) => {
      signal.throwIfAborted();
      update({
        ...state,
        bytes: total,
        ip,
        node: nodeLabel(node, colo, english),
        switched,
        protocol: node.ws ? "WSS" : "HTTPS",
      });
    };
    const read = async (kind, size, timeout = 10000) => {
      signal.throwIfAborted();
      const result = client
        ? await client.sample(kind, size, timeout)
        : await sample(kind, size, signal, timeout, node);
      signal.throwIfAborted();
      if (result.ip) ip = result.ip;
      if (result.colo) colo = result.colo;
      total += result.bytes ?? size;
      return result;
    };
    try {
      emit({ stage: switched ? "switch" : "connect", percent: 0 });
      if (node.ws) client = await connect(node, signal);
      signal.throwIfAborted();
      const info = client ? await client.lookup() : await lookup(node, signal);
      signal.throwIfAborted();
      ip = info.ip || "";
      colo = info.colo || "";
      if (ipOnly) {
        if (!ip && !node.libre && !node.ws) await read("ping", 32, 4500);
        if (!ip) throw new TestError("节点未返回公网 IP");
        emit({ stage: "ip", percent: 100 });
        return;
      }
      emit({ stage: "verify", percent: 0 });
      await read("up", 32, 5000);
      await measure(signal, emit, {
        mode,
        now,
        sample: (kind, size) => read(kind, size, kind === "ping" ? 5000 : 10000),
      });
      return;
    } catch (error) {
      signal.throwIfAborted();
      if (!(error instanceof TestError) || fixed) throw error;
    } finally {
      client?.close();
    }
  }
  throw new TestError(ipOnly ? "未能查询公网 IP，请重试" : "所有节点均未完成测速，请重试");
}
