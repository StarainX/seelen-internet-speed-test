// Only these origins are used. No remote server directory or arbitrary URLs.
export const nodes = [
  { id: "cf", name: "Cloudflare", city: "自动分配", origin: "https://speed.cloudflare.com" },
  {
    id: "la",
    name: "Clouvider",
    city: "洛杉矶",
    origin: "https://la.speedtest.clouvider.net",
    libre: true,
  },
  {
    id: "ams",
    name: "Sharktech",
    city: "阿姆斯特丹",
    origin: "https://amsspeed.sharktech.net",
    libre: true,
  },
  {
    id: "ks",
    name: "昆山杜克大学",
    city: "江苏昆山",
    cc: "CN",
    ws: "wss://speedtest.dukekunshan.edu.cn:8080/ws",
  },
  {
    id: "hk",
    name: "中国移动宽带",
    city: "中国香港",
    cc: "HK",
    ws: "wss://speedtestbb.hk.chinamobile.com:8080/ws",
  },
];
const cities = {
  LAX: "洛杉矶",
  SJC: "圣何塞",
  SFO: "旧金山",
  SEA: "西雅图",
  PDX: "波特兰",
  PHX: "菲尼克斯",
  LAS: "拉斯维加斯",
  DEN: "丹佛",
  DFW: "达拉斯",
  ORD: "芝加哥",
  ATL: "亚特兰大",
  MIA: "迈阿密",
  EWR: "纽瓦克",
  JFK: "纽约",
  IAD: "阿什本",
  BOS: "波士顿",
  YVR: "温哥华",
  YYZ: "多伦多",
  HKG: "香港",
  TPE: "台北",
  KHH: "高雄",
  NRT: "东京",
  HND: "东京",
  KIX: "大阪",
  FUK: "福冈",
  ICN: "首尔",
  SIN: "新加坡",
  KUL: "吉隆坡",
  BKK: "曼谷",
  MNL: "马尼拉",
  SGN: "胡志明市",
  HAN: "河内",
  CGK: "雅加达",
  BOM: "孟买",
  DEL: "新德里",
  SYD: "悉尼",
  MEL: "墨尔本",
  AKL: "奥克兰",
  AMS: "阿姆斯特丹",
  FRA: "法兰克福",
  CDG: "巴黎",
  LHR: "伦敦",
  MAN: "曼彻斯特",
  DUB: "都柏林",
  ZRH: "苏黎世",
  WAW: "华沙",
  MAD: "马德里",
  MXP: "米兰",
  ARN: "斯德哥尔摩",
  HEL: "赫尔辛基",
  IST: "伊斯坦布尔",
  DXB: "迪拜",
  GRU: "圣保罗",
  JNB: "约翰内斯堡",
};

const englishLabels = {
  cf: "Cloudflare · Automatic",
  la: "Clouvider · Los Angeles",
  ams: "Sharktech · Amsterdam",
  ks: "Kunshan · Duke Kunshan University",
  hk: "Hong Kong · CMHK Broadband",
};
export function serverName(node, english = false) {
  if (english) return englishLabels[node.id];
  return node.ws ? node.city + " · " + node.name : node.name + " · " + node.city;
}
const locations = {
  LAX: "Los Angeles",
  SJC: "San Jose",
  SFO: "San Francisco",
  SEA: "Seattle",
  JFK: "New York",
  IAD: "Ashburn",
  HKG: "Hong Kong",
  TPE: "Taipei",
  NRT: "Tokyo",
  SIN: "Singapore",
  AMS: "Amsterdam",
  FRA: "Frankfurt",
  LHR: "London",
  CDG: "Paris",
  SYD: "Sydney",
  ICN: "Seoul",
};
export function nodeLabel(node, colo, english = false) {
  if (node.ws || node.libre) return serverName(node, english);
  const names = english ? locations : cities;
  const code = /^[A-Z]{3}$/.test(colo || "") ? colo : "";
  return (
    node.name +
    " · " +
    (code
      ? names[code]
        ? names[code] + " (" + code + ")"
        : code
      : english
        ? "Unknown location"
        : "位置未知")
  );
}

export function publicIP(input) {
  if (typeof input !== "string") return "";
  const value = input.trim();
  if (/^\d{1,3}(\.\d{1,3}){3}$/.test(value)) {
    const parts = value.split(".").map(Number),
      [a, b] = parts;
    if (
      parts.some((n) => n > 255) ||
      parts.join(".") !== value ||
      a === 0 ||
      a === 10 ||
      a === 127 ||
      a >= 224 ||
      (a === 169 && b === 254) ||
      (a === 172 && b >= 16 && b < 32) ||
      (a === 192 && b === 168) ||
      (a === 100 && b >= 64 && b < 128)
    )
      return "";
    return value;
  }
  if (value.length > 45 || !value.includes(":") || !/^[\da-f:.]+$/i.test(value)) return "";
  try {
    const addr = new URL("https://[" + value + "]/").hostname.slice(1, -1);
    if (addr.startsWith("::ffff:")) {
      const words = addr
        .slice(7)
        .split(":")
        .map((w) => parseInt(w, 16));
      return publicIP(words.flatMap((n) => [n >> 8, n & 255]).join("."));
    }
    return /^[23][\da-f]{3}:/i.test(addr) ? addr : "";
  } catch {
    return "";
  }
}

export const fetchOptions = {
  mode: "cors",
  credentials: "omit",
  redirect: "error",
  cache: "no-store",
  referrerPolicy: "no-referrer",
};

export async function lookupInfo(node, signal) {
  signal.throwIfAborted();
  if (node.ws) throw new TypeError("Use a Speedtest connection");
  const ctrl = new AbortController();
  const cancel = () => ctrl.abort();
  const timer = setTimeout(cancel, 4000);
  signal.addEventListener("abort", cancel, { once: true });
  try {
    // Do not request ISP lookup. Only ask the current node about its own connection.
    const path = node.libre ? "/backend/getIP.php?cors=true&" : "/cdn-cgi/trace?";
    const res = await fetch(node.origin + path + "r=" + crypto.randomUUID(), {
      ...fetchOptions,
      signal: ctrl.signal,
    });
    if (res.status !== 200) return {};
    const text = await res.text();
    if (text.length > 8192) return {};
    if (node.libre) return { ip: publicIP(JSON.parse(text).processedString) };
    return { ip: publicIP(/^ip=(\S+)/m.exec(text)?.[1]), colo: /^colo=([A-Z]{3})\s*$/m.exec(text)?.[1] };
  } catch {
    signal.throwIfAborted();
    return {};
  } finally {
    clearTimeout(timer);
    signal.removeEventListener("abort", cancel);
    ctrl.abort();
  }
}
