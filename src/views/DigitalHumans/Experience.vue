<script setup lang="ts">
import { computed } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import HumanWidget from './HumanWidget.vue';
import { makeBoard, report, type Design } from './model';
const props=defineProps<{design:Design;notice?:string}>();
const data=computed(()=>report(props.design,makeBoard('shipment')));
</script>
<template>
  <div class="dh-experience" :style="{'--dh-accent':design.color}">
    <div v-if="notice" class="dh-notice" role="status"><Icon :svg="icons.info" :size="15"/>{{notice}}</div>
    <div class="dh-host">
      <div class="dh-host-top"><Icon :svg="icons.panels"/><strong>{{design.company}}</strong><span>运输管理</span></div>
      <section class="dh-host-sheet"><small>{{design.projectName}}</small><h3>运输业务概览</h3>
        <table class="dh-table"><thead><tr><th>运输线路</th><th>近 7 天发货量</th></tr></thead><tbody>
          <tr v-for="r in data.rows" :key="r.name"><td>{{r.name}}</td><td>{{r.value}} 单</td></tr>
        </tbody></table>
      </section>
      <HumanWidget :key="design.projectId + ':' + design.name" :design="design"/>
    </div>
  </div>
</template>
