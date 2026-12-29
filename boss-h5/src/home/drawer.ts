import { isTest } from '../boss/native'
import config from './drawer.json'

// 测试站保留指定入口。开发时使用本地代理，生产环境沿用当前部署目录。
export const drawerConfig = config
if (import.meta.env.DEV || !isTest) {
  drawerConfig.middle.list[0].args.pageUrl = new URL('./#/board', location.href).href
}
