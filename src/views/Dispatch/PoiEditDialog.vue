<script setup lang="ts">
import { computed } from 'vue';
import { agentWorkData } from '@/pinia/agentWork';
import LoadingPlaceEditDialog from '@/views/AgentWork/views/knowledgeBase/LoadingPlaceEditDialog.vue';
import { placeType, usePoiDemo, type PoiStop } from './poiDemo';

const props = defineProps<{ point: PoiStop }>();
const emit = defineEmits<{ close: [] }>();
const poi = usePoiDemo();
const projectId = agentWorkData().currentProjectId;
const record = computed(() => poi.records.find(place => place.id === poi.placeId(props.point.key)));
</script>

<template>
  <LoadingPlaceEditDialog v-if="record" :kind="placeType(point.role)" :record="record" :project-id="projectId"
    from-document @close="emit('close')" />
</template>
