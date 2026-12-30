# Gemini 自动允许（Gemini Auto Allow）

一个只在**你指定的 Gemini 对话**里生效的 Chrome 扩展（Manifest V3）：遇到 Gemini 的确认弹窗时自动点击「允许」，并带有**定时监控、额度上限自动停止、本地控制台**。

默认关闭，不会在后台偷偷工作；只有你在控制台点击「开始监控」后才会运行。与 Google 官方无关。

> A Chrome extension that automatically clicks **Allow** on Gemini confirmation dialogs for selected conversations only — with scheduling, a quota guard, and a local dashboard. It stays off until you explicitly start it.

---

## 功能特性

- **只盯白名单对话**：按对话地址（`/app/<id>`）匹配，其他 Gemini 对话完全不碰。
- **按结构识别确认框**：确认卡片里必须同时存在可用的「不允许 / 取消」和「允许 / 继续」才会点击；不依赖某一句固定的提示语。
- **多个允许选项时点最后一个**：支持 Google Drive、Google Docs 等权限卡片里的 `Don't allow / Allow once / Allow for this chat`，自动选择最后一个允许选项（如「Allow for this chat」「在此对话中允许」）。
- **兼容多种结构与文案**：支持原生 `button`、`role="button"`、`gem-button`、Material 的 `mat-button` 等组件；兼容中英文常见允许文案（如「允许一次」「始终允许」「在此对话中允许」「Allow once」「Allow for this conversation」「Always allow」等），只有明确确认语气的 `Cancel / Continue` 才会按确认框处理。
- **同一张卡片不降级**：如果最后一个选项暂时禁用、隐藏或消失，不会退而点击更弱的「Allow once」；同时忽略响应式布局里隐藏的重复按钮。
- **离屏按钮也能点**：确认框里的代码块很长、把按钮推到页面下方几千像素，也能找到并点击，不需要滚动页面。
- **后台标签页有效**：不抢焦点、不切标签页，你在别的窗口做事时也能自动处理。
- **额度上限保护**：只认页面上当前显示的额度提示（如「已达到上限 · 额度将于…重置」），忽略聊天记录、侧栏和输入框里的相同文字。检测到后整轮监控立即停止并记入动态，避免继续消耗或降级。
- **不误点**：聊天记录里已失效的确认按钮、普通页面里的「允许」按钮不会被点击；同时出现多个确认框会逐个处理。
- **单页切换对话跟随**：在 Gemini 里切换到别的对话时会自动更新监控对象，不在名单里的对话不会被操作。
- **定时与倒计时**：支持立即开始或指定日期时间开始，持续时长可选 30 分钟到 12 小时，或自定义 1–1440 分钟；到点自动停止。
- **本地控制台**：监控对话管理、实时倒计时、本轮点击次数与上次点击时间、每个对话状态、动态日志时间线。
- **纯本地运行**：不联网上报、不调用模型、不消耗 Gemini 额度、无遥测。

## 安装

无需构建，直接加载源码目录即可：

1. 下载或克隆本仓库。
2. 打开 Chrome，在地址栏输入 `chrome://extensions/`。
3. 打开右上角的「开发者模式」。
4. 点击「加载未打包的扩展程序」，选择本仓库的 **`extension`** 目录。
5. 建议把扩展固定到工具栏，方便随时打开控制台。

推荐使用较新的 Chrome（Manifest V3）；当前版本在 Chrome 159 上测试通过。

## 使用

1. 点击 Chrome 工具栏的绿色对勾图标，打开控制台。
2. 在「监控的对话」里粘贴 Gemini 对话地址（地址栏里 `/app/` 后面的完整地址），点「添加」。已打开但尚未加入的对话会列在下方，可一键加入。
3. 在「时间安排」里选择：
   - **立即开始**：点击「开始监控」后立刻生效；
   - **定时开始**：选择开始日期时间和持续时长，到点自动开始、到点自动结束。
4. 点击主按钮「开始监控 / 重新开始」；需要提前结束时点击「停止监控」。
5. 控制台会显示剩余倒计时、本轮点击次数、上次点击时间和最近动态。

### 工具栏图标状态

| 图标 | 含义 |
| --- | --- |
| 绿底「开」 | 正在监控 |
| 橙底「等」 | 等待定时开始 |
| 红底「停」 | 额度达到上限，已自动停止 |
| 无字 | 未启用或本轮已结束 |

## 安全设计

这个扩展的点击行为只发生在同时满足以下条件时：

1. 当前标签页在 `https://gemini.google.com/*`，且地址匹配监控名单里的对话；
2. 当前时间位于启用的监控时段内，且没有因为额度上限被停止；
3. 页面上存在启用的「允许 / 确认」按钮，并且它所在的确认卡片里同时存在可用的「不允许 / 取消」按钮；
4. 优先认 Gemini 的确认卡片结构（如 `remy-confirmation-card-v2`、`action-card`、`role="dialog"`）；页面改版时逐层向上找包含提示语的卡片容器；
5. 同一张卡片里出现多个允许选项时，只选最后一个；对通用 `Continue / Proceed` 文案，要求卡片里有明确确认语气（如 `Are you sure`、`Continue?`）才处理。

额度检测同样只匹配页面上**当前可见**的提示元素，并排除聊天记录、侧栏、输入框等区域，避免把历史对话里出现的文字当成额度提示。

## 权限说明

| 权限 | 用途 |
| --- | --- |
| `storage` | 在本地保存监控名单、定时设置、运行日志与心跳 |
| `scripting` | 扩展安装/重载或打开控制台时，把内容脚本补注入已打开的 Gemini 标签页 |
| `alarms` | 定时开始、到点结束与图标状态刷新 |
| `tabs` | 读取已打开的 Gemini 标签页标题/地址，用于控制台展示和切换监控对象 |
| `https://gemini.google.com/*` | 仅在 Gemini 页面运行内容脚本 |

## 隐私

- 所有设置、日志与状态只保存在你的浏览器本地存储中。
- 扩展不包含任何统计、埋点、远程请求或第三方脚本。
- 日志最多保留最近 200 条，可在控制台点击「清空记录」清除。
- 卸载扩展会一并清除本地数据。

## 项目结构

```text
.
├── extension/               # 可直接加载的 Chrome 扩展
│   ├── manifest.json        # Manifest V3 配置
│   ├── background.js        # 后台中枢：初始化、闹钟、日志/心跳、图标状态
│   ├── content.js           # 页面脚本：确认框识别、自动点击、额度检测
│   ├── status.html          # 控制台页面
│   ├── status.css           # 控制台样式
│   ├── status.js            # 控制台交互
│   ├── config.json          # 全新安装时的安全默认配置
│   └── icons/               # 扩展图标
├── LICENSE
└── README.md
```

## 开发

1. 修改 `extension/` 下的文件。
2. 打开 `chrome://extensions/`，点击扩展卡片上的「重新加载」。
3. 已打开的 Gemini 标签页会自动换上新版内容脚本，不需要手动刷新页面。
4. 调试时可在扩展详情页点击 `Service Worker` 查看后台日志；页面脚本可在 Gemini 页面的开发者工具中查看。

### 关键实现点

- 内容脚本直接读取 `chrome.storage.local` 中的运行配置，即使后台 Service Worker 休眠也不影响判断。
- 使用 `MutationObserver` 监听页面结构变化，并直接触发检查，避免后台标签页定时器被浏览器节流导致漏点。
- 后台用串行队列集中写入日志、心跳与额度停止标记，避免多标签并发覆盖。
- 通过单调递增的 `runId` 区分每一轮监控；额度停止只作用于当前这一轮。

## 已知限制

- Gemini 的前端结构可能随时调整；扩展优先按确认卡片结构识别，并保留通用容器识别作为兜底，但如果页面彻底改版仍可能需要更新选择器。
- 仅在 Chromium 系浏览器（Chrome / Edge 等支持 Manifest V3 的浏览器）中测试过。
- 控制台界面目前为中文。
- 请仅在你自己有权操作的账号与对话中使用；因使用本扩展产生的任何后果由使用者自行承担。

## English

**Gemini Auto Allow** is a Manifest V3 Chrome extension that automatically clicks **Allow** on Gemini confirmation dialogs, but only in the conversations you explicitly add and only while a monitoring session is active.

Highlights:

- Per-conversation allowlist, matched by `/app/<id>` URL.
- Structural confirmation-card detection (requires both an enabled Allow and Deny button) instead of fragile prompt-text matching.
- Multi-option permission cards (e.g. Google Drive / Docs: `Don't allow / Allow once / Allow for this chat`) — picks the **last** allow option and never falls back to a weaker one.
- Handles multi-word labels, Chinese/English variants, `button` / `role="button"` / `gem-button` / `mat-button` elements, and generic `Cancel / Continue` confirmations when the prompt is explicit.
- Works with off-screen buttons, background tabs, and Gemini's single-page conversation switching.
- Stops the whole run as soon as a real quota-limit notice appears on the page.
- Scheduling, countdown, click counter, and an activity log in a local dashboard.
- Local-only: no network requests, no analytics, no data collection.

Install: open `chrome://extensions/`, enable Developer mode, click **Load unpacked**, and select the `extension/` folder. Click the toolbar icon to open the dashboard, add conversation URLs, choose when to start and how long to run, then click **Start monitoring**.

## License

[MIT](LICENSE)