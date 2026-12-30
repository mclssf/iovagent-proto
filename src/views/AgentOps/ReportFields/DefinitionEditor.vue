<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton } from 'element-plus';
import PresetSqlEditor from './PresetSqlEditor.vue';
import AppDialog from '@/components/AppDialog.vue';
import { useReportFields } from '@/pinia/reportFields';
import { sections, triggerLabels, type Definition, type DefinitionInput, type DefinitionKind, type RuleLanguage, type TriggerKind } from './catalog';

const props = defineProps<{ kind: DefinitionKind; record?: Definition; customerId?: string }>();
const emit = defineEmits<{ close: []; saved: [] }>();
const store = useReportFields();
const existing = props.record;
const name = ref(existing?.name ?? '');
const code = ref(existing?.code ?? '');
const description = ref(existing?.description ?? '');
const ruleSql = ref(existing && 'ruleSql' in existing ? existing.ruleSql ?? '' : '');
const validation = ref(existing && 'validation' in existing ? existing.validation : '');
const trigger = ref<TriggerKind>(existing && 'trigger' in existing ? existing.trigger : 'event');
const triggerDetail = ref(existing && 'triggerDetail' in existing ? existing.triggerDetail : '');
const formula = ref(existing && 'formula' in existing ? existing.formula : '');
const language = ref<RuleLanguage>(existing && 'language' in existing ? existing.language : '自然语言');
const table = ref(existing && 'table' in existing ? existing.table : '');
const error = ref('');
const presetKind = computed(() => props.kind === 'presetBase' || props.kind === 'presetCalc' ? props.kind : undefined);
const triggerHints: Record<TriggerKind, string> = {
  event: '例如实际到货事件补录、预计到货时间更正',
  schedule: '例如每天 02:00（Asia/Shanghai）补算前一日变更',
  dynamic: '例如报表查询时按当前有效运单数据计算',
};

function save() {
  const common = { name: name.value, code: code.value, description: description.value };
  const rule = { formula: formula.value };
  const kind = props.kind;
  let input: DefinitionInput;
  switch (kind) {
    case 'presetBase': input = { ...common, kind, validation: validation.value, ruleSql: ruleSql.value }; break;
    case 'presetCalc': input = { ...common, kind, ...rule, trigger: trigger.value, triggerDetail: triggerDetail.value, ruleSql: ruleSql.value }; break;
    case 'customBase': input = { ...common, kind, table: table.value }; break;
    case 'customCalc': input = { ...common, kind, table: table.value, ...rule, language: language.value }; break;
  }
  error.value = store.saveDefinition(input, props.customerId, existing?.id);
  if (!error.value) emit('saved');
}
</script>

<template>
  <AppDialog :model-value="true" :title="`${existing ? '编辑' : '新增'}${sections[kind]}`" :width="presetKind ? 'min(760px, 94vw)' : 'min(600px, 94vw)'" @update:model-value="emit('close')">
    <form id="report-definition-form" class="definition-form" @submit.prevent="save">
      <div class="definition-pair">
        <label>字段名称<input v-model="name" required maxlength="60" /></label>
        <label>字段编码<input v-model="code" :readonly="Boolean(existing)" required maxlength="64" placeholder="例如 arrivalDeviation" /></label>
      </div>
      <label>描述<textarea v-model="description" required rows="2" maxlength="1000" /></label>
      <label v-if="kind === 'presetBase'">校验规则<textarea v-model="validation" required rows="3" maxlength="2000" placeholder="填写类型、格式、范围、缺失和错误处理" /></label>
      <template v-if="kind === 'presetCalc'">
        <label>触发条件
          <select v-model="trigger"><option v-for="(label, value) in triggerLabels" :key="value" :value="value">{{ label }}</option></select>
        </label>
        <label>触发说明<textarea v-model="triggerDetail" required rows="2" maxlength="1000" :placeholder="triggerHints[trigger]" /></label>
      </template>
      <label v-if="kind === 'customBase' || kind === 'customCalc'">对应表名称<input v-model="table" required maxlength="128" placeholder="例如 waybill_extension" /></label>
      <label v-if="kind === 'customCalc'">描述方式
        <select v-model="language"><option>自然语言</option><option>SQL</option></select>
      </label>
      <label v-if="kind !== 'presetBase' && kind !== 'customBase'">
        {{ kind === 'customCalc' ? '计算公式描述' : '计算规则' }}
        <textarea v-model="formula" required rows="3" maxlength="6000" :class="{ 'sql-rule': language === 'SQL' }"
          :placeholder="language === 'SQL' ? '填写 SQL 表达式' : '填写运算口径、依赖与缺失处理'" />
      </label>
      <PresetSqlEditor v-if="presetKind" v-model="ruleSql" :kind="presetKind" :name="name" :code="code"
        :description="description" :rule="kind === 'presetBase' ? validation : formula" />
      <p v-if="error" class="definition-error" role="alert">{{ error }}</p>
    </form>
    <template #footer>
      <ElButton @click="emit('close')">取消</ElButton>
      <ElButton type="primary" native-type="submit" form="report-definition-form">保存定义</ElButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.definition-form { display: grid; gap: 13px; max-height: 62vh; overflow-y: auto; padding: 2px 4px; }
.definition-pair { display: grid; grid-template-columns: repeat(2, minmax(0, 1fr)); gap: 12px; }
.definition-form label { display: grid; gap: 5px; color: #334155; font-size: 13px; font-weight: 600; }
.definition-form input, .definition-form textarea, .definition-form select { width: 100%; padding: 7px 9px; border: 1px solid #d9e1e5; border-radius: 5px; background: #fff; color: #172b37; font-weight: 400; }
.definition-form input[readonly] { background: #f3f6f6; color: #475569; }
.definition-form :is(input, textarea, select):focus { outline: 2px solid #377e75; outline-offset: 1px; }
.definition-form .sql-rule { font-family: 'IBM Plex Mono', ui-monospace, monospace; }
.definition-error { color: #a03830; }
@media (max-width: 500px) { .definition-pair { grid-template-columns: 1fr; } }
</style>
