import { publicIP } from "./nodes.mjs";
import { payload, TestError } from "./meter.mjs";

// One TLS WebSocket per run. Never mix timing/byte counts from different endpoints.
export async function connectSpeed(node, signal, timeout = 4500) {
  signal.throwIfAborted();
  let socket;
  try {
    socket = new WebSocket(node.ws);
  } catch {
    throw new TestError("无法连接 Speedtest 节点");
  }
  socket.binaryType = "arraybuffer";
  let pending,
    closed = false;
  const unavailable = () => new TestError("Speedtest 节点连接中断");
  function close(reason = unavailable()) {
    if (closed) return;
    closed = true;
    signal.removeEventListener("abort", cancel);
    pending?.reject(reason);
    socket.onopen = socket.onmessage = socket.onerror = socket.onclose = null;
    socket.close();
  }
  const cancel = () => close(signal.reason);
  signal.addEventListener("abort", cancel, { once: true });
  socket.onclose = socket.onerror = () => close();
  socket.onmessage = ({ data }) => {
    try {
      if (!pending) throw unavailable();
      pending.receive(data);
    } catch (error) {
      close(error instanceof TestError ? error : unavailable());
    }
  };
  function exchange(send, receive, ms) {
    signal.throwIfAborted();
    if (closed || pending) throw unavailable();
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => close(new TestError("Speedtest 节点超时")), ms);
      const settle = (fn) => (value) => {
        clearTimeout(timer);
        pending = null;
        fn(value);
      };
      const finish = settle(resolve);
      pending = { receive: (data) => receive(data, finish), reject: settle(reject) };
      try {
        send();
      } catch {
        close();
      }
    });
  }
  const expect = (data, regex) => {
    const match = typeof data === "string" && data.length <= 512 && regex.exec(data.trim());
    if (!match) throw new TestError("Speedtest 节点响应异常");
    return match;
  };
  await exchange(
    () => {
      socket.onopen = () => {
        try {
          socket.send("HI");
        } catch {
          close();
        }
      };
    },
    (data, finish) => {
      expect(data, /^HELLO \d+\./);
      finish();
    },
    timeout,
  );

  const lookup = () =>
    exchange(
      () => socket.send("GETIP"),
      (data, finish) => {
        const addr = typeof data === "string" && /^YOURIP\s+(\S+)/.exec(data)?.[1];
        finish({ ip: publicIP(addr) });
      },
      3000,
    );

  function sample(kind, requested, ms = 10000) {
    const now = () => performance.now();
    if (kind === "ping") {
      const start = now();
      return exchange(
        () => socket.send("PING " + Date.now()),
        (data, finish) => {
          expect(data, /^PONG \d+$/);
          finish({ elapsed: now() - start, bytes: 0, bodyMs: 0 });
        },
        ms,
      );
    }
    // Pipeline small frames. An upload includes its command in the same binary
    // frame. Count only the exact number of bytes acknowledged by the server.
    const frameSize = 128 * 1024,
      bytes = Math.min(requested, 32 * frameSize);
    const upload = kind === "up";
    const sizes = [],
      frames = [];
    for (let left = bytes; left > 0; ) {
      // Keep even the last fragment large enough for its upload header.
      const length =
        left > frameSize && left - frameSize < 32 ? frameSize - 32 : Math.min(left, frameSize);
      sizes.push(length);
      if (upload) {
        const frame = payload(length);
        frame.set(new TextEncoder().encode("UPLOAD " + length + " "));
        frames.push(frame);
      } else frames.push("DOWNLOAD " + length);
      left -= length;
    }
    const start = now();
    let received = 0,
      first,
      ack = 0;
    return exchange(
      () => {
        for (const frame of frames) socket.send(frame);
      },
      (data, finish) => {
        if (upload) {
          const count = Number(expect(data, /^OK (\d+)(?: \d+)?$/)[1]);
          if (count !== sizes[ack++]) throw new TestError("上传确认字节数不符");
          received += count;
        } else {
          if (!(data instanceof ArrayBuffer) || !data.byteLength || received + data.byteLength > bytes)
            throw new TestError("下载数据大小异常");
          first ??= now();
          received += data.byteLength;
        }
        if (received === bytes) {
          const end = now();
          finish({ elapsed: end - start, bodyMs: upload ? 0 : end - first, bytes });
        }
      },
      ms,
    );
  }
  return { sample, lookup, close };
}
