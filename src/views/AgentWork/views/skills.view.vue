<script setup lang="ts">
import { computed, ref } from 'vue';
import { useRouter } from 'vue-router';
import { Icon } from '@packages/icon';

import AppDialog from '@/components/AppDialog.vue';
import { agentWorkData } from '@/pinia/agentWork';
import { emailDemoMailbox, mailboxSkill } from '@/pinia/projectMailboxes';
import WechatEmployeeDetails from '../component/wechatEmployeeDetails.comp.vue';
import { skillAvatarClass, skillTypeLabels, tabs, useProjectSkills, type ProjectSkill, type SkillTab } from '../projectSkillCatalog';
import { recommendedSkillPrompt } from '../skillPrompts';
import { strokeIconPaths } from '../strokeIconPaths';
import { useAgentWorkNav } from '../useAgentWorkNav';

const work = agentWorkData();
const { goPage } = useAgentWorkNav();
const router = useRouter();
const skills = useProjectSkills();
const activeTab = ref<SkillTab>('all');
const detail = ref<ProjectSkill>();
const mailbox = computed(() => work.currentProject?.mailbox);
const shown = computed(() => skills.value.filter(skill => activeTab.value === 'all' || skill.type === activeTab.value));

function skillLabel(skill: ProjectSkill) {
  return skill.wechatSource ? `${skill.name}（${skill.wechatSource.groupName}）` : skill.name;
}

function summon(skill: ProjectSkill) {
  work.startNewConversation();
  work.agentInput = recommendedSkillPrompt(skill);
  void goPage('agent');
}

function configure(skill: ProjectSkill) {
  void router.push({ name: 'agent-work-project-detail', query: { projectId: work.currentProjectId, tab: 'skills', skill: skill.id } });
}

function openMailboxTask() {
  void goPage('dailyTasks', { projectId: work.currentProjectId, taskId: `email-order-${work.currentProjectId}` });
}
</script>

<template>
  <section class="flex h-full min-h-0 min-w-0 flex-col overflow-hidden rounded-md border border-[#deded9] bg-[#f5f5f3]">
    <header class="flex h-12 shrink-0 items-center gap-2.5 border-b border-[#e2e2dc] bg-white px-4">
      <span class="grid h-7 w-7 place-items-center rounded-md bg-[#f2f2ef] text-slate-700">
        <Icon :svg="strokeIconPaths.zap" :size="16" />
      </span>
      <h1 class="text-sm font-semibold text-slate-950">数字人技能</h1>
    </header>
    <div class="min-h-0 flex-1 overflow-y-auto p-4 sm:p-5">
      <div class="mb-4 flex flex-wrap gap-2" role="group" aria-label="技能分类">
        <button v-for="tab in tabs" :key="tab.id" type="button" :aria-pressed="activeTab === tab.id"
          class="rounded-md px-3 py-1.5 text-sm font-medium text-slate-600 hover:bg-white"
          :class="{ 'bg-white text-slate-950 shadow-sm': activeTab === tab.id }" @click="activeTab = tab.id">{{ tab.label }}</button>
      </div>
      <div v-if="shown.length" class="skills-grid">
        <article v-for="skill in shown" :key="skill.id" :aria-label="skillLabel(skill)" class="skill-card">
          <div class="flex items-start justify-between gap-2.5">
            <div class="flex min-w-0 items-start gap-3">
              <span class="grid h-9 w-9 shrink-0 place-items-center rounded-full" :class="skillAvatarClass(skill)">
                <Icon :svg="skill.icon" :size="17" />
              </span>
              <div class="min-w-0">
                <button v-if="skill.wechatSource" type="button" class="text-left text-sm font-semibold text-slate-950 hover:underline"
                  :aria-label="`查看${skillLabel(skill)}详情`" @click="detail = skill">{{ skill.name }}</button>
                <h2 v-else class="text-sm font-semibold text-slate-950">{{ skill.name }}</h2>
                <p class="mt-1 text-xs text-slate-500">{{ skillTypeLabels[skill.type] }}</p>
              </div>
            </div>
            <span v-if="skill.id === mailboxSkill.id" class="skill-tag" :class="{ 'is-online': mailbox }">{{ mailbox ? '已绑定' : '未绑定' }}</span>
            <button v-else type="button" class="skill-action summon" :aria-label="`召唤 ${skill.name}`" @click="summon(skill)">召唤</button>
          </div>

          <p class="my-3 flex-1 text-xs leading-5 text-slate-600">{{ skill.description }}</p>
          <template v-if="skill.id === mailboxSkill.id">
            <p class="break-all text-sm font-medium">{{ mailbox?.address ?? emailDemoMailbox }}</p>
            <div class="mt-2 flex flex-wrap items-center justify-between gap-2">
              <span class="text-xs text-slate-500">项目邮箱 · 订单邮件处理</span>
              <button v-if="mailbox" type="button" class="skill-action" @click="openMailboxTask">查看任务</button>
              <button v-else type="button" class="skill-action summon" :disabled="!work.currentProjectId" @click="configure(skill)">绑定邮箱</button>
            </div>
          </template>
          <div v-else class="flex flex-wrap items-center gap-2">
            <span class="skill-tag">{{ skill.wechatSource ? skill.wechatSource.acquisitionMethod : skillTypeLabels[skill.type] }}</span>
            <span v-if="skill.wechatSource" class="skill-tag" :class="skill.wechatSource.onlineStatus === 'online' ? 'is-online' : 'is-offline'">
              {{ skill.wechatSource.onlineStatus === 'online' ? '微信在线' : '微信离线' }}
            </span>
            <span v-else class="skill-tag">{{ skill.usage }}</span>
            <button v-if="skill.wechatSource" type="button" class="skill-action ml-auto" @click="detail = skill">查看详情</button>
            <button v-else-if="skill.usage === '需登录'" type="button" class="skill-action ml-auto" :disabled="!work.currentProjectId" @click="configure(skill)">连接系统</button>
          </div>
        </article>
      </div>
      <p v-else class="py-16 text-center text-sm text-slate-500">暂无该分类的技能</p>
    </div>

    <AppDialog v-if="detail?.wechatSource" :model-value="true" title="群消息录单员" width="580px" @update:model-value="detail = undefined">
      <WechatEmployeeDetails :source="detail.wechatSource" />
      <template #footer><button type="button" class="skill-action" @click="detail = undefined">关闭</button></template>
    </AppDialog>
  </section>
</template>

<style scoped>
.skills-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(100%, 272px), 1fr)); gap: 12px; }
.skill-card { display: flex; flex-direction: column; min-height: 156px; min-width: 0; padding: 14px; background: #fff; border: 1px solid #e2e2dc; border-radius: 8px; }
.skill-tag { background: #f1f1ef; border-radius: 4px; padding: 2px 6px; color: #475569; font-size: 11px; }
.skill-tag.is-online { color: #166346; background: #e8f5ee; }
.skill-tag.is-offline { color: #874d09; background: #fff0d0; }
.skill-action { border: 1px solid #deded9; border-radius: 5px; padding: 4px 8px; color: #334155; font-size: 12px; white-space: nowrap; }
.skill-action:hover { background: #f7f7f5; }
.skill-action:disabled { opacity: .55; cursor: default; }
.skill-action.summon { color: #fff; background: #222b3a; border-color: #222b3a; }
.skill-action.summon:hover { background: #38475b; }
</style>
