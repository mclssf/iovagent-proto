<script lang="ts" setup>
import { provide, ref } from 'vue';
import { ElConfigProvider, ElLoading } from 'element-plus';
import zhCn from 'element-plus/es/locale/lang/zh-cn';

import { useShuzirenSystemStore } from './store/modules/project';

import ReviewTools from './views/PrototypeReview/ReviewTools.vue';
import { changeVisibilityKey } from './views/PrototypeReview/state';

const showChanges = ref(false);
const showDocument = ref(false);
provide(changeVisibilityKey, showChanges);

const shuzirenSystem = useShuzirenSystemStore();
const vLoading = ElLoading.directive;
</script>

<template>
  <ElConfigProvider :locale="zhCn">
    <div class="prototype-workspace" :class="{ 'has-review-docs': showDocument }">
      <div class="prototype-preview" v-loading="shuzirenSystem.pageLoading">
        <RouterView />
      </div>
      <ReviewTools v-model:show-changes="showChanges" v-model:opened="showDocument" />
    </div>
  </ElConfigProvider>
</template>

<style lang="scss">
html,
body {
  width: 100vw;
  height: 100vh;
  min-width: 1280px;
  margin: 0;
  color: #172033;
  background: #f5f7fb;
  font-family:
    Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, 'Segoe UI', 'PingFang SC', 'Microsoft YaHei', sans-serif;
  touch-action: manipulation;
}
body {
  --review-sidebar-width: 0px;
}
html:has(.has-review-docs), body:has(.has-review-docs) {
  min-width: 0;
}
body:has(.has-review-docs) {
  --review-sidebar-width: min(380px, 42vw);
}
.prototype-workspace {
  display: flex;
  width: 100%;
  height: 100%;
}
.prototype-preview {
  position: relative;
  flex: 1 1 0;
  min-width: 0;
}
.has-review-docs .prototype-preview {
  container: prototype-preview / inline-size;
  overflow: auto;
}
body:has(.has-review-docs) .el-overlay,
body:has(.has-review-docs) .el-overlay-dialog {
  right: var(--review-sidebar-width);
}
#app {
  width: 100%;
  height: 100%;
}
</style>
