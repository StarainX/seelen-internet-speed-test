// Each run uses a single warmed connection where possible. Never send local data.
import { nodes, fetchOptions, publicIP } from "./nodes.mjs";
export const plans = {
  standard: { seconds: 15 },
  quick: { seconds: 3 },
};
const nPings = 6;
export class TestError extends Error {}

export function pingStats(times) {
  const sorted = times.slice().sort((a, b) => a - b);
  const mid = Math.floor(times.length / 2);
  const latency = (sorted[mid] + sorted[Math.floor((times.length - 1) / 2)]) / 2;
  const jitter =
    times.slice(1).reduce((sum, t, i) => sum + Math.abs(t - times[i]), 0) / (times.length - 1);
  return { latency, jitter };
}

export function payload(bytes) {
  const buffer = new Uint8Array(bytes);
  for (let i = 0; i < bytes; i += 65536) crypto.getRandomValues(buffer.subarray(i, i + 65536));
  return buffer;
}

export async function requestSample(kind, size, signal, timeout = 10000, node = nodes[0]) {
  signal.throwIfAborted();
  const upload = kind === "up";
  const request = upload
    ? { method: "POST", body: payload(size), headers: { "Content-Type": "text/plain" } }
    : { method: "GET" };
  const libreEmpty = node.libre && kind !== "down";
  const chunks = Math.ceil(size / 1048576);
  const expected = upload || libreEmpty ? 0 : node.libre ? chunks * 1048576 : size;
  const path = node.libre
    ? "/backend/" + (libreEmpty ? "empty.php?" : "garbage.php?ckSize=" + chunks + "&") + "cors=true&"
    : upload
      ? "/__up?"
      : "/__down?bytes=" + size + "&";
  const url = node.origin + path + "r=" + crypto.randomUUID();
  const ctrl = new AbortController();
  const onCancel = () => ctrl.abort();
  signal.addEventListener("abort", onCancel, { once: true });
  const timer = setTimeout(() => ctrl.abort(), timeout);
  try {
    const start = performance.now();
    const res = await fetch(url, { ...fetchOptions, ...request, signal: ctrl.signal });
    const headersAt = performance.now();
    if (res.status !== 200) throw new TestError("测速服务返回 HTTP " + res.status);
    if (upload || libreEmpty) {
      if (!node.libre && res.headers.get("cf-meta-upload-bytes") !== String(size))
        throw new TestError("上传数据未得到确认");
    } else if (!/^application\/octet-stream\b/i.test(res.headers.get("content-type") ?? "")) {
      throw new TestError("下载响应异常，请检查网络");
    }
    // Count every received byte before taking the end timestamp, including streamed bodies.
    const reader = res.body?.getReader();
    let received = 0;
    if (reader) {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        received += value.byteLength;
        if (received > expected) throw new TestError("测速响应大小异常");
      }
    }
    const end = performance.now();
    if (received !== expected) throw new TestError("下载数据不完整");
    return {
      elapsed: end - start,
      bodyMs: upload ? 0 : end - headersAt,
      bytes: upload ? size : received,
      ip: node.libre ? "" : publicIP(res.headers.get("cf-meta-ip")),
      colo: node.libre ? "" : res.headers.get("cf-meta-colo"),
    };
  } catch (error) {
    signal.throwIfAborted();
    if (ctrl.signal.aborted) throw new TestError("请求超时，请重试");
    if (error instanceof TestError) throw error;
    throw new TestError("无法连接测速节点，请重试");
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", onCancel);
    ctrl.abort();
  }
}

export async function measure(
  signal,
  update,
  { mode = "standard", sample = requestSample, now = () => performance.now() } = {},
) {
  const windowMs = plans[mode].seconds * 1000;
  const stats = { bytes: 0 };
  function emit(stage, percent, remainingMs) {
    signal.throwIfAborted();
    update({ ...stats, stage, percent, remainingMs });
  }
  emit("ping", 0);
  const warmup = await sample("ping", 32, signal); // discard connection setup
  stats.bytes += warmup.bytes ?? 32;
  const times = [];
  for (let i = 1; i <= nPings; i++) {
    signal.throwIfAborted();
    const { elapsed, bytes } = await sample("ping", 32, signal);
    stats.bytes += bytes ?? 32;
    times.push(elapsed);
    if (i > 1) Object.assign(stats, pingStats(times));
    emit("ping", i * 2);
  }
  // Correct for one idle round trip, conservatively using the lower quartile.
  // Never discount actual download body time or more than 80% of elapsed time.
  const baseline = times.slice().sort((a, b) => a - b)[1];
  const transferMs = ({ elapsed, bodyMs }) => Math.max(elapsed - baseline, elapsed * 0.2, bodyMs, 1);
  for (const direction of ["down", "up"]) {
    const start = direction === "down" ? 12 : 56;
    emit(direction, start);
    signal.throwIfAborted();
    // Count the sizing request in the traffic display, not in the speed estimate.
    const probeSize = 64_000;
    const probe = await sample(direction, probeSize, signal);
    stats.bytes += probe.bytes ?? probeSize;
    let rate = (probe.bytes ?? probeSize) / transferMs(probe); // bytes per millisecond
    // Bound individual HTTP bodies for responsive cancellation and memory use.
    // There is no cumulative byte or request limit, and no gap between requests.
    const chunkSize = direction === "down" ? 25_000_000 : 10_000_000;
    const began = now();
    let bytes = 0,
      duration = 0,
      remaining = windowMs;
    emit(direction, start, remaining);
    while (remaining > 0) {
      signal.throwIfAborted();
      // Aim for sub-second updates. Shrink the final request near the deadline.
      const targetMs = Math.max(40, Math.min(800, remaining) - baseline);
      const size = Math.min(chunkSize, Math.max(4000, Math.round(rate * targetMs)));
      const result = await sample(direction, size, signal);
      const ms = transferMs(result);
      const transferred = result.bytes ?? size;
      stats.bytes += transferred;
      bytes += transferred;
      duration += ms;
      rate = transferred / ms;
      stats[direction] = (bytes * 8) / (duration * 1000);
      remaining = Math.max(0, windowMs - (now() - began));
      emit(direction, Math.min(99, start + 44 * (1 - remaining / windowMs)), remaining);
    }
  }
  emit("done", 100);
  return stats;
}
