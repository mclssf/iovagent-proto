<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { ElButton, ElMessage, ElMessageBox, ElSwitch } from 'element-plus';
import { Icon } from '@packages/icon';
import AppDialog from '@/components/AppDialog.vue';
import { useAgentOpsStore } from '@/pinia/agentOps';
import { useReportFields } from '@/pinia/reportFields';
import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import ReviewMarker from '@/views/PrototypeReview/ReviewMarker.vue';
import DefinitionEditor from './DefinitionEditor.vue';
import { presetSqlDialect, sampleCustomer, sections, triggerLabels, type Definition, type DefinitionKind, type PresetKind } from './catalog';

const props = defineProps<{ mode: 'common' | 'customer' }>();
const route = useRoute();
const router = useRouter();
const ops = useAgentOpsStore();
const store = useReportFields();
const commonKinds: PresetKind[] = ['presetBase', 'presetCalc'];
const customKinds: DefinitionKind[] = ['customBase', 'customCalc'];
const kind = ref<DefinitionKind>('presetBase');
const search = ref('');
const customerSearch = ref('');
const enabledFilter = ref<'all' | 'enabled' | 'disabled'>('all');
const triggerFilter = ref<keyof typeof triggerLabels | 'all'>('all');
const editing = ref<{ kind: DefinitionKind; record?: Definition }>();
const previewOpen = ref(false);
const customerList = computed(() => [sampleCustomer, ...ops.customers]);
const customer = computed(() => props.mode === 'customer' ? customerList.value.find(item => item.id === route.query.customer) : undefined);
const config = computed(() => store.forCustomer(customer.value?.id ?? ''));
const isClientField = computed(() => Boolean(customer.value) && (kind.value === 'presetBase' || kind.value === 'presetCalc'));
const visibleCustomers = computed(() => {
  const query = customerSearch.value.trim().toLowerCase();
  return customerList.value.filter(item => `${item.name} ${item.cid}`.toLowerCase().includes(query));
});

function definitions(value: DefinitionKind): Definition[] {
  if (value.startsWith('custom')) return config.value.custom.filter(item => item.kind === value);
  return store.presets.filter(item => item.kind === value);
}

const visibleRows = computed(() => {
  const query = search.value.trim().toLowerCase();
  return definitions(kind.value).filter(row => {
    const matches = [row.name, row.code, row.description, 'table' in row ? row.table : ''].some(value => value.toLowerCase().includes(query));
    const matchesStatus = !isClientField.value || enabledFilter.value === 'all' || config.value.enabledFields.includes(row.id) === (enabledFilter.value === 'enabled');
    const matchesTrigger = row.kind !== 'presetCalc' || triggerFilter.value === 'all' || row.trigger === triggerFilter.value;
    return matches && matchesStatus && matchesTrigger;
  });
});

function pickKind(value: DefinitionKind) {
  kind.value = value;
  search.value = '';
  enabledFilter.value = 'all';
  triggerFilter.value = 'all';
}

watch(() => [props.mode, customer.value?.id], () => {
  pickKind('presetBase');
  editing.value = undefined;
  previewOpen.value = false;
});

function openCustomer(id?: string) {
  void router.push({ name: 'agent-ops', query: { fields: 'customer', customer: id } });
}

const customerCounts = computed(() => Object.fromEntries(visibleCustomers.value.map(item => {
  const settings = store.forCustomer(item.id);
  return [item.id, {
    base: store.presets.filter(row => row.kind === 'presetBase' && settings.enabledFields.includes(row.id)).length,
    calc: store.presets.filter(row => row.kind === 'presetCalc' && settings.enabledFields.includes(row.id)).length,
    custom: settings.custom.length,
  }];
})));

function persisted(message: string) {
  if (store.persist()) ElMessage.success(message);
  else ElMessage.warning('浏览器存储不可用，本次修改仅在当前页面会话中生效。');
}

function saveDefinition() {
  editing.value = undefined;
  persisted('定义已保存');
}

async function removeDefinition(row: Definition) {
  const customerId = customer.value?.id;
  if (!customerId && store.presetInUse(row.id)) {
    ElMessage.warning('还有客户在使用该定义，请先检查客户配置。');
    return;
  }
  try {
    await ElMessageBox.confirm(`确定移除「${row.name}」？`, '移除定义', { confirmButtonText: '移除', cancelButtonText: '取消', type: 'warning' });
  } catch { return; }
  const error = store.removeDefinition(row.id, customerId);
  if (error) ElMessage.warning(error);
  else persisted('定义已移除');
}

function switchField(row: Definition, enabled: boolean) {
  if (!customer.value) return;
  store.setEnabled(customer.value.id, row.id, enabled);
  persisted(`「${row.name}」已${enabled ? '启用' : '禁用'}`);
}

function publicDefinition({ id: _id, ...value }: Definition) {
  return value;
}

const apiConfig = computed(() => {
  const item = customer.value;
  if (!item) return '';
  const raw = (value: PresetKind) => store.presets.filter(row => row.kind === value && config.value.enabledFields.includes(row.id)).map(publicDefinition);
  return JSON.stringify({
    customerId: item.id,
    customerCode: item.cid,
    presetSqlDialect,
    requiredInput: [{ code: 'externalWaybillNo', name: '来源运单号' }],
    presetBaseFields: raw('presetBase'),
    presetCalculatedFields: raw('presetCalc'),
    customBaseFields: config.value.custom.filter(row => row.kind === 'customBase').map(publicDefinition),
    customCalculatedFields: config.value.custom.filter(row => row.kind === 'customCalc').map(publicDefinition),
  }, null, 2);
});

function downloadConfig() {
  if (!customer.value) return;
  const url = URL.createObjectURL(new Blob([apiConfig.value], { type: 'application/json' }));
  const link = document.createElement('a');
  link.href = url;
  link.download = `${customer.value.cid}-报表字段配置.json`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
</script>

<template>
  <section class="report-field-workspace" :aria-label="mode === 'common' ? '通用字段管理' : '客户字段配置'">
    <header class="report-head">
      <div>
        <button v-if="customer" class="report-back" type="button" @click="openCustomer()">
          <Icon :svg="strokeIconPaths.chevron" :size="14" /> 客户列表
        </button>
        <div class="report-heading-line">
          <h2>{{ mode === 'common' ? '通用字段管理' : customer?.name ?? '客户字段配置' }}</h2>
          <ReviewMarker change="reportFieldOps" />
        </div>
        <p v-if="customer">客户编码 {{ customer.cid }} · 维护该客户可用的运单字段</p>
        <p v-else>{{ mode === 'common' ? '维护运单报表共用的字段定义、校验及计算规则。' : '选择客户，配置可用的预设项与客户自定义定义。' }}</p>
      </div>
      <button v-if="customer" type="button" class="report-button" @click="previewOpen = true"><Icon :svg="strokeIconPaths.fileCode" :size="16" /> 接口配置预览</button>
    </header>

    <template v-if="mode === 'customer' && !customer">
      <div class="report-toolbar">
        <label class="report-search"><Icon :svg="strokeIconPaths.search" :size="16" /><input v-model="customerSearch" aria-label="搜索客户" placeholder="搜索客户名称或编码" /></label>
        <span class="report-count">{{ visibleCustomers.length }} 个客户</span>
      </div>
      <div class="report-table-scroll" tabindex="0" role="region" aria-label="客户列表">
        <table class="report-table customer-fields-table">
          <thead><tr><th scope="col">客户</th><th scope="col">已启用基础字段</th><th scope="col">已启用计算字段</th><th scope="col">自定义字段</th><th scope="col">操作</th></tr></thead>
          <tbody>
            <tr v-for="item in visibleCustomers" :key="item.id">
              <td><button type="button" class="report-text customer-name" @click="openCustomer(item.id)">{{ item.name }}</button><code>{{ item.cid }}</code></td>
              <td>{{ customerCounts[item.id]!.base }}</td><td>{{ customerCounts[item.id]!.calc }}</td>
              <td>{{ customerCounts[item.id]!.custom }}</td>
              <td><button class="report-button" type="button" :aria-label="`配置${item.name}`" @click="openCustomer(item.id)">配置</button></td>
            </tr>
          </tbody>
        </table>
        <p v-if="!visibleCustomers.length" class="report-empty">没有匹配的客户。</p>
      </div>
    </template>
    <template v-else>
      <div class="report-kinds">
        <nav class="kind-group" aria-label="预设定义">
          <button v-for="item in commonKinds" :key="item" type="button" :aria-pressed="kind === item" @click="pickKind(item)">
            {{ sections[item] }}<span>{{ !customer ? definitions(item).length : definitions(item).filter(row => config.enabledFields.includes(row.id)).length }}</span>
          </button>
        </nav>
        <nav v-if="customer" class="kind-group" aria-label="自定义定义">
          <button v-for="item in customKinds" :key="item" type="button" :aria-pressed="kind === item" @click="pickKind(item)">
            {{ sections[item] }}<span>{{ definitions(item).length }}</span>
          </button>
        </nav>
      </div>
      <div class="report-toolbar">
        <label class="report-search"><Icon :svg="strokeIconPaths.search" :size="16" /><input v-model="search" :aria-label="`搜索${sections[kind]}`" placeholder="搜索名称、编码或描述" /></label>
        <select v-if="isClientField" v-model="enabledFilter" class="report-select" aria-label="启用状态">
          <option value="all">全部状态</option><option value="enabled">已启用</option><option value="disabled">已禁用</option>
        </select>
        <select v-if="kind === 'presetCalc'" v-model="triggerFilter" class="report-select" aria-label="筛选触发条件">
          <option value="all">全部触发方式</option><option v-for="(label, value) in triggerLabels" :key="value" :value="value">{{ label }}</option>
        </select>
        <span class="report-count">{{ visibleRows.length }} 项</span>
        <button v-if="!isClientField" type="button" class="report-button primary" @click="editing = { kind }">
          <Icon :svg="strokeIconPaths.plus" :size="15" /> 新增{{ sections[kind] }}
        </button>
      </div>
      <div class="report-table-scroll" tabindex="0" role="region" :aria-label="sections[kind] + '列表'">
        <table class="report-table definition-table">
          <thead>
            <tr>
              <th scope="col">字段名称</th>
              <th scope="col">描述</th>
              <th v-if="kind === 'customBase' || kind === 'customCalc'" scope="col">对应表名称</th>
              <th v-if="kind === 'presetBase'" scope="col">校验规则</th>
              <th v-if="kind === 'presetCalc'" scope="col">触发条件</th>
              <th v-if="kind !== 'presetBase' && kind !== 'customBase'" scope="col">{{ kind === 'customCalc' ? '计算公式描述' : '计算规则' }}</th>
              <th v-if="isClientField" class="report-control-cell" scope="col">启用状态</th>
              <th v-else class="report-control-cell" scope="col">操作</th>
            </tr>
          </thead>
          <tbody>
            <tr v-for="row in visibleRows" :key="row.id">
              <td class="name-cell"><strong>{{ row.name }}</strong><code>{{ row.code }}</code></td>
              <td class="description-cell">{{ row.description }}</td>
              <td v-if="'table' in row"><code class="table-code">{{ row.table }}</code></td>
              <td v-if="row.kind === 'presetCalc'" class="trigger-cell"><span class="report-tag" :data-trigger="row.trigger">{{ triggerLabels[row.trigger] }}</span><p>{{ row.triggerDetail }}</p></td>
              <td v-if="'validation' in row || 'formula' in row" class="rule-cell">
                <span v-if="'language' in row" class="report-tag formula-mode">{{ row.language }}</span>
                <pre v-if="'language' in row && row.language === 'SQL'">{{ row.formula }}</pre>
                <span v-else>{{ 'validation' in row ? row.validation : row.formula }}</span>
                <details v-if="'ruleSql' in row && row.ruleSql" class="rule-sql-preview">
                  <summary>查看 SQL</summary>
                  <pre>{{ row.ruleSql }}</pre>
                </details>
              </td>
              <td v-if="isClientField" class="report-control-cell">
                <div class="report-switch">
                  <ElSwitch :model-value="config.enabledFields.includes(row.id)" :aria-label="`${row.name}启用状态`" @change="switchField(row, Boolean($event))" />
                  <span :class="{ enabled: config.enabledFields.includes(row.id) }">{{ config.enabledFields.includes(row.id) ? '已启用' : '已禁用' }}</span>
                </div>
              </td>
              <td v-else class="report-control-cell">
                <div class="row-actions">
                  <button type="button" class="report-text" :aria-label="`编辑${row.name}`" @click="editing = { kind, record: row }">编辑</button>
                  <button type="button" class="report-text muted" :aria-label="`移除${row.name}`" @click="removeDefinition(row)">移除</button>
                </div>
              </td>
            </tr>
          </tbody>
        </table>
        <p v-if="!visibleRows.length" class="report-empty">{{ search.trim() || enabledFilter !== 'all' || triggerFilter !== 'all' ? '没有匹配的定义。' : `暂无${sections[kind]}。` }}</p>
      </div>
    </template>
    <div class="report-footnote"><Icon :svg="strokeIconPaths.info" :size="14" /> 演示配置保存在当前浏览器。计算规则与 SQL 用于配置预览。</div>

    <DefinitionEditor v-if="editing" :key="editing.record?.id ?? editing.kind" :kind="editing.kind" :record="editing.record" :customer-id="customer?.id"
      @saved="saveDefinition" @close="editing = undefined" />
    <AppDialog v-if="previewOpen" :model-value="true" title="接口配置预览" width="min(680px, 94vw)" @update:model-value="previewOpen = false">
      <p class="api-caption">包含来源运单号、已启用的预设字段、客户自定义字段及相关规则。</p>
      <pre class="report-json">{{ apiConfig }}</pre>
      <template #footer><ElButton @click="previewOpen = false">关闭</ElButton><ElButton type="primary" @click="downloadConfig">下载 JSON</ElButton></template>
    </AppDialog>
  </section>
</template>

<style scoped src="./reportFields.css"></style>
