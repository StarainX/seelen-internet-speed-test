# Internet Speed Test for Seelen UI

[简体中文](README.zh-CN.md) · [Download the widget](https://github.com/StarainX/seelen-internet-speed-test/releases/latest/download/speed-test.yml) · [Report a problem](https://github.com/StarainX/seelen-internet-speed-test/issues)

Click the gauge on the Seelen UI toolbar to measure your connection. The panel shows download and upload rates, latency, jitter, and the public IP reported by the test server. You can look up just the IP or compare response times without starting a bandwidth test.

![English dark theme and Chinese light theme at 150% scaling. Both show simulated results and a documentation IP address.](preview.png)

**Data use is uncapped.** A fast connection can transfer several GB. The widget stays idle until you click a network action. Press **Esc**, close the panel, or click **Stop test** to cancel.

## Install on Windows

The target is Seelen UI **2.8.13**. Use one installation method to avoid duplicate buttons.

- **Seelen community** — Find *Internet Speed Test* by *starainx* in Resources, install the widget, and choose **Enable**.
- **GitHub** — Download `speed-test.yml` from [Releases](https://github.com/StarainX/seelen-internet-speed-test/releases). Save it under `%APPDATA%\com.seelen.seelen-ui\widgets\` and restart Seelen UI. Enable the widget in the full widget list if necessary.

If the gauge is missing, open the toolbar context menu and add **Internet Speed Test**. The panel follows Seelen’s language, with English as the fallback. To uninstall, remove the button and the widget. For a manual installation, also remove the YAML you copied while Seelen is closed.

## Pick a server

| Selection | What happens |
| --- | --- |
| Cloudflare first | Tries Cloudflare, then Clouvider in Los Angeles and Sharktech in Amsterdam. The default for English. |
| Mainland China first | Tries Duke Kunshan University and CMHK Broadband in Hong Kong before the HTTPS servers. The default for Chinese. |
| Lowest latency | Compares the five built-in servers, tries responsive ones in order, and retains HTTPS fallbacks. The comparison can be reused for 60 seconds while the panel stays open. |
| A named server | Tests only that endpoint. A failure never switches to another server. |

The circular arrow always compares all five servers, even with a manual selection. Each comparison uses two timed probes per server after connection setup. **Look up** skips the comparison. In lowest-latency mode it uses a fresh ranking if available, otherwise the HTTPS list. A VPN or split routing can change the address and the route seen by each service.

## Interpret a test

- **Standard** samples each direction for about 15 seconds. **Quick** uses about 3 seconds each. Connection setup, warm-up, the last request and retries can add time.
- **1 MB/s = 1,000 KB/s = 8 Mbps**. Each direction switches independently below 1 MB/s. The data counter covers completed test payloads. Network overhead and interrupted transfers can make actual usage higher.
- Latency is the median of six idle round trips. Jitter is the mean absolute difference between consecutive round trips.
- After a sizing probe, each direction divides transferred bytes by estimated transfer time. Per-request idle latency correction is limited to 80% of elapsed time and never discounts download body time. The estimate can differ from multi-stream tools. After failover a new measurement starts from scratch.

## Privacy and source

The widget needs no companion executable, account or background service. A test contacts the selected servers directly over HTTPS or WSS. Servers see the source IP and may log requests under their own policies. Uploads contain random bytes generated in memory. No files, results or addresses are sent to the author. The widget writes no IP or result history. Endpoints are listed in [src/nodes.mjs](src/nodes.mjs). Availability and network policy vary by location.

This is an independent project. No affiliation with Seelen, Ookla or the network operators is implied. This release uses a built-in list and measured latency. It does not fetch recommendations from Speedtest.net or run a local discovery helper.

## Build and contribute

Use Node.js 24 with npm. Run these commands from the repository root.

```sh
npm ci
npm test
npm run preview
```

The build produces `dist/speed-test.yml`. Open `preview/index.html?lang=en` or use `?lang=zh-CN` for a simulated panel. Tests and the preview use synthetic data. A normal build only needs `npm run build` after installing dependencies.

For changes, run the tests and check both languages with light and dark system themes. In an issue include the app version, server, mode and failing stage. Redact your IP address in any screenshot.

Licensed under [AGPL-3.0-only](LICENSE). See [NOTICE](NOTICE) for bundled libraries and attribution.
