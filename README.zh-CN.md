# Wandesk 2.0 开源本地版

[English](README.md) · [应用与接口契约](CONTRACT.md)

桌面使用 Electron 和 React，内核使用 Node.js 与内置的 `node:sqlite`。打开即可进入桌面，无需登录。支持十种界面语言、右下角极光胶囊和事项流、窗口 AI 侧边栏、图片压缩与活动管理器。

## 启动

使用 Node.js 22.13 或更新版本和 npm。Python 工作台和集成测试还需要能通过 `python3` 启动的 Python 3。

```sh
npm ci
npm run app
```

仅启动本地 HTTP 版时，依次运行 `npm run build` 和 `npm start`，访问 http://127.0.0.1:9600。可通过 `WANDESK_PORT` 更改独立服务端口。Electron 会自动分配端口，启动日志会显示实际地址。

在设置的 BYOK 页面填写服务地址、模型 ID 和 API Key，测试连接后保存。密钥以明文保存在本机 SQLite。调用模型时，选中的文件、截图或应用源码可能发送给配置的服务商。天气等应用也可能访问网络。仅运行可信的后端程序。

## 修改应用

首次运行把缺失的应用目录复制到 `~/.wandesk/apps/`。已有目录完全保留，用户删除的文件也不会自动补回。启动前设置 `WANDESK_HOME` 可切换整个用户目录。

随附 16 款来自 [wandesk-apps](https://github.com/Sider-ai/wandesk-apps) 的前端应用，另有计算器、代码编辑器、Markdown、画板和 Python 工作台。时钟示例保留在 `examples/clock`。各应用同时提供源码和可直接打开的网页。可让内置助手用 `app_source` 修改，也可用 Codex 或 Claude Code 打开对应目录。修改 `src/`、根目录的 HTML 入口或 `server/` 后，先保存应用内的工作，再执行以下命令。使用 Electron 时请替换实际端口。

```sh
curl -X POST http://127.0.0.1:9600/api/desktop/apps/calendar/rebuild
```

编译成功会替换该应用的 `web/` 并刷新其窗口。编译失败保留上一版本。无需进入应用目录安装依赖。轻量应用直接使用 esbuild，大型编辑器还使用内置 Vite 处理 Worker 与资源，可能需要数秒。重置、后端协议和目录说明见 [CONTRACT.md](CONTRACT.md)。

## 验收与打包

依次运行 `npm run typecheck`、`npm run build`、`npm test`。图形环境下可运行 `npm run test:vision` 验证 Electron 原生视觉，运行 `npm run test:desktop` 验证桌面启动、日历加载和重建刷新。分别在目标系统执行 `npm run dist:mac` 或 `npm run dist:win`。打包使用仓库内已有产物，更新随包应用时需同步已验证的源码和重建后的网页目录。

各应用许可见应用目录及[第三方声明](THIRD_PARTY_NOTICES.md)。
