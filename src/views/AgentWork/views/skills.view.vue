<script setup lang="ts">
import { agentWorkData } from '@/pinia/agentWork';
import type { ProjectSkill } from '../projectSkillCatalog';
import { useAgentWorkNav } from '../useAgentWorkNav';
import { recommendedSkillPrompt } from '../skillPrompts';
import ProjectSkills from './projectCreate.view.vue';

const store = agentWorkData();
const { goPage } = useAgentWorkNav();
function summon(skill:ProjectSkill){
  if (!store.currentProject.skillIds?.includes(skill.id)) return;
  store.startNewConversation(recommendedSkillPrompt(skill));
  goPage('agent');
}
</script>

<template>
  <ProjectSkills catalog-only @summon="summon" />
</template>
