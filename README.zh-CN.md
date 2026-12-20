# Seelen UI 顶栏网络测速

[English](README.md) · [下载安装文件](https://github.com/StarainX/seelen-internet-speed-test/releases/latest/download/speed-test.yml) · [反馈问题](https://github.com/StarainX/seelen-internet-speed-test/issues)

点击顶栏的仪表盘图标，即可查看下载、上传、延迟、抖动和测速节点看到的公网 IP。可以单独查询 IP 或比较节点延迟。打开面板不会自动测速。

![150% 缩放下的中英文面板，使用模拟数据和文档示例 IP](preview.png)

**测速不限总流量，高速网络可能消耗数 GB。** 点击「停止测速」、按 Esc 或关闭面板即可取消。

## 安装

适配 Windows 上的 Seelen UI **2.8.13**。以下两种方式选一种即可。

- 在 Seelen 社区搜索作者 starainx 的「网络测速」或 Internet Speed Test，安装小工具并启用。
- 从 [GitHub 发布页](https://github.com/StarainX/seelen-internet-speed-test/releases) 下载 `speed-test.yml`，放进 `%APPDATA%\com.seelen.seelen-ui\widgets\`，重启 Seelen UI。如有需要，在小工具完整列表里启用它。

如果没有看到仪表盘，右击顶栏，在添加模块菜单里勾选「网络测速」。面板跟随 Seelen 的语言设置，非中文环境使用英文。卸载时移除顶栏按钮和小工具。手动安装的用户可退出 Seelen，再删除自己复制的 YAML 文件。

## 选点

| 选项 | 顺序 |
| --- | --- |
| 中国大陆优先 | 中文默认。先尝试江苏昆山的昆山杜克大学，再尝试中国香港的中国移动宽带，然后使用 HTTPS 备用节点。 |
| Cloudflare 优先 | 英文默认。依次尝试 Cloudflare、洛杉矶 Clouvider、阿姆斯特丹 Sharktech。 |
| 低延迟优先 | 比较五个内置节点的响应时间，优先尝试延迟较低的可用节点，保留 HTTPS 备用节点。面板内一分钟内可复用比较结果。 |
| 指定节点 | 只对选定的节点测速或查询。失败时不会自动切换。 |

点击测速源旁的圆形箭头，会单独比较全部五个节点，连接预热后各测两次延迟。单独查询公网 IP 时跳过比较。低延迟模式有近期比较结果时优先使用，其他情况下从 Cloudflare 开始。VPN 和分流代理可能让不同节点看到不同的出口地址。

## 读懂结果

- 标准模式下载和上传各约 15 秒，快速模式各约 3 秒。连接、预热、最后一笔传输和切换节点可能延长总用时。
- 1 MB/s 等于 1000 KB/s 或 8 Mbps。下载和上传独立切换单位。累计用量只统计完成的测速数据，协议开销和中断传输可能让实际用量更高。
- 延迟取六次空闲往返时间的中位数。抖动取相邻往返时间差的绝对值平均数。
- 正式测速按总字节数和估算传输时间计算，每笔扣除的空闲延迟最多占该笔耗时的 80%，并保留下载正文的接收时间。结果可能与多连接测速工具不同。切换节点后会重新测量。

## 隐私和开发

组件直接连接[内置节点](src/nodes.mjs)。接收连接的服务商可看到出口 IP 和请求信息。上传使用内存中生成的随机数据。组件不上传用户文件，不保存测速结果和 IP 记录，也不向作者回传数据。社区版使用内置节点和实测延迟选点，无需外部程序，不读取 Speedtest.net 的出口推荐列表。节点可用性受网络和服务商策略影响。

项目独立开发，与 Seelen、Ookla 和节点运营商无隶属关系。使用 Node.js 24，在仓库根目录依次运行 `npm ci`、`npm test`、`npm run preview`。产物是 `dist/speed-test.yml`。在浏览器打开 `preview/index.html?lang=zh-CN` 可查看模拟界面。单独构建用 `npm run build`。

欢迎提交问题或改进。反馈时请附上 Seelen 版本、节点、测速模式和失败阶段，并遮住截图中的公网 IP。提交改动前请运行测试，检查两种语言和明暗模式。

项目遵循 [AGPL-3.0-only](LICENSE)，第三方许可见 [NOTICE](NOTICE)。
