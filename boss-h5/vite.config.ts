import { defineConfig } from 'vite'
import vue from '@vitejs/plugin-vue'
import { localVehiclePlugin } from './dev/localVehiclePlugin.ts'

export default defineConfig({
  base: './',
  // Hash 路由只请求 index.html，关闭开发服务器对已删除 HTML 地址的回退。
  appType: 'mpa',
  plugins: [vue(), localVehiclePlugin()],
  build: {
    target: ['chrome80', 'safari13.1', 'ios13.4'],
  },
  server: {
    host: '127.0.0.1',
    proxy: {
      '/dkpc/client/boss': { target: 'http://localhost:18081', changeOrigin: true },
    },
  },
})
