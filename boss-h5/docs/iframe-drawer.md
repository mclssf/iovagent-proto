# AI 助手侧栏接入说明 · fleet:v1

每个业务 iframe 提供自己的侧栏数据。父页面负责布局、切换模式和执行列表跳转。子页面提供数据，维护已读状态并处理底部操作。无需传模式 ID，父页面根据发送窗口识别业务。

## 一份完整的 JSON

以下仅用于说明消息格式，父页面不内置这些数据。使用 `bindDrawer` 时，`getConfig()` 只需返回其中的 `payload`。

```json
{
  "channel": "fleet:v1",
  "type": "drawerInit",
  "payload": {
    "top": {
      "icon": "assistant",
      "name": "车队版专家",
      "description": "企业名称"
    },
    "middle": {
      "list": [
        {
          "icon": "./board.svg",
          "title": "车队经营看板",
          "count": 5,
          "unreadCount": 3,
          "code": "998",
          "args": { "pageUrl": "https://test-zc.95155.com/ai-boss/#/board" }
        }
      ]
    },
    "bottom": { "title": "余额", "number": "¥0.00", "unreadCount": 2, "buttonText": "充值" }
  }
}
```

## 字段约定

| 字段 | 类型 | 含义与显示规则 |
| --- | --- | --- |
| top.icon | string | 头像。支持内置图标名或图片地址 |
| top.name | string | 侧栏名称，右侧的「切换」由父页面固定提供 |
| top.description | string | 名称下方的灰字，如企业名称。空字符串隐藏 |
| middle.list | array | 菜单按数组顺序展示。空数组清空列表，最多 100 项 |
| 每项的 icon | string | 菜单左侧图标，规则同 top.icon |
| 每项的 title | string | 菜单标题。旧业务仍支持 little，同时提供时优先使用 title |
| 每项的 count | number 或 null，可选 | 非负安全整数。0 显示为 0，null 或省略隐藏数字 |
| 每项的 unreadCount | number，可选 | 未读消息数，非负安全整数。0 隐藏角标但保留空间，大于 99 显示 99+。与业务数量 count 独立 |
| 每项的 hasUnread | boolean，可选 | 未传 unreadCount 时，true 显示普通红点。默认 false |
| 每项的 code | string 或整数，跳转时填写 | 与 args 同级的大卡页面编码。打开 H5 用 "998"，原生页面按业务配置 |
| 每项的 args | object | 整体传给 startNativePage。传普通 JSON 对象，无参数传 {} |
| 每项的 args.pageUrl | string，网页跳转时填写 | HTTP 或 HTTPS 完整地址。浏览器跳转和大卡打开 H5 共用。请将示例本地地址替换为对应环境地址 |
| bottom.title | string | 底部标题。父页面自动补全角冒号 |
| bottom.number | number 或 string | 数字或格式化字符串。需要货币符号和小数位时传 "¥0.00" |
| bottom.unreadCount | number，可选 | 金额右上角的消息数，非负安全整数。省略、为 0 或没有金额时隐藏，大于 99 显示 99+ |
| bottom.buttonText | string | 底部操作按钮文案，点击行为由子页定义 |

`top`、`middle` 和 `bottom` 均可省略或传 `null`。只需提供要展示的字段，列表项至少提供 title 或兼容字段 little。未提供 code 和 args 时只显示文案，不显示跳转箭头。名称、菜单文案、底部文案和格式化数值最多 200 个字符。描述最多 500 个字符。

例如只展示一项菜单时，payload 可以是 `{"middle":{"list":[{"title":"经营日报"}]}}`。每次发送都替换上次配置，缺少的区域会隐藏。传空对象、null 或没有可显示内容的配置时，整个入口隐藏。

图标可用 `assistant`、`vehicle`、`detail`、`task` 或 HTTPS 图片地址。相对路径按配置的 iframe 地址解析，例如 `./board.svg`。本地 HTTP 仅支持与子页面同源的图片。未提供图标或传空字符串时不显示图标。

## 列表点击

- 大卡 App 内由父页面执行 `window.h5_native.execNative('startNativePage', { code, args })`，原样传递每一项的参数。例如原生车辆列表使用 `"code": "1302"` 和 `"args": { "routePage": "ZYGCMainPage", "childPage": "/cwzaVehicleList" }`。
- 普通浏览器中父页面执行 `location.href = args.pageUrl`。只有原生编码且未配置 pageUrl 时提示使用大卡 App。无效的网页地址不跳转。
- 父页面同时发出 drawerClick 点击通知，子页可据此更新已读状态。已配置跳转的菜单不要在回调中再次跳转。仅执行子页内部操作时可省略 code 和 pageUrl，沿用业务自定义的 args。
- 示例使用车队项目的 `./board.svg`，接入其他业务时换成自己的图片或内置图标。127.0.0.1 指当前设备，真机联调需要设备可以访问的地址。

## 业务线接入

复制 [drawerProtocol.ts](../src/drawerProtocol.ts) 到业务项目。该文件包含类型、校验和消息收发，不依赖 Vue。将上例的 payload 单独保存为 drawer.json，以下示例假设两份文件与业务组件同目录。

```ts
import { onUnmounted } from 'vue'
import { bindDrawer, type DrawerConfig } from './drawerProtocol'
import initial from './drawer.json'

let config: DrawerConfig | null = initial

const drawer = bindDrawer({
  getConfig: () => config,
  onClick(click) {
    if (click.section === 'bottom') {
      // 替换为本业务的底部操作
      console.log('充值')
      return
    }
    const item = config?.middle?.list?.[click.index]
    if (!item || item.code !== click.code || item.args?.pageUrl !== click.args?.pageUrl) return
    // 在业务确认已读后推送最新数据
    item.unreadCount = 0
    drawer.refresh()
  },
})

function updateDrawer(next: DrawerConfig | null) {
  config = next
  drawer.refresh()
}

onUnmounted(drawer.dispose)
```

- 在 iframe 入口注册一次监听。无需配置来源白名单。任何能嵌入本页的父站点都能请求侧栏数据。
- 接口返回后调用 `updateDrawer(新配置)`，传普通 JSON 对象。不要传 Vue Proxy、函数、登录凭据或令牌。
- 切换企业或退出登录时可以先调用 `updateDrawer(null)`，清除本模式配置。业务销毁时调用 `dispose()` 移除监听。

## 消息时序

所有消息都通过 `postMessage` 传递对象，带有 `channel: 'fleet:v1'`。侧栏独立于问答握手，无需等待 `ready`。

| 时机 | 方向与 type | payload |
| --- | --- | --- |
| 当前 iframe 加载完成或实际切入该模式 | 父 → 子 drawerRequest | 无。业务返回当前完整配置 |
| 初始化、更新数字或已读状态 | 子 → 父 drawerInit | 仅传要展示的字段，整份替换。传 null 清空该模式的侧栏并隐藏菜单入口 |
| 点击列表第一个菜单 | 父 → 子 drawerClick | `{"section":"middle","index":0,"code":"998","args":{"pageUrl":"https://test-zc.95155.com/ai-boss/#/board"}}` |
| 点击底部按钮 | 父 → 子 drawerClick | `{"section":"bottom"}` |

切入模式后先清空侧栏，等待当前 iframe 回复 drawerInit。后台 iframe 的侧栏消息会被忽略，切回时需响应 drawerRequest 重新发送。当前 iframe 未初始化侧栏或已清空配置时，父页面隐藏右上角菜单与侧栏，仍可通过输入条左侧按钮切换模式。格式不合法的消息会被忽略。

不用 TypeScript 时，在子页监听 message，确认 `event.source === window.parent` 且 channel 匹配。收到 drawerRequest 后将 `event.origin` 作为第二个参数调用以下方法。点击通知由同一个监听器接收。

```js
function initDrawer(payload, parentOrigin) {
  window.parent.postMessage({ channel: 'fleet:v1', type: 'drawerInit', payload }, parentOrigin === 'null' ? '*' : parentOrigin)
}
```
