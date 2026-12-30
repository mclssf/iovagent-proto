<script setup lang="ts">
import {computed} from 'vue';
import {type Binding,type RecordRow,summarize,percent} from './customFlow';
const props=defineProps<{rows:RecordRow[];binding:Binding;draft?:boolean}>();
const s=computed(()=>summarize(props.rows,props.binding));
</script>
<template>
<section class="compare">
  <div class="tiles">
    <div>运单总数<strong>{{s.total}}</strong></div>
    <div>异常运单<strong style="color:#b55030">{{s.abnormal}}</strong></div>
    <div v-if="binding.enabled[1]">到货及时率<strong>{{draft?'待补充':percent(s.onTime,s.arrived)}}</strong></div>
    <div v-if="binding.enabled[2]">高价值运单占比<strong>{{draft?'待确认':percent(s.high,s.priced)}}</strong></div>
  </div>
  <div class="grids">
    <div v-if="binding.enabled[0]"><b>商品品类分布</b>
      <p v-if="draft">待关联商品品类</p><p v-else-if="!s.classified">暂无品类数据</p>
      <div v-else v-for="[name,n] in s.categories" :key="name" class="line"><span>{{name}}</span><em><i :style="{width:percent(n,s.classified)}"/></em>{{n}} 单 · {{percent(n,s.classified)}}</div>
    </div>
    <div v-if="binding.enabled[1]"><b>承运商到货及时率</b>
      <p v-if="draft">待关联预计和实际到货时间</p><p v-else-if="!s.arrived">暂无有效到货记录</p>
      <div v-else v-for="[name,c] in s.carriers" :key="name" class="line"><span>{{name}}</span><em><i :style="{width:percent(c.ok,c.n)}"/></em>{{c.ok}} / {{c.n}} · {{percent(c.ok,c.n)}}</div>
    </div>
  </div>
</section>
</template>
<style scoped>
.compare{margin:14px 0}.tiles,.grids{display:grid;grid-template-columns:repeat(auto-fit,minmax(min(135px,100%),1fr));gap:10px}
.tiles>div{background:#f1f7f5;color:#506660;padding:12px;border-radius:6px;font-size:12px}
strong{color:#184c43;display:block;margin-top:6px;font-size:20px}
.grids{grid-template-columns:repeat(auto-fit,minmax(min(290px,100%),1fr));margin:14px 0}
.grids>div{max-height:180px;overflow:auto;padding:12px;border:1px solid #e4ebe8;border-radius:6px}
p{color:#748981;text-align:center;padding:26px 0;background:#f8faf9;margin:10px 0 0}
.line{display:flex;align-items:center;gap:10px;margin-top:10px;font-size:12px}
span{width:70px;overflow-wrap:anywhere}em{flex:1;background:#eef3f1}i{display:block;height:7px;background:var(--dh-accent,#23796a)}
</style>
