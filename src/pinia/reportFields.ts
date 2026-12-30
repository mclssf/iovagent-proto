import { defineStore } from 'pinia';
import { browserUuid } from '@/utils/browserUuid';
import {
  initialCustomerFields, initialPresets, loadPresetSql,
  type CustomerReportFields, type Definition, type DefinitionInput, type PresetDefinition, type CustomDefinition,
} from '@/views/AgentOps/ReportFields/catalog';

const reportFieldsNamespace = import.meta.env.VITE_APP_NAMESPACE === 'prototype-library-v32' ? 'v32' : 'v31';
const storageKey = `iovagent-${reportFieldsNamespace}-report-fields-v2`;
const previousStorageKey = `iovagent-${reportFieldsNamespace}-report-fields-v1`;
interface ReportFieldState {
  presets: PresetDefinition[];
  customers: Record<string, CustomerReportFields>;
}

const emptyCustomer = (): CustomerReportFields => ({ enabledFields: [], custom: [] });

function readState(): ReportFieldState {
  try {
    const stored = JSON.parse(localStorage.getItem(storageKey) ?? localStorage.getItem(previousStorageKey) ?? 'null') as ReportFieldState | null;
    if (stored && Array.isArray(stored.presets) && stored.customers) {
      const presets = stored.presets.filter(row => row.kind === 'presetBase' || row.kind === 'presetCalc').map(loadPresetSql);
      const ids = new Set(presets.map(row => row.id));
      const customers = Object.fromEntries(Object.entries(stored.customers).map(([id, config]) => [id, {
        enabledFields: config.enabledFields.filter(fieldId => ids.has(fieldId)),
        custom: config.custom.filter(row => row.kind === 'customBase' || row.kind === 'customCalc'),
      }]));
      return { presets, customers };
    }
  } catch { /* Fall back to the demo catalog if storage is unavailable. */ }
  return { presets: structuredClone(initialPresets), customers: initialCustomerFields() };
}

export const useReportFields = defineStore('report-fields', {
  state: readState,
  actions: {
    forCustomer(id: string): CustomerReportFields {
      return this.customers[id] ?? emptyCustomer();
    },
    persist() {
      try { localStorage.setItem(storageKey, JSON.stringify(this.$state)); }
      catch { return false; }
      return true;
    },
    saveDefinition(input: DefinitionInput, customerId?: string, id?: string) {
      const name = input.name.trim();
      const code = input.code.trim();
      const description = input.description.trim();
      if (!name || !description) return '请填写名称和描述。';
      if (!/^[a-zA-Z][a-zA-Z0-9_]*$/.test(code)) return '编码须以字母开头，可包含字母、数字和下划线。';
      if ('formula' in input && !input.formula.trim()) return '请填写计算规则或公式。';
      if ('validation' in input && !input.validation.trim()) return '请填写校验规则。';
      if ('triggerDetail' in input && !input.triggerDetail.trim()) return '请填写触发条件说明。';
      if ('table' in input && !input.table.trim()) return '请填写对应表名称。';

      const custom = input.kind === 'customBase' || input.kind === 'customCalc';
      if (custom !== Boolean(customerId)) return '请核对定义的管理范围。';
      const entries = customerId ? this.forCustomer(customerId).custom : this.presets;
      const existing = entries.find(item => item.id === id);
      if (id && (!existing || existing.kind !== input.kind)) return '该定义已变更，请重新打开。';
      const related = customerId ? [...entries, ...this.presets] : entries;
      if (related.some(item => item.id !== id && item.code.toLowerCase() === code.toLowerCase())) return '该编码已存在。';
      if (!customerId && Object.values<CustomerReportFields>(this.customers).some(customer => customer.custom.some(item => item.code.toLowerCase() === code.toLowerCase()))) {
        return '该编码已被客户自定义，请使用其他编码。';
      }

      const record: Definition = { ...input, id: id ?? browserUuid(), name, code, description };
      if ('formula' in record) record.formula = record.formula.trim();
      if ('validation' in record) record.validation = record.validation.trim();
      if ('ruleSql' in record) record.ruleSql = record.ruleSql?.trim();
      if ('triggerDetail' in record) record.triggerDetail = record.triggerDetail.trim();
      if ('table' in record) record.table = record.table.trim();
      if (customerId && (record.kind === 'customBase' || record.kind === 'customCalc')) {
        const config = this.customers[customerId] ??= emptyCustomer();
        config.custom = existing ? config.custom.map(item => item.id === id ? record : item) : [...config.custom, record];
      } else if (record.kind === 'presetBase' || record.kind === 'presetCalc') {
        this.presets = existing ? this.presets.map(item => item.id === id ? record : item) : [...this.presets, record];
      }
      return '';
    },
    presetInUse(id: string) {
      return Object.values<CustomerReportFields>(this.customers).some(customer => customer.enabledFields.includes(id));
    },
    removeDefinition(id: string, customerId?: string) {
      if (customerId) {
        const config = this.customers[customerId];
        if (config) config.custom = config.custom.filter(item => item.id !== id);
      } else {
        if (this.presetInUse(id)) return '还有客户在使用该定义，请先检查客户配置。';
        this.presets = this.presets.filter(item => item.id !== id);
      }
      return '';
    },
    setEnabled(customerId: string, fieldId: string, enabled: boolean) {
      if (!this.presets.some(item => item.id === fieldId)) return;
      const config = this.customers[customerId] ??= emptyCustomer();
      config.enabledFields = enabled ? [...new Set([...config.enabledFields, fieldId])] : config.enabledFields.filter(id => id !== fieldId);
    },
  },
});
