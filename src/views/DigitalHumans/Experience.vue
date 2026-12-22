<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import BoardPanel from './BoardPanel.vue';
import type { Design } from './model';
import './studio.css';
const props=defineProps<{design:Design;notice?:string}>();
const selected=defineModel<string>('selectedBoard',{default:''});
const board=computed(()=>props.design.boards.find(b=>b.id===selected.value)||props.design.boards[0]);
</script>
<template>
  <div class="dh-experience" :style="{'--dh-accent':design.color}" :class="{'dh-compact':design.compact}">
    <div v-if="notice" class="dh-notice" role="status"><Icon :svg="icons.info" :size="15"/>{{notice}}</div>
    <div class="dh-host-top"><img v-if="design.logo" :src="design.logo" alt="企业标识" height="24" width="36"/><Icon v-else :svg="icons.panels"/><strong>{{design.company}}</strong><span>{{design.projectName}}</span></div>
    <nav v-if="design.boards.length>1" class="dh-widget-nav" aria-label="功能页面"><button v-for="b in design.boards" :key="b.id" :aria-current="b.id===board?.id" @click="selected=b.id">{{b.name}}</button></nav>
    <div v-if="board" class="dh-board-preview"><BoardPanel :design="design" :board="board"/></div>
    <p v-else class="dh-empty">此版本未配置功能页面</p>
  </div>
</template>
