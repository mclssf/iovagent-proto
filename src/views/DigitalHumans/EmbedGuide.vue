<script setup lang="ts">
import { ref } from 'vue';
import { useRouter } from 'vue-router';
import { ElMessage } from 'element-plus';

const sdk = new URL(import.meta.env.BASE_URL + 'daka-embed.js', location.origin).href;
const entry = new URL(useRouter().resolve('/').href, location.origin).href;
const example = [
  '<div id="daka-page"></div>',
  `<script src="${sdk}" data-entry="${entry}"><\/script>`,
  '<script>',
  'const digitalHuman = DakaEmbed.mount(document.getElementById("daka-page"), {',
  '  appId: "YOUR_APP_ID",',
  '  pageId: "YOUR_PAGE_ID",',
  '  async getUserToken({ pageId }) {',
  '    const res = await fetch("/api/digital-human/embed-session", {',
  '      method: "POST",',
  '      headers: { "Content-Type": "application/json" },',
  '      body: JSON.stringify({ pageId })',
  '    });',
  '    if (!res.ok) throw Object.assign(new Error("未取得用户令牌"), { status: res.status });',
  '    return (await res.json()).token;',
  '  }',
  '});',
  '// 单页应用离开承载页时调用 digitalHuman.destroy()。',
  '<\/script>'
].join('\n');
const field = ref<HTMLTextAreaElement>();
async function copy() {
  try { await navigator.clipboard.writeText(example); ElMessage.success('示例已复制'); }
  catch { field.value?.select(); ElMessage.info('请手动复制已选中的示例。'); }
}
</script>
<template><section class="dh-library" aria-label="接入说明"><div class="dh-guide">
  <h2>1. 获取 App ID 和页面 ID</h2>
  <p>在「我的数字人 → 嵌入数字人」登记客户系统。同一系统接入多个页面可复用 App ID。App Secret 只在创建或更换时显示，由客户后端保管，不放入网页或 URL。</p>
  <p>在「我的数字人」复制页面 ID。项目聊天在同一企业内共用一个 ID，员工在聊天窗口选择有权访问的项目。自定义功能仍按页面接入，正式发布后才可访问，升级或回滚不需要更换 ID。</p>
  <h2>2. 由客户后端获取用户令牌</h2>
  <p>员工登录客户系统后，客户后端从登录会话识别员工，检查其项目和页面权限，再使用 App ID 和 App Secret 通过 HTTPS REST 接口申请令牌。不要接受浏览器自行声明的员工身份或权限。</p>
  <dl><dt>请求</dt><dd>接入系统凭证、当前员工标识、页面 ID。项目聊天还需由后端确定员工有权访问的项目范围。</dd>
    <dt>返回</dt><dd>绑定该系统、员工和页面的短时用户令牌，60 秒内有效，仅可核销一次。</dd></dl>
  <h2>3. 在客户页面挂载 JS API</h2>
  <p>将示例中的两个 ID 替换为实际值。示例中的 <code>/api/digital-human/embed-session</code> 是客户自己的后端路由，返回 <code>{ "token": "短时用户令牌" }</code>。客户菜单指向此承载页，无需配置部署地址。</p>
  <div class="dh-guide-code"><label for="dh-js-example">JS API 接入示例</label><button type="button" class="dh-btn" @click="copy">复制示例</button></div>
  <textarea id="dh-js-example" ref="field" class="dh-code" readonly spellcheck="false" :value="example"></textarea>
  <p>同一段代码可以挂载功能页面或项目聊天：功能页面显示当前正式版；项目聊天显示在右下角。无权限或系统停用时拒绝访问，功能下线后不再提供页面内容。</p>
</div></section></template>
<style scoped>
.dh-guide{width:min(100%,800px);padding:16px 20px 28px;line-height:1.65;overflow-wrap:anywhere}
.dh-guide h2:not(:first-child){margin-top:20px;padding-top:16px;border-top:1px solid #e2e6ea}
.dh-guide p,.dh-guide dl{margin:8px 0;color:#334155}
.dh-guide dl{display:grid;grid-template-columns:max-content 1fr;gap:4px 12px}
.dh-guide dd{margin:0}
.dh-guide-code{display:flex;align-items:center;justify-content:space-between}
</style>
