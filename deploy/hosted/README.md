# 自托管的 Wandesk 桌面

同一台个人 Space 机器运行桌面和应用。既有 Wandesk 平台继续提供登录、对话和任务，原执行端继续从这台机器连接平台。

使用 Node.js 22 和构建时锁定版本的 Linux workerd。运行 `npm run build:hosted` 构建托管桌面与预装应用，将 `dist/overseer.js`、`dist/ui` 与 `dist/kernel`，安装到 `/opt/wandesk-desktop/current`。将当前平台提供的 Space 访问凭证校验模块保存为同目录下的 `platform-access.mjs`，工作区为 `/home/space/wandesk`。

沿用已绑定的 Space 域名。替换 [Caddyfile 模板](Caddyfile.template) 中的 `@SPACE_HOST@`，使用 [systemd 服务](wandesk-desktop.service) 启动桌面。Caddy 为 Space 域名提供 HTTPS，桌面和应用共用该域名。请先确认 `/health` 返回成功再切换公网入口。

将 [预装清单](presets.txt) 中的应用构建后复制到发布包的 `apps/`，桌面启动时按标准预装规则安装。已有的同名个人应用保留原样。

应用根据 [Space 说明](SPACE.md) 安装。在托管桌面中提供数据库、静态文件和桌面交互，不启动内置对话，也不向应用提供本机进程、文件或桌面应用商店接口。网页桌面的应用需要使用适合浏览器的功能。桌面的 Electron 模式仍使用本机运行规则。

托管桌面的应用共用 Space 的浏览器权限，只在个人空间里安装受信的代码。每个应用的数据仍由独立数据库持有。
