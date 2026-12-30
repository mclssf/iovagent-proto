<script setup lang="ts">
import { onBeforeUnmount, ref } from 'vue';
import { ElButton } from 'element-plus';
import { useReportFields } from '@/pinia/reportFields';
import { presetSqlDialect, type PresetKind } from './catalog';

const sql = defineModel<string>({ required: true });
const props = defineProps<{
  kind: PresetKind; name: string; code: string; description: string; rule: string;
}>();
const store = useReportFields();
const requestText = ref('');
const loading = ref(false);
const error = ref('');
const result = ref<{ sql: string; note: string }>();
const generatorOpen = ref(false);
const editor = ref<HTMLTextAreaElement>();
let controller: AbortController | undefined;
const errors: Record<string, string> = {
  model_not_configured: '当前环境未配置公司模型。可以直接编辑 SQL。',
  model_busy: '模型正在处理其他请求，请稍后重试。',
  model_unavailable: '公司模型暂未返回可用结果，请重试。',
  invalid_input: '请求内容超出生成范围，请缩短业务说明或修改要求后重试。',
};

async function generate() {
  const code = props.code.trim();
  const name = props.name.trim();
  const change = requestText.value.trim();
  error.value = '';
  result.value = undefined;
  if (!name || !/^[A-Za-z][A-Za-z0-9_]{0,63}$/.test(code)) {
    error.value = '请先填写名称和有效的字段编码。';
    return;
  }
  if (!change && !props.rule.trim()) {
    error.value = '请填写业务规则或本次修改要求。';
    return;
  }

  controller?.abort();
  const pending = new AbortController();
  controller = pending;
  loading.value = true;
  const fields = store.presets.filter(row => row.code !== code).slice(0, 75)
    .map(row => ({ code: row.code, name: row.name, description: row.description.slice(0, 180) }));
  const context = [
    { code: 'externalWaybillNo', name: '来源运单号', description: '必要字段，文本。' },
    { code: 'isVoided', name: '作废标记', description: '布尔值，为 TRUE 表示运单作废。' },
  ];
  if (props.kind === 'presetBase') context.push({ code: 'inputValue', name: '当前字段原始输入', description: '文本，可能为 NULL。' });
  const availableFields = [...new Map([...context, ...fields].map(field => [field.code, field])).values()];
  try {
    const response = await fetch('/api/report-field-sql', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      signal: pending.signal,
      body: JSON.stringify({
        kind: props.kind, name, code, description: props.description.trim(), rule: props.rule.trim(),
        currentSql: sql.value.trim(), request: change || '按当前业务规则生成 SQL，保留统计和校验口径。',
        availableFields,
      }),
    });
    const data = await response.json();
    if (controller !== pending) return;
    if (!response.ok || typeof data.sql !== 'string' || typeof data.note !== 'string') {
      error.value = response.status === 403 ? '请通过 Mac 管理入口或本地原型使用公司模型。当前页面可手动编辑 SQL。'
        : errors[data.error] ?? '当前环境无法生成 SQL，可以直接编辑或稍后重试。';
      return;
    }
    result.value = { sql: data.sql, note: data.note };
  } catch {
    if (!pending.signal.aborted) error.value = '当前环境无法连接 SQL 生成服务，可以直接编辑 SQL。';
  } finally {
    if (controller === pending) {
      controller = undefined;
      loading.value = false;
    }
  }
}

function toggleGenerator() {
  generatorOpen.value = !generatorOpen.value;
  if (!generatorOpen.value) {
    controller?.abort();
    controller = undefined;
    loading.value = false;
  }
}

function adopt() {
  if (!result.value?.sql) return;
  sql.value = result.value.sql;
  result.value = undefined;
  generatorOpen.value = false;
  editor.value?.focus();
}

onBeforeUnmount(() => controller?.abort());
</script>

<template>
  <section class="preset-sql" aria-label="SQL 规则">
    <div class="sql-header">
      <label for="report-preset-rule-sql">{{ kind === 'presetBase' ? '校验 SQL' : '计算 SQL' }}</label>
      <span>{{ presetSqlDialect }}</span>
      <ElButton native-type="button" size="small" :aria-expanded="generatorOpen" aria-controls="report-sql-generator" @click="toggleGenerator">
        大模型生成 SQL
      </ElButton>
    </div>
    <textarea id="report-preset-rule-sql" ref="editor" v-model="sql" rows="4" maxlength="6000" spellcheck="false"
      :placeholder="kind === 'presetBase' ? '输入一个返回 TRUE 或 FALSE 的 SQL 表达式' : '输入单个 SQL 计算表达式'" />
    <p class="sql-help">{{ kind === 'presetBase' ? '原始值用 inputValue 表示。' : '使用字段编码作为输入列。' }}保存定义后，引用该规则的客户配置会同步显示新 SQL。</p>
    <div v-if="generatorOpen" id="report-sql-generator" class="generator">
      <label>本次修改要求<textarea v-model="requestText" rows="2" maxlength="1000" placeholder="例如：空值允许通过，非空时只接受大于等于 0 的数值" /></label>
      <div class="generator-action">
        <span>公司模型使用当前定义和修改要求生成草稿。</span>
        <ElButton native-type="button" size="small" :loading="loading" @click="generate">{{ result ? '重新生成' : '生成 SQL 草稿' }}</ElButton>
      </div>
      <p v-if="loading" role="status">正在生成 SQL 草稿…</p>
      <p v-if="error" role="alert" class="generator-error">{{ error }}</p>
      <div v-if="result" class="generated-sql" aria-live="polite">
        <strong>{{ result.sql ? 'SQL 草稿' : '需要补充规则' }}</strong>
        <pre v-if="result.sql">{{ result.sql }}</pre>
        <p>{{ result.note }}</p>
        <ElButton v-if="result.sql" native-type="button" size="small" type="primary" @click="adopt">采用草稿</ElButton>
      </div>
    </div>
  </section>
</template>

<style scoped>
.preset-sql { display: grid; gap: 6px; padding-top: 10px; border-top: 1px solid #e1e8e9; color: #29434d; font-size: 13px; }
.sql-header, .generator-action { display: flex; flex-wrap: wrap; gap: 6px 9px; align-items: center; }
.sql-header label { font-weight: 650; }
.sql-header span, .sql-help, .generator-action span { color: #536771; font-size: 11px; }
.sql-header .el-button, .generator-action .el-button { margin-inline-start: auto; }
.preset-sql textarea { width: 100%; border: 1px solid #d4e0e1; border-radius: 5px; padding: 7px 9px; background: #fff; color: #153c43; }
.preset-sql textarea:focus { outline: 2px solid #377e75; outline-offset: 1px; }
#report-preset-rule-sql, .generated-sql pre { font: 12px/1.55 'IBM Plex Mono', ui-monospace, monospace; }
.generator { display: grid; gap: 8px; padding: 9px 10px; background: #f0f6f5; border: 1px solid #dce8e6; border-radius: 5px; }
.generator label { display: grid; gap: 5px; }
.generator-error { color: #96362e; }
.generated-sql { display: grid; gap: 5px; padding-top: 7px; border-top: 1px solid #dce8e6; }
.generated-sql pre { padding: 6px; background: #fff; border-radius: 4px; white-space: pre-wrap; overflow-wrap: anywhere; }
.generated-sql .el-button { justify-self: end; }
</style>
