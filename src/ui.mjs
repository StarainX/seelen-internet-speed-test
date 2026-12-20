import { plans, TestError } from "./meter.mjs";
import { serverName, nodes } from "./nodes.mjs";
import { compareLatency } from "./directory.mjs";
import { localize, translate } from "./i18n.mjs";
import { runTest } from "./run.mjs";

export function formatRate(mbps) {
  if (!Number.isFinite(mbps)) return { text: "—", unit: "MB/s" };
  const small = mbps < 8;
  const speed = mbps * (small ? 125 : 1 / 8);
  const value = small ? Math.min(999.9, speed) : speed;
  const text =
    value > 0 && value < 0.01 ? "<0.01" : value.toFixed(value >= 1000 ? 0 : value >= 100 ? 1 : 2);
  return { text, unit: small ? "KB/s" : "MB/s" };
}

export function formatAmount(bytes) {
  if (bytes >= 1e9) return (bytes / 1e9).toFixed(2) + " GB";
  if (bytes >= 1e6) return (bytes / 1e6).toFixed(1) + " MB";
  return Math.round(bytes / 1000) + " KB";
}

export function mount({ hide, run = runTest, rank = compareLatency, locale = navigator.language }) {
  const $ = (id) => document.getElementById(id);
  const english = !/^zh(?:-|$)/i.test(locale);
  const t = (key) => translate(key, english);
  localize($("root"), english);
  const titles = {
    rank: "比较节点响应时间",
    connect: "查询节点信息",
    switch: "节点不可用，正在切换",
    verify: "检查节点连接",
    ping: "测量延迟和抖动",
    down: "测试下载速度",
    up: "测试上传速度",
  };
  let active = null,
    ranking = [],
    rankedAt = 0;
  const fresh = () => (ranking.length && Date.now() - rankedAt < 60000 ? ranking : undefined);
  const source = $("source");
  function populate() {
    const selected = source.value;
    source.querySelector("optgroup")?.remove();
    const group = document.createElement("optgroup");
    group.label = t("内置节点");
    const results = new Map(ranking.map((r) => [r.node.id, r.ms]));
    const sorted = nodes
      .slice()
      .sort((a, b) => (results.get(a.id) ?? Infinity) - (results.get(b.id) ?? Infinity));
    for (const n of sorted) {
      const ms = results.get(n.id);
      const prefix = rankedAt ? (ms === undefined ? t("无响应") : Math.round(ms) + " ms") + " · " : "";
      group.append(new Option(prefix + serverName(n, english), n.id));
    }
    source.add(group);
    source.value = selected;
    source.title = source.selectedOptions[0]?.text || "";
  }
  source.value = english ? "auto" : "china";
  populate();
  async function compare(signal) {
    const result = await rank(signal);
    signal.throwIfAborted();
    ranking = result;
    rankedAt = Date.now();
    populate();
    return result;
  }
  const selected = () => $("modes").querySelector("input:checked").value;

  function render(state = {}) {
    const source = $("source").value;
    const fixed = nodes.find((n) => n.id === source);
    $("node").textContent = state.node || (fixed ? serverName(fixed, english) : t("测速时获取"));
    $("node").title = $("node").textContent;
    $("ip").textContent =
      state.ip ||
      (state.stage && !["connect", "switch", "rank", "directory"].includes(state.stage)
        ? t("未获取")
        : "—");
    $("ip").classList.toggle("long", (state.ip?.length || 0) > 21);
    $("route").textContent = t(
      state.switched
        ? "已切换备用节点"
        : fixed
          ? "手动选择"
          : source === "china"
            ? "大陆优先"
            : source === "nearby"
              ? "低延迟优先"
              : "自动切换",
    );
    $("protocol").textContent =
      state.protocol ||
      (source === "nearby" ? "Auto" : (fixed ? fixed.ws : source === "china") ? "WSS" : "HTTPS");
    for (const key of ["down", "up", "latency", "jitter"]) {
      const v = state[key];
      const blank = !Number.isFinite(v);
      $(key).toggleAttribute("data-blank", blank);
      if (key === "up" || key === "down") {
        const { text, unit } = formatRate(v);
        $(key).textContent = text;
        $(key + "Unit").textContent = unit;
      } else {
        $(key).textContent = blank ? "—" : v.toFixed(v >= 1000 ? 0 : v < 10 ? 2 : 1);
      }
    }
    $("action").style.setProperty("--progress", (state.percent || 0) + "%");
    $("amount").textContent = state.bytes >= 1000 ? "·  " + formatAmount(state.bytes) : "";
    if (titles[state.stage]) {
      const seconds = Math.ceil(state.remainingMs / 1000);
      const message =
        t(titles[state.stage]) +
        (seconds > 0 ? (english ? " · " + seconds + " s left" : " · 剩余约 " + seconds + " 秒") : "…");
      if ($("status").textContent !== message) $("status").textContent = message;
    }
  }
  function action(text, running) {
    $("actionText").textContent = t(text);
    $("modes").disabled = running;
    $("lookup").disabled = running;
    $("refresh").disabled = running;
    $("source").disabled = running;
    $("action").classList.toggle("running", running);
    $("symbol").setAttribute("d", running ? "M3 3h10v10H3z" : "M4 2.5v11L13 8z");
  }
  function stop() {
    if (!active) return;
    active.abort();
    active = null;
    render();
    $("status").textContent = t("已停止");
    action("重新测速", false);
  }
  async function start(ipOnly = false, refresh = false) {
    if (active) return;
    const ctrl = (active = new AbortController());
    let stage = "ping",
      latest = {};
    render();
    $("status").removeAttribute("data-error");
    action(ipOnly || refresh ? "取消查询" : "停止测速", true);
    try {
      if (navigator.onLine === false) throw new TestError("网络未连接，请联网后重试");
      const source = $("source").value;
      if (refresh) {
        render({ stage: "rank" });
        await compare(ctrl.signal);
        if (ctrl !== active) return;
        if (!ranking.length) throw new TestError("未检测到可用节点，请重试");
        const { ms } = ranking[0];
        render();
        $("status").textContent = english
          ? ranking.length + "/" + nodes.length + " online · Fastest " + Math.round(ms) + " ms"
          : ranking.length + "/" + nodes.length + " 个可用 · 最低延迟 " + Math.round(ms) + " ms";
        return;
      }
      await run(
        ctrl.signal,
        (state) => {
          if (ctrl !== active) return;
          stage = state.stage;
          latest = state;
          render(state);
        },
        {
          mode: selected(),
          source,
          ipOnly,
          english,
          ranking: source === "nearby" ? fresh() : undefined,
          rank: compare,
        },
      );
      if (active !== ctrl) return;
      $("status").textContent = ipOnly
        ? t("已获取当前节点看到的出口 IP")
        : t("测速完成") +
          " · " +
          new Date().toLocaleTimeString(english ? "en-GB" : "zh-CN", { hour12: false });
    } catch (error) {
      if (active !== ctrl) return;
      // Retain only phases that completed, never a failed partial rate.
      render(stage === "ping" || stage === "rank" ? {} : { ...latest, [stage]: undefined });
      $("status").setAttribute("data-error", "");
      $("status").textContent =
        (stage === "up" ? t("上传失败") + " · " : "") +
        t(error instanceof TestError ? error.message : "测试失败，请重试");
    } finally {
      if (active === ctrl) {
        active = null;
        action(ipOnly || refresh ? "开始测速" : "重新测速", false);
      }
    }
  }
  function close() {
    stop();
    hide();
  }
  $("close").addEventListener("click", close);
  $("lookup").addEventListener("click", () => start(true));
  $("refresh").addEventListener("click", () => start(false, true));
  $("action").addEventListener("click", () => (active ? stop() : start()));
  window.addEventListener("keydown", (e) => {
    if (e.key === "Escape") close();
  });
  window.addEventListener("pagehide", stop);
  function reset() {
    if (active) return;
    $("source").title = $("source").selectedOptions[0]?.text || "";
    const plan = plans[selected()];
    render();
    $("status").removeAttribute("data-error");
    $("status").textContent = english
      ? "About " + 2 * plan.seconds + " s · Uncapped, may use several GB"
      : "约 " + 2 * plan.seconds + " 秒 · 不限总流量，可能消耗数 GB";
    action("开始测速", false);
  }
  $("modes").addEventListener("change", reset);
  $("source").addEventListener("change", reset);
  reset();
  return { stop };
}
