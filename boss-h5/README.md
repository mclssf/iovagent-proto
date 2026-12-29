# dkpc-fleet-boss-h5

首页为大卡数字人 V2.8.1 对话。嵌入时由父页面提供导航和输入栏。原车队秘书与经营看板保留，分别使用 `/#/fleet` 和 `/#/board`。详见 [产品上下文](docs/PRODUCT_CONTEXT.md) 和 [V2.8.1 宿主接入](docs/daka-chat-host.md)。

## 本地开发

使用 Node.js 22.15.1 和 pnpm 10.33.4。在项目根目录执行以下命令。

```sh
nvm use
corepack enable pnpm
pnpm install
pnpm dev
```

如果本地缺少对应版本的 Node.js，先执行 `nvm install` 安装 `.nvmrc` 指定的版本。使用终端打印的地址打开 `/#/?data=sample` 可独立验证对话、车辆和运单交互，不需要 OpenAPI 凭据。追加 `&delay=15000` 可验证任务执行时的消息排队。

需要联调真实车辆查询时，在启动开发服务前通过环境变量 `DAKA_LOCAL_COMPANY_ADAPTER` 指向本机已授权的服务端适配器文件（导出 `callApi`）。同目录下已有原适配器布局时自动使用旧路径，独立检出不包含该适配器或私密配置。生产嵌入不使用本地代理。

## 车队版 H5

首页和看板共用一个 `index.html`，通过 Vue Router 的哈希路由切换，可部署到静态子目录。

| 页面 | 本地地址 | 子目录示例 |
| --- | --- | --- |
| 车队秘书首页 | [首页](http://127.0.0.1:5173/#/fleet) | `/ai-boss/#/fleet` |
| 车队经营看板 | [看板](http://127.0.0.1:5173/#/board) | `/ai-boss/#/board` |

看板默认展示全部项目昨日经营数据，顶部可切换「经营看板」和「免费开通」。切换时保留筛选条件和表单输入，地址不变。开通表单只做本地校验，未接入开通接口。

入口加载 [大卡 JS 桥](public/js/bridge.js)。首页点击「查看更多」时，[跳转逻辑](src/navigation.ts) 在大卡 App 内调用 `window.h5_native.execNative('startNativePage', { code, args })`，使用侧栏配置中的 `998` 和看板地址。返回时调用 `closeWindow`。普通浏览器或桥不可用时通过 Vue Router 在当前站点进入 `#/board`，直接打开看板后点击返回会进入首页。

## 大卡登录与 Boss 接口

开发服务将 `/dkpc/client/boss` 代理到 `http://localhost:18081/dkpc/client/boss`，路径不变。普通浏览器可通过路由参数使用已有 Boss 会话。使用 iframe 时，宿主应支持将登录回调投递给发起请求的子窗口。

浏览器直达首页和看板时，使用同一组查询参数传入有效的 Boss `token` 和用户 ID `uid`。推荐放在哈希后，避免凭证出现在静态服务器访问日志中。参数值需分别做 URL 编码。

```text
http://127.0.0.1:5173/#/fleet?token=TOKEN&uid=UID
http://127.0.0.1:5173/#/board?token=TOKEN&uid=UID
```

也兼容 `/?token=TOKEN&uid=UID#/board`。两项齐全时跳过原生取票和 `/auth/login`，直接请求企业信息和看板。后端只校验请求头中的 `token`，`uid` 作为前端用户标识，不用于授权。页面读取后移除地址栏中的两个字段，只在当前页面内存保留会话。刷新后需重新提供参数。遇到 401 时清除旧会话，使用有效参数重新进入。在大卡内优先使用原生登录，忽略路由凭证。

打包前用 `VITE_BOSS_API_BASE` 配置对应环境的 Boss 接口完整前缀，支持同域绝对路径或 HTTPS 网关地址。尚未配置时构建产物会提示缺少网关，并跳过取票和请求。跨域网关需允许 H5 来源及 `Content-Type`、`token` 请求头。

| 环境 | 大卡 appId |
| --- | --- |
| 开发服务、localhost、内网 IP、test 子域名 | `20261216094421912944` |
| 其他部署域名 | `20261216142430786329` |

首页与看板使用 [useDashboard](src/boss/useDashboard.ts) 和 [共享会话](src/boss/session.ts)。大卡内的登录流程如下。

1. 地址带有 `cid` 时先请求 `GET /auth/check`，例如 `/?cid=企业编码#/board`。未提供时直接登录。
2. 通过 `window.h5_native.login({ appId }, callback)` 获取票据。成功时将回调的 `code` 作为 JSON 的 `ticket` 字段提交到 `POST /auth/login`。
3. 以请求头 `token` 传递返回的原始凭证，并行加载 `GET /auth/me` 和 `GET /dashboard`。会话只保存在当前页面内存中，刷新或打开新的 WebView 会重新登录。遇到 401 清除旧数据，重新取票并最多重试一次。
4. 切换项目、日周月和翻页只请求看板。全部项目省略 `projectId`，切换周期清空锚点，翻页使用服务端返回的锚点。项目失效时刷新项目列表。

## 嵌入 AI 助手首页

父页面可直接使用以下代码。部署后将 src 替换为实际的首页地址，高度由父页面的内容区决定。

```html
<iframe src="http://127.0.0.1:5173/#/fleet" title="AI助手"
  style="display:block;width:100%;height:100%;border:0"></iframe>
```

只展示页面无需握手。首页摘要和三个快捷问题使用昨日看板数据，尚未接入自由问答接口。

父页面在 iframe 的 load 事件中发送 `connect`，收到 `ready` 后即可联动。点击任一快捷问题或由父页面发送 `ask`，首页都会直接展示一轮对话，并通过 `reply` 通知父页面。快捷问题保留父页面输入框里的草稿。「重来」清空当前首页的对话。页面只接收直接父窗口的消息。

开发、测试和正式环境均支持跨域通信，无需配置父页面域名、IP 或端口。任何能嵌入车队版的站点都能读取侧栏配置、发送问题并接收回复，请勿传递凭据或敏感信息。

### 初始化父页面侧栏

[侧栏字段和接入示例](docs/iframe-drawer.md) · [共用通信模块](src/drawerProtocol.ts) · [车队版配置](src/home/drawer.json)

首页与 `#/board` 看板均通过 [useFleetDrawer](src/useFleetDrawer.ts) 向父页面发送侧栏配置。直接打开看板或切换「经营看板」「免费开通」选项卡时共用同一份配置。测试环境使用 `https://test-zc.95155.com/ai-boss/#/board`，本地开发服务和生产环境使用当前部署目录下的 `#/board`。数量 5、未读消息 3、企业名称和余额为演示数据。充值尚未接入。

部署车队版项目到测试站后，打开 [测试版 AI 助手](https://test-appapis.95155.com/webfed/assistant/index.html#/) 或本地助手（`http://127.0.0.1:5174/`、`http://localhost:5174/`），切换到车队版专家。父页面发送 `drawerRequest`，车队版回复 `drawerInit` 后，右上角应显示菜单入口。

### 消息协议

所有消息都包含 `channel: 'fleet:v1'` 和下表中的 `type`。父页面根据 `event.source` 区分 iframe，子页面根据请求的 `event.origin` 回复直接父窗口。

| 方向 | type | 用途与字段 |
| --- | --- | --- |
| 父页面 → 首页 | connect | iframe 加载完成后发起握手 |
| 首页 → 父页面 | ready | 握手成功 |
| 首页 → 父页面 | shortcuts | list 为输入框上方的快捷问题。title 为短标题，icon 为文字图标，tone 为 orange 或 blue，text 为点击时提问的完整内容。进入看板时发送空数组清空，返回首页时恢复 |
| 父页面 → 首页 | drawerRequest | 当前页加载完成、切入模式时请求配置 |
| 首页 → 父页面 | drawerInit | payload 为完整侧栏配置或 null |
| 父页面 → 首页 | drawerClick | payload 包含点击区域，菜单项附带 index 和 args |
| 父页面 → 首页 | ask | text 为问题。点击底部快捷问题时 source 为 shortcut，语音消息额外携带同值的 speechText。开发和测试环境可搜索「快捷问题」和「语音识别」查看日志 |
| 首页 → 父页面 | reply | question 为原问题，answer 提示在车队版查看回复，经营数据和登录凭证不向父页面发送 |

## 部署到静态目录

执行 `pnpm build` 后，将 `dist/` 里面的全部文件放到同一个网站目录，保留原有层级。首页和静态资源均使用相对路径，可部署到根目录或子目录。通过 HTTP 或 HTTPS 访问，不要直接双击本地 HTML。

例如部署到 `/ai-boss/` 时，iframe 可直接引用 `/ai-boss/#/board`，脚本和样式位于 `/ai-boss/assets/`。更新时先上传资源，再替换 HTML 入口。

## 常用命令

| 命令 | 用途 |
| --- | --- |
| `pnpm dev` | 启动开发服务 |
| `node --test tests/boss.test.mjs` | 使用模拟桥和接口检查登录、会话失效、项目和周期 |
| `pnpm type-check` | 检查 Vue 和 TypeScript 类型 |
| `pnpm build` | 检查类型，并将单页应用构建到 dist/ |
| `pnpm preview` | 本地预览构建产物 |
