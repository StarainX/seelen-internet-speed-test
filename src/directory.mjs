import { nodes } from "./nodes.mjs";
import { connectSpeed } from "./socket.mjs";
import { requestSample } from "./meter.mjs";

// Keep a short, auditable list. No third-party code, server lists or redirects.
export const mainland = nodes.filter((n) => n.cc === "CN");
export const hk = nodes.filter((n) => n.cc === "HK");
export const http = nodes.filter((n) => !n.ws);

export async function compareLatency(
  signal,
  candidates = nodes,
  connect = connectSpeed,
  sample = requestSample,
) {
  signal.throwIfAborted();
  const results = await Promise.all(
    candidates.map(async (node) => {
      let client;
      try {
        if (node.ws) client = await connect(node, signal, 3500);
        const ping = () =>
          client ? client.sample("ping", 32, 2000) : sample("ping", 32, signal, 3500, node);
        if (!client) await ping(); // Warm TLS before timing, just like the WebSocket handshake.
        signal.throwIfAborted();
        const a = await ping();
        signal.throwIfAborted();
        const b = await ping();
        return { node, ms: (a.elapsed + b.elapsed) / 2 };
      } catch {
        signal.throwIfAborted();
        return { node, ms: Infinity };
      } finally {
        client?.close();
      }
    }),
  );
  signal.throwIfAborted();
  return results.filter((item) => Number.isFinite(item.ms)).sort((a, b) => a.ms - b.ms);
}
