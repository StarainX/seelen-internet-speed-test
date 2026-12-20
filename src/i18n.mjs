const englishText = {
  网络测速: "Internet Speed Test",
  关闭: "Close",
  "关闭 (Esc)": "Close (Esc)",
  测速源: "Source",
  当前节点: "Server",
  "公网 IP": "Public IP",
  查询: "Look up",
  "自动 · 中国大陆优先": "Mainland China first",
  "自动 · 低延迟优先": "Lowest latency",
  "自动 · Cloudflare 优先": "Cloudflare first",
  比较节点延迟: "Compare servers",
  "比较内置节点的延迟，不进行带宽测速": "Compare response times without running a bandwidth test",
  测速节点看到的网络出口地址: "Address seen by the selected server",
  "查询公网 IP": "Look up public IP",
  "只查询公网 IP 和节点位置": "Check only the public IP and server",
  下载: "Download",
  上传: "Upload",
  延迟: "Latency",
  抖动: "Jitter",
  空闲时往返当前节点的延迟中位数: "Median idle round-trip time",
  相邻两次延迟差值的绝对值平均数: "Mean absolute difference between consecutive pings",
  测速模式: "Test duration",
  "标准 · 15 秒/项": "Standard · 15 s each",
  "快速 · 3 秒/项": "Quick · 3 s each",
  测速时获取: "Selected at start",
  未获取: "Unavailable",
  已切换备用节点: "Fallback server",
  手动选择: "Manual",
  大陆优先: "Mainland China first",
  低延迟优先: "Lowest latency",
  自动切换: "Automatic",
  比较节点响应时间: "Comparing servers",
  查询节点信息: "Checking server",
  "节点不可用，正在切换": "Trying another server",
  检查节点连接: "Verifying connection",
  测量延迟和抖动: "Measuring latency and jitter",
  测试下载速度: "Testing download",
  测试上传速度: "Testing upload",
  已停止: "Stopped",
  重新测速: "Test again",
  开始测速: "Start test",
  取消查询: "Cancel",
  停止测速: "Stop test",
  "网络未连接，请联网后重试": "Offline. Reconnect and try again.",
  "已获取当前节点看到的出口 IP": "Public IP as seen by this server",
  测速完成: "Completed",
  "测试失败，请重试": "Test failed. Try again.",
  上传失败: "Upload failed",
  "测速服务返回 HTTP": "Server returned HTTP",
  上传数据未得到确认: "Upload was not acknowledged",
  "下载响应异常，请检查网络": "Check your connection and try again.",
  测速响应大小异常: "Unexpected response size",
  下载数据不完整: "Incomplete download",
  "请求超时，请重试": "Request timed out. Try again.",
  "无法连接测速节点，请重试": "Cannot reach the server.",
  请选择可用的测速节点: "Select a server.",
  "节点未返回公网 IP": "No IP returned",
  "未能查询公网 IP，请重试": "IP lookup failed. Try again.",
  "所有节点均未完成测速，请重试": "All servers failed. Try again.",
  "无法连接 Speedtest 节点": "Connection failed",
  "Speedtest 节点连接中断": "Connection lost",
  "Speedtest 节点超时": "Server timed out",
  "Speedtest 节点响应异常": "Unexpected response",
  上传确认字节数不符: "Upload size mismatch",
  下载数据大小异常: "Download size mismatch",
  "未检测到可用节点，请重试": "No servers responded. Try again.",
  内置节点: "Built-in servers",
  无响应: "No response",
};

export function translate(text, english) {
  if (!english) return text;
  if (/^测速服务返回 HTTP \d+$/.test(text)) return "Server returned HTTP " + text.split(" ").pop();
  return englishText[text] || text;
}
export function localize(root, english) {
  root.lang = english ? "en" : "zh-CN";
  if (!english) return;
  for (const el of root.querySelectorAll("*")) {
    for (const attr of ["title", "aria-label"]) {
      if (el.hasAttribute(attr)) el.setAttribute(attr, translate(el.getAttribute(attr), true));
    }
    for (const node of el.childNodes) {
      if (node.nodeType === 3 && node.textContent.trim())
        node.textContent = translate(node.textContent.trim(), true);
    }
  }
}
