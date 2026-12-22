<script setup lang="ts">
import { computed, ref } from 'vue';
import { ElButton, ElInput } from 'element-plus';
import AppDialog from '@/components/AppDialog.vue';
import type { DriverContact } from './driverContacts';
import type { IssueGroup } from './types';

const props = defineProps<{ group: IssueGroup; contacts: DriverContact[] }>();
const emit = defineEmits<{ close: []; sent: [contact: DriverContact, text: string] }>();
const selected = ref(props.contacts.find(contact => contact.phone)?.plate ?? props.contacts[0]?.plate ?? '');
const writing = ref(false);
const message = ref('');
const contact = computed(() => props.contacts.find(item => item.plate === selected.value));

function compose() {
  if (!contact.value?.phone) return;
  message.value = `师傅您好，车辆 ${contact.value.plate} 在${props.group.place}有一条运输预警。请在安全停靠后核实情况，并向调度反馈。谢谢。`;
  writing.value = true;
}

function send() {
  const text = message.value.trim();
  if (contact.value?.phone && text) emit('sent', contact.value, text);
}
</script>

<template>
  <AppDialog :model-value="true" title="联系司机" width="min(540px, calc(100vw - 28px))" @update:model-value="emit('close')">
    <div class="contact-content">
      <p class="contact-context">{{ group.category }} · {{ group.place }} · {{ group.orderIds.length }} 单</p>
      <p v-if="!contacts.length" class="missing">当前异常没有关联的司机联系方式，请联系承运商调度核实。</p>
      <fieldset v-else class="contact-list">
        <legend>关联车辆与司机</legend>
        <label v-for="item in contacts" :key="item.plate" class="contact-row">
          <input v-model="selected" type="radio" name="employee-driver" :value="item.plate" @change="writing = false" />
          <span><strong>{{ item.name }} · {{ item.plate }}</strong><small>涉及 {{ item.orderIds.length }} 单</small></span>
          <span class="contact-phone">
            <strong>{{ item.phone ?? '手机号待补录' }}</strong>
            <small v-if="item.phone">演示手机号</small>
          </span>
        </label>
      </fieldset>
      <template v-if="writing">
        <label for="employee-sms">短信内容</label>
        <ElInput id="employee-sms" v-model="message" type="textarea" :autosize="{ minRows: 3, maxRows: 6 }" maxlength="300" show-word-limit />
      </template>
      <p v-if="contact?.phone" class="missing">短信在原型内模拟，并记录到当前对话。</p>
    </div>
    <template #footer>
      <ElButton @click="emit('close')">关闭</ElButton>
      <ElButton v-if="!writing" type="primary" :disabled="!contact?.phone" @click="compose">编辑短信</ElButton>
      <ElButton v-else type="primary" :disabled="!message.trim() || !contact?.phone" @click="send">模拟发送短信</ElButton>
    </template>
  </AppDialog>
</template>

<style scoped>
.contact-content { color: #263e4e; display: grid; gap: 10px; }
.contact-context { padding: 8px 10px; background: #f1f6f7; border-radius: 6px; }
.contact-list { display: grid; gap: 6px; }
.contact-list legend { font-weight: 650; padding-bottom: 4px; }
.contact-row { display: grid; grid-template-columns: auto minmax(0, 1fr) auto; align-items: start; gap: 8px; padding: 8px 9px; border: 1px solid #dae7eb; border-radius: 6px; cursor: pointer; }
.contact-row:has(input:checked) { border-color: #8ab5b0; background: #f1f8f6; }
.contact-row input { margin-top: 3px; accent-color: #216761; }
.contact-row small { display: block; color: #5a707d; font-size: 11px; }
.contact-phone { text-align: right; font-variant-numeric: tabular-nums; }
.missing { color: #526976; font-size: 12px; }
</style>
