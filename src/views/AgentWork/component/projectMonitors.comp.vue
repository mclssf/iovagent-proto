<script lang="ts" setup>
import { useRouter } from 'vue-router';
const props=defineProps<{projectId:string}>();const router=useRouter();
</script><template><section class="p-4"><h2>项目事件监听</h2><p>事件采集在项目配置维护，事件研判由本页的任务描述执行。</p><button @click="router.push({path:'/index/projects/detail',query:{projectId:props.projectId,tab:'config'}})">配置监听事件</button><button @click="router.push('/index/events')">查看事件列表</button></section></template>
