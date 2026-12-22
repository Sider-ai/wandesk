<div align="center">

# Wandesk 2.0 开源本地版

**开源、本地优先的 AI 个人桌面 OS —— Electron + Node 22 + `node:sqlite`，16 款可改源码应用与原生视觉操控。**

[English](README.md) · [下载 macOS 安装包 (v2.1.0)](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0) · [云端版本 (wandesk.ai)](https://wandesk.ai) · [应用与接口契约](CONTRACT.md)

[![Release](https://img.shields.io/github/v/release/Sider-ai/wandesk?style=flat-square&color=4f46e5)](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0)
[![Node](https://img.shields.io/badge/Node.js-22.13%2B-339933?style=flat-square)](https://nodejs.org/)
[![License](https://img.shields.io/badge/License-MIT-0ea5e9?style=flat-square)](LICENSE)

<br />

<img src="docs/media/demo.gif" alt="Wandesk 2.0 本地版演示" width="900" />

</div>

---

## 核心特性

- **100% 本地优先与数据自主**：所有文件、各应用独立的 `node:sqlite` 数据库、对话记录与模型配置均保存在本机 `~/.wandesk/`，无云端绑定。
- **纯 Node 22 本地内核（彻底移除 `workerd`）**：单运行时轻量架构，基于 Node 22 原生 `node:sqlite` 与独立应用 Origin（`<app_id>.localhost`）隔离运行。
- **Electron 原生视觉操控**：内置像素级 `capturePage` 截屏与内核级可信 `sendInputEvent` 键鼠注入，搭配右下角**极光胶囊与事项流**——开箱即用，无需手动开启 macOS 录屏或辅助功能权限。
- **16 款可改源码内置应用**：随包自带即开即用的 `web/` 产物与完整 `src/` 源码，且不打包臃肿的构建期 `node_modules`（安装包瘦身至 ~311 MB）。
- **任意语言本地后端框架**：在 `apps/<id>/app.json` 声明 `server` 即可托管 Python / Node / Go / Rust 等任意语言后端，自动分配端口、`/api/*` 反代、崩溃隔离，并通过鉴权回调复用宿主 AI 能力。
- **纯 BYOK 自由接入模型**：内置 OpenAI（GPT-6）、Anthropic、Gemini、DeepSeek、OpenRouter 与本地 Ollama 预设。

---

## 实机截图

<div align="center">
  <img src="docs/media/desktop.png" alt="完整本地桌面与纯 BYOK 模型接入" width="880" />
  <p><sub><b>完整本地桌面与纯 BYOK 接入</b> —— 16 款可改源码应用与系统工具（支持 10 种语言），内置 OpenAI、Anthropic、Gemini、DeepSeek、OpenRouter 与本地 Ollama 预设，密钥与数据完全留在 <code>~/.wandesk/</code>。</sub></p>
  <br />
  <img src="docs/media/byok-and-vision.png" alt="极光视觉胶囊实机驱动电子表格与动态图表" width="880" />
  <p><sub><b>Electron 原生视觉操控</b> —— 悬浮极光胶囊直接观察屏幕并注入像素级键鼠操作，在 <b>电子表格</b> 中自动填数、触发公式重算与动态图表更新。</sub></p>
  <br />
  <img src="docs/media/workspace-apps.png" alt="窗口级 AI 侧边栏在演示文稿中直接生成幻灯片" width="880" />
  <p><sub><b>窗口级 AI 侧边栏</b> —— 通过各应用开放的结构化契约，在 <b>演示文稿</b> 窗口内一键生成并保存多栏排版幻灯片。</sub></p>
  <br />
  <img src="docs/media/source-hot-reload.png" alt="应用源码实时改写与免重启热重载" width="880" />
  <p><sub><b>应用源码直改与实时热重载</b> —— 通过 <code>app_source</code> 直接修改 <code>~/.wandesk/apps/tasks</code> 本地源码并原位重新构建，免重启窗口即时挂载番茄钟组件。</sub></p>
</div>

---

## 下载与快速启动

### 方式一：直接下载 macOS 安装包（Apple Silicon，已 Apple 签名公证）
前往 [GitHub Releases](https://github.com/Sider-ai/wandesk/releases/tag/v2.1.0) 下载 **`Wandesk_2.1.0_arm64.dmg`**，拖入 `/Applications` 即可使用。

### 方式二：源码运行
需要 **Node.js 22.13+** 与 `npm`（运行 Python 工作台与集成测试需 `PATH` 中有 `python3`）。

```sh
git clone https://github.com/Sider-ai/wandesk.git
cd wandesk
npm ci
npm run app
```

如需仅启动独立本地 HTTP 内核（不启 Electron）：

```sh
npm run build
npm start
# 浏览器打开 http://127.0.0.1:9600（可用 WANDESK_PORT 改端口、WANDESK_HOME 切换数据目录）
```

### 配置模型（BYOK）
打开 **设置 → BYOK**，选择预设（OpenAI / Anthropic / Gemini / DeepSeek / OpenRouter / Ollama）或填写自定义服务地址、模型 ID 与 API Key，测试通过后保存即可。

> **安全说明**：API Key 保存在本机 SQLite 中，请求直连你配置的服务商，可能包含选中的文件、截图或应用源码；仅启用你信任的模型服务商与本地后端应用。

---

## 内置 16 款应用一览

| 分类 | 应用列表 |
|---|---|
| **办公与效率** | 文档（Documents）、表格（Spreadsheet）、演示（Presentation）、PDF、笔记（Notes）、待办（Tasks）、日历（Calendar）、通讯录（Contacts）、记账（Expenses）、项目看板（Projects）、知识库（Wiki）、天气（Weather） |
| **创意与媒体** | 照片工作室（Photo Studio）、矢量工作室（Vector Studio）、白板（Whiteboard）、音乐工作室（Music Studio） |
| **系统内置** | 独立对话（Chat）、窗口 AI 侧边栏、文件管理（Files）、应用商店（App Store）、任务管理器（Task Manager）、设置（Settings） |
| **本地后端示例** | `examples/py-workbench/`（Python 全栈后端 + 宿主 AI 回调示例）、`examples/clock/` |

---

## 修改与重编译任意应用

首次启动会将内置应用复制到 `~/.wandesk/apps/<app_id>/`（已有目录和用户修改不会被覆盖）。每个应用同时包含可直接运行的 `web/` 产物与干净的 `src/` 源码。

1. 用 **Codex**、**Claude Code** 或任意编辑器打开 `~/.wandesk/apps/<app_id>/` 修改代码，或让内置 AI 助手通过 `app_source` 工具直接修改。
2. 若在打包版 `.app` 中首次修改需要 Vite / esbuild 编译的复杂应用，先在该应用目录安装依赖：
   ```sh
   cd ~/.wandesk/apps/<app_id>
   npm install
   ```
3. 触发重编译并自动热刷新已打开的应用窗口（端口替换为当前内核端口）：
   ```sh
   curl -X POST http://127.0.0.1:9600/api/desktop/apps/calendar/rebuild
   ```
   编译成功会原子替换 `web/` 并刷新窗口；编译失败则保留上一可用版本。应用重置与自定义后端协议详见 [CONTRACT.md](CONTRACT.md)。

---

## 开发、验收与打包

```sh
npm run typecheck      # 内核与前端类型检查
npm run build          # 校验应用、构建前端与内核
npm test               # 运行内核、应用重编译与 Python 后端测试
npm run test:desktop   # 实机 Electron 桌面启动与重建刷新测试
npm run test:vision    # 实机 Electron 原生截屏与键鼠输入测试
npm run dist:mac       # 打包本地 macOS .app（正式签名公证 DMG 用 dist:mac:release）
npm run dist:win       # 在 Windows 上打包 NSIS 安装包
```

---

## 致谢与许可

- 内置 Web 应用源自 [Sider-ai/wandesk-apps](https://github.com/Sider-ai/wandesk-apps)。
- 主仓采用 [MIT](LICENSE) 许可，第三方声明与各应用独立许可详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 及各应用目录 `LICENSE`。
