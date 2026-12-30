<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { Icon } from '@packages/icon';
import { strokeIconPaths as icons } from '../AgentWork/strokeIconPaths';
import { copy, type Board, type Message } from './model';
import { lookup, related, standard } from './metricReview';

const props = defineProps<{ board: Board; editable: boolean }>();
const emit = defineEmits<{
  finish: [board: Board, messages: Message[]];
}>();

const draft = ref(copy(props.board));
const reviewingSuggestions=defineModel<boolean>('reviewingSuggestions',{default:false});
const suggestions=computed(()=>related(draft.value).map(name=>standard(lookup(name))));
const selectedCodes=ref<number[]>([]);
watch(reviewingSuggestions,open=>{if(open)selectedCodes.value=[];});
function addSuggestions(){
  const additions=suggestions.value.filter(m=>selectedCodes.value.includes(m.code)).map(m=>({...m,confirmed:true}));
  if(!additions.length)return;
  draft.value.requirements.push(...additions);
  if(draft.value.format==='列表')draft.value.format='报表及运单列表';
  reviewingSuggestions.value=false;
  draft.value.reviewed=false;
  const names=additions.map(m=>m.name);
  emit('finish',copy(draft.value),[{role:'user',text:'添加推荐指标：'+names.join('、')}]);
}
watch(()=>props.board,board=>{
  draft.value=copy(board);
  reviewingSuggestions.value=false;
},{immediate:true});
</script>
<template>
  <section v-if="editable&&reviewingSuggestions" class="follow">
    <header><Icon :svg="icons.info" :size="14"/>指标推荐</header>
      <div class="question">
        <h3>其他推荐指标</h3>
        <p class="recommend-note">以下 {{suggestions.length}} 项与当前指标同类，请选择要添加的指标。</p>
        <div class="context">
          <article v-for="m in suggestions" :key="m.code">
            <label class="choice"><input v-model="selectedCodes" type="checkbox" :value="m.code"/><b>{{m.name}}</b></label>
            <p>{{m.rule}}</p>
          </article>
        </div>
      </div>
      <footer><button @click="reviewingSuggestions=false">返回</button><button class="next"  :disabled="!selectedCodes.length" @click="addSuggestions">添加所选</button></footer>
  </section>
</template>
<style scoped>
.choice{margin:0}
.next:disabled{opacity:.5;cursor:not-allowed}

.follow{width:100%;flex:none;border:1px solid #dce1e8;box-shadow:0 4px 14px #19273a14;border-radius:16px;background:white;overflow:hidden;font-size:13px;color:#18263b;line-height:1.55}
header,footer,label{display:flex;align-items:center;gap:9px}
header{padding:6px 12px;color:#62738a;background:#f8f9fb;border-bottom:1px solid #e4e8ef;font-size:12px}
header button:first-of-type{margin-left:auto}svg{width:14px;height:14px}
.follow{display:flex;flex-direction:column;max-height:100%;box-sizing:border-box}
header,footer{flex:none}
.question{padding:8px 12px 0;min-height:0;overflow:auto}
.question:not(.missing){display:flex;flex-direction:column}
.question:not(.missing)>:not(.context){flex:none}
h3{font-size:14px;margin:0 0 8px;font-weight:500}
.context{min-height:0;max-height:clamp(200px,36dvh,420px);overflow:auto;overflow-wrap:anywhere;font-size:12px;color:#516075;background:#f7f9fc;padding:9px;border-radius:8px}
.question:not(.missing)>.context{min-height:48px}
article+article{border-top:1px solid #dee5ef;margin-top:5px;padding-top:5px}
article span{float:right;color:#87601b}p{margin:4px 0}
label{margin-top:6px;cursor:pointer}
input[type=radio]{width:16px;height:16px;flex:none;appearance:auto;accent-color:#215bfa}
input:not([type]),textarea{width:100%;min-width:0;border:1px solid #d7dee7;border-radius:8px;background:white;padding:7px 10px}
footer{justify-content:flex-end;padding:7px 12px;gap:14px;flex-wrap:wrap}
.next{background:#2058ef;color:white;padding:5px 12px;border-radius:6px}
[role=alert]{color:#b23b23}
.missing{overflow-wrap:anywhere}
.missing label{display:grid;grid-template-columns:58px minmax(0,1fr);gap:6px}
.missing select{padding:6px;border:1px solid #d7dee7;border-radius:6px}
.missing p{font-size:13px;color:#53647a}
.missing .context{margin-top:10px}
.missing .warning,.missing [role=alert]{color:#984508;background:#fff6e8;border-radius:8px;padding:10px}
.recommend-entry{flex:none;margin:12px 16px 0;border-top:1px solid #e4e8ef;padding-top:10px}
.recommend-entry button{display:flex;align-items:center;gap:4px;color:#2058ef;font-size:13px}
.recommend-note{margin:0 0 10px;color:#516075}
@container conversation (min-width:580px){
  article{display:grid;grid-template-columns:minmax(150px,36%) minmax(0,1fr);align-items:baseline;gap:10px}
  article p{margin:0}
}
@container conversation (max-width:380px){
  footer{gap:8px;padding:6px 8px}
}
</style>
