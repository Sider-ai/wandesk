# Wandesk 桌面空间

这个 Space 用浏览器桌面显示在绑定域名上。Agent 仍在 Wandesk 平台，使用现有执行端在这台机器上工作。

- 桌面应用在 `~/wandesk/apps/<id>/`。在该目录放置 `app.json` 和 `server.js` 后桌面就会显示图标，每个应用在同站 `/apps/<id>/` 打开，并拥有自己的数据库。
- `app.json` 包括 `id`、`name`、`icon`、`description`、`version`、`author`、`mounts`。普通窗口用 `"mounts":{"window":"/"}`。
- `server.js` 导出 `export default { async fetch(request, env) { … } }`。使用 `env.ASSETS.fetch(request)` 提供 `public/` 下的文件，用 `env.DB.prepare(sql).bind(...parameters)` 操作应用数据库。多个源码模块先打包成一个 ESM `server.js`。前端使用挂载目录下的相对路径（如 `./app.js`、`fetch("./api/…")`），后端 Worker 接到的路径从应用根开始。多个嵌套路由由应用设定自己的前端资源基准。
- 用户登录并打开 Space 后才能访问桌面及其应用。需要把文本填入平台的对话框时，引入 `./_wd/sdk.js` 后由用户操作触发 `window.wandesk.ui.compose(text)`。需要 Agent 创建任务或发消息时，查阅 `~/API.md` 的平台接口，服务凭据留在服务器的受信代码里。
- 应用自己的功能、页面和导航放在应用里。数据归应用的数据库，个人文件仍可放 `~/data`，脚本放 `~/bin`，记忆和技能放 `~/self`。
