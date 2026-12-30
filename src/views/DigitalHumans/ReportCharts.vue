<script setup lang="ts">
import { computed, ref } from 'vue';
import type { waybill_query } from './waybillData';

import type { PageStyle } from './pageStyle';

type Metric = ReturnType<typeof waybill_query>['metrics'][number];
const props = defineProps<{ metrics: Metric[]; appearance: PageStyle; thumbnail?: boolean }>();
const isPie = computed(() => props.appearance.share === '饼图');
const palette = ['#257dba','#dfa039','#8c75cd','#36aca3','#226957'];
const singles = computed(() => props.metrics.filter(m => !m.bars));
const series = computed(() => props.metrics.filter(m => m.bars));

// Only mutually exclusive categories with a common unit may share a ring.
const partitions = [
  { title:'运单状态', codes:[2,3,4,5,6], colors:palette },
  { title:'风险状态', codes:[7,8,9], colors:['#db5b4d','#efac40','#279883'] },
  { title:'是否入网 · 运单', codes:[10,11], colors:['#268e83','#edb353'] },
  { title:'是否入网 · 车辆', codes:[12,13], colors:['#497bd4','#a48ad9'] }
];
const highlighted = ref<Record<string,number>>({});
const rings = computed(() => partitions.flatMap(group => {
  const rows = group.codes.map(code => singles.value.find(m => m.code === code));
  if (rows.some(m => !m)) return [];
  const total = rows.reduce((sum,m) => sum + Number(m.value),0);
  const shipmentTotal = singles.value.find(m => m.code === 1);
  if (group.codes.includes(2) && shipmentTotal && total !== shipmentTotal.value) return [];
  let offset = 0;
  const slices = rows.map((m,i) => {
    const size = total ? Number(m.value) / total * 100 : 0;
    const slice = { ...m, size, offset, color:group.colors[i] };
    offset += size;
    return slice;
  });
  const current = slices.find(s => s.code === highlighted.value[group.title]) ||
    slices.reduce((a,b) => a.size >= b.size ? a : b);
  return [{ title:group.title, slices, current, total }];
}));
const stats = computed(() => singles.value.filter(m =>
  !rings.value.some(g => g.slices.some(s => s.code === m.code))));
const count = computed(() => rings.value.length + series.value.length);
const miniRings = computed(() => rings.value.slice(0, 2));
const miniSeries = computed(() => series.value.slice(0, 2 - miniRings.value.length));
</script>

<template>
  <div v-if="thumbnail" class="mini-charts" aria-hidden="true">
    <div v-if="stats.length" class="mini-stats">
      <div v-for="m in stats.slice(0,3)" :key="m.code">
        <span><i v-if="m.code === 23 || m.code === 2"/>{{m.name}}</span>
        <b>{{m.value}} <small>{{m.unit}}</small></b>
      </div>
    </div>
    <div class="mini-plots">
      <div v-for="ring in miniRings" :key="ring.title" class="mini-ring">
        <span class="mini-label">{{ring.title}}</span>
        <div class="mini-ring-body">
          <div class="mini-donut">
            <svg viewBox="0 0 100 100" :class="{'mini-pie':isPie}">
              <circle cx="50" cy="50" r="36" stroke="var(--paper)"/>
              <circle v-for="slice in ring.slices" :key="slice.code" cx="50" cy="50" r="36" pathLength="100"
                :stroke="slice.color" :stroke-dasharray="slice.size+' 100'" :stroke-dashoffset="-slice.offset"/>
            </svg>
            <b v-if="!isPie">{{ring.current.size.toFixed(1)}}%</b>
          </div>
          <ul class="mini-legend">
            <li v-for="slice in ring.slices" :key="slice.code">
              <i :style="{background:slice.color}"/><span>{{slice.name}}</span><b>{{slice.value}}</b>
            </li>
          </ul>
        </div>
      </div>
      <div v-for="m in miniSeries" :key="m.code" class="mini-series">
        <span class="mini-label">{{m.name}}</span>
        <div v-if="(m.code===15 || m.code===30) && appearance.distribution==='柱状图'" class="mini-columns">
          <div v-for="(row,i) in m.bars.slice(0,5)" :key="row.label">
            <i :style="{height:100*row.value/m.max+'%',background:palette[i]}"><b>{{row.value}}</b></i>
            <span>{{row.label}}</span>
          </div>
        </div>
        <div v-else class="mini-rank" :class="{dots:appearance.rank==='棒棒糖图'}">
          <div v-for="row in m.bars.slice(0,4)" :key="row.label">
            <span class="mini-rank-row"><span>{{row.label}}</span><b>{{row.value}} {{m.unit}}<template v-if="row.vehicles != null"> · {{row.vehicles}} 辆</template></b></span>
            <div class="mini-track"><i :style="{width:100*row.value/m.max+'%'}"/></div>
          </div>
        </div>
      </div>
    </div>
  </div>
  <section v-else class="charts">
    <div v-if="stats.length" class="stats">
      <div v-for="m in stats" :key="m.code">
        <span v-if="m.code===23 || m.code===2" class="signal" aria-hidden="true"/>
        {{m.name}}<small v-if="m.code===23 || m.code===2"> · 当前</small>
        <div><b>{{typeof m.value==='number' ? m.value.toLocaleString('zh-CN') : m.value}}</b> {{m.unit}}</div>
      </div>
    </div>
    <div class="plots" :class="{ single:appearance.columns===1, double:appearance.columns===2 && count>1, triple:appearance.columns===3 || (!appearance.columns && count===3) }">
      <section v-for="ring in rings" :key="ring.title">
        <h4>{{ring.title}}</h4>
        <div class="split" :class="{pie:isPie}">
          <div v-if="appearance.share!=='占比条形图'" class="donut">
          <svg class="donut-chart" viewBox="0 0 120 120" aria-hidden="true">
            <circle cx="60" cy="60" :r="isPie ? 28 : 46" stroke="#edf1f3"/>
            <circle v-for="s in ring.slices" :key="s.code" cx="60" cy="60" :r="isPie ? 28 : 46"
              @mouseenter="highlighted[ring.title]=s.code" @click="highlighted[ring.title]=s.code"
              :stroke="s.color" pathLength="100" :stroke-dasharray="s.size+' 100'" :stroke-dashoffset="-s.offset">
              <title>{{s.name}} {{s.value}} {{s.unit}}</title>
            </circle>
          </svg>
          <div v-if="ring.total && !isPie" class="ratio"><b>{{Number(ring.current.size.toFixed(1))}}%</b>{{ring.current.name.replace(/运单数$|车辆数$/, '')}}</div>
          </div>
          <div class="legend" :class="{horizontal:appearance.share==='占比条形图'}">
            <button v-for="s in ring.slices" :key="s.code" type="button"
              :aria-pressed="s.code===ring.current.code" @mouseenter="highlighted[ring.title]=s.code"
              @focus="highlighted[ring.title]=s.code" @click="highlighted[ring.title]=s.code">
              <span v-if="appearance.share==='占比条形图'" class="share-bar" :style="{background:s.color,width:s.size+'%'}"/>
              <i :style="{background:s.color}"/>{{s.name}}<small v-if="appearance.share!=='环形图' && ring.total">{{Number(s.size.toFixed(1))}}%</small><b>{{s.value}} {{s.unit}}</b>
            </button>
          </div>
        </div>
      </section>
      <section v-for="m in series" :key="m.code" :style="{'--series':palette[m.code%5]}">
        <h4>{{m.name}}</h4>
        <p v-if="!m.bars.length">暂无数据</p>
        <div v-else-if="(m.code===15 || m.code===30) && appearance.distribution==='柱状图'" class="columns">
          <div v-for="(r,i) in m.bars" :key="r.label">
            <i :style="{height:100*r.value/m.max+'%',background:palette[i%5]}"><b>{{r.value}}{{m.unit}}</b></i>
            <span>{{r.label}}</span>
          </div>
        </div>
        <div v-else class="rank" :class="{dots:appearance.rank==='棒棒糖图'}">
          <div v-for="r in m.bars" :key="r.label">
            <div>{{r.label}}<b>{{r.value}} {{m.unit}}<template v-if="r.vehicles!=null"> · {{r.vehicles}} 辆</template></b></div>
            <div class="track"><i :style="{width:100*r.value/m.max+'%'}"/></div>
          </div>
        </div>
      </section>
    </div>
  </section>
</template>

<style scoped>
.mini-charts{display:grid;gap:1.45cqw;color:var(--tone);font-variant-numeric:tabular-nums}
.mini-stats,.mini-plots{display:flex;gap:1.45cqw;min-width:0}
.mini-stats>div{flex:1;min-width:0;background:color-mix(in srgb,var(--paper) 72%,#fff);border-radius:2px;padding:1cqw 1.35cqw;line-height:1.15}
.mini-stats span,.mini-label{display:block;overflow:hidden;white-space:nowrap;text-overflow:ellipsis;font-size:1.78cqw;color:#435761}
.mini-label{font-weight:600;color:#32454f}
.mini-stats span i{display:inline-block;width:1.15cqw;height:1.15cqw;margin-right:.65cqw;border-radius:50%;background:var(--tone);vertical-align:middle}
.mini-stats b{display:block;font-size:2.57cqw;margin-top:.6cqw;white-space:nowrap}
.mini-stats small{font-size:.64em;font-weight:400}
.mini-plots>div{flex:1;min-width:0;height:24cqw;display:grid;grid-template-rows:auto minmax(0,1fr);gap:.85cqw;padding:1.2cqw;border:1px solid color-mix(in srgb,var(--paper) 72%,#fff);border-radius:3px}
.mini-plots:first-child>div{height:31cqw}
.mini-ring-body{display:grid;grid-template-columns:45% minmax(0,1fr);gap:1cqw;align-items:center}
.mini-donut{position:relative;min-width:0;width:100%;max-width:17cqw;justify-self:center}
.mini-plots:first-child .mini-donut{max-width:21cqw}
.mini-donut svg{display:block;width:100%;transform:rotate(-90deg);fill:none;stroke-width:17}
.mini-donut svg.mini-pie{stroke-width:31}
.mini-donut b{position:absolute;inset:0;display:grid;place-items:center;color:#304450;font-size:1.83cqw}
.mini-legend{display:grid;gap:.75cqw;list-style:none;padding:0;margin:0;min-width:0;font-size:1.54cqw;color:#455763}
.mini-legend li{display:grid;grid-template-columns:1.1cqw minmax(0,1fr) auto;align-items:center;gap:.55cqw}
.mini-legend i{width:1.05cqw;height:1.05cqw;border-radius:50%}
.mini-legend span,.mini-rank-row>span,.mini-columns span{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.mini-rank{min-height:0;display:grid;align-content:space-evenly;gap:.45cqw}
.mini-rank-row{display:flex;justify-content:space-between;gap:1cqw;color:#516470;font-size:1.54cqw;line-height:1.05}
.mini-rank-row b{flex:none;font-weight:600}
.mini-track{height:1cqw;margin-top:.45cqw;background:color-mix(in srgb,var(--paper) 75%,#fff);border-radius:2px}
.mini-track i{display:block;height:100%;background:var(--tone);border-radius:2px}
.mini-rank.dots i{position:relative;height:1px;top:50%}
.mini-rank.dots i::after{content:'';position:absolute;right:0;top:50%;width:1.6cqw;height:1.6cqw;transform:translate(50%,-50%);border-radius:50%;background:var(--tone)}
.mini-columns{display:flex;gap:.8cqw;margin:2cqw 0 3cqw;background:repeating-linear-gradient(to top,var(--paper) 0 1px,transparent 1px 33%);color:#506572;font-size:1.49cqw;text-align:center}
.mini-columns>div{position:relative;flex:1;min-width:0;display:flex;align-items:end;justify-content:center}
.mini-columns i{position:relative;width:70%;border-radius:1px 1px 0 0;font-style:normal}
.mini-columns b{position:absolute;bottom:100%;left:50%;transform:translateX(-50%)}
.mini-columns span{position:absolute;top:calc(100% + .5cqw);inset-inline:0}

.charts{margin:16px 0 20px;font-size:12px;font-variant-numeric:tabular-nums;color:#263c49}
.stats,.plots{display:grid;gap:12px;grid-template-columns:repeat(auto-fit,minmax(min(280px,100%),1fr))}
.stats{grid-template-columns:repeat(auto-fit,minmax(min(126px,100%),1fr));margin-bottom:12px}
.stats>div{background:#f3f7f7;border-radius:7px;padding:12px;color:#536972}
.stats b{font-size:23px;color:var(--dh-accent,#17685b)}
.signal,.legend i{display:inline-block;width:8px;height:8px;border-radius:50%;background:#169779;margin-right:6px}
.signal{animation:pulse 2.5s ease-out infinite}
.plots>section{border:1px solid #dfe7e9;border-radius:8px;padding:14px;min-width:0}
h4,.rank>div>div:first-child{display:flex;align-items:center;justify-content:space-between;gap:6px}
h4{margin:0 0 10px;min-height:24px;font-size:13px;line-height:1.5}
.split{display:flex;align-items:center;gap:5%;min-height:174px}
.donut{position:relative;width:42%;max-width:170px;container-type:inline-size}
.ratio{position:absolute;inset:0;display:grid;justify-items:center;align-content:center;pointer-events:none;font-size:clamp(10px,8cqw,12px);color:#586a7b}
.ratio b{font-size:clamp(12px,13cqw,21px);color:#23374a}
.donut-chart{display:block;width:100%;fill:none;stroke-width:20;transform:rotate(-90deg);animation:reveal .6s ease-out}
.donut-chart circle{transition:stroke-width .2s}.donut-chart circle:hover{stroke-width:24}
.legend{flex:1}.legend button{cursor:pointer;background:none;border:0;color:inherit;font:inherit;width:100%;padding:0;display:flex;align-items:center;min-height:29px;flex-wrap:wrap}
.legend button[aria-pressed=true]{font-weight:600}.legend b{margin-left:auto;white-space:nowrap}
.columns{display:flex;height:139px;margin:32px 0 28px;gap:6px;background:repeating-linear-gradient(to top,#eaf0f5 0 1px,transparent 1px 25%)}
.columns>div{position:relative;flex:1;display:flex;justify-content:center;align-items:end}
.columns i{position:relative;width:54%;max-width:50px;border-radius:4px 4px 0 0;transform-origin:bottom;animation:rise .65s ease-out}
.columns span,.columns b{position:absolute;white-space:nowrap;font-size:11px;font-style:normal}
.columns b{bottom:100%;left:50%;transform:translateX(-50%)}.columns span{top:calc(100% + 6px)}
.rank{max-height:194px;overflow:auto;padding-right:5px}
.rank>div{padding:3px 0 7px}.rank b{white-space:nowrap}
.track{margin-top:5px;height:6px;background:#edf2f4;border-radius:5px}
.track i{position:relative;display:block;background:var(--series);height:100%;border-radius:5px;animation:grow .7s ease-out;transform-origin:left}
.dots .track{height:3px;margin-right:5px}.dots i:after{content:'';position:absolute;width:9px;height:9px;background:var(--series);border-radius:50%;right:-4px;top:-3px}
@container(min-width:720px){.triple{grid-template-columns:repeat(3,minmax(0,1fr))}}
@container(max-width:340px){.split{gap:3%}.legend{font-size:11px}.donut{width:38%}.plots>section{padding:9px}}
@keyframes pulse{0%{box-shadow:0 0 0 0 #388eaa50}70%,100%{box-shadow:0 0 0 7px transparent}}
@keyframes reveal{from{transform:rotate(-135deg) scale(.7);opacity:.2}}
@keyframes draw{from{stroke-dashoffset:1}}
@keyframes grow{from{transform:scaleX(0)}}
@keyframes rise{from{transform:scaleY(0)}}
@media(prefers-reduced-motion:reduce){.charts *,.charts *:before{animation:none!important}}
.charts,.ratio b,.charts h4{color:var(--ink)}
.stats,.plots{gap:var(--spacing)}
.stats>div,.plots>section{padding:var(--spacing);border-color:var(--rule)}
.stats>div,.track{background:var(--tint)}
.stats>div,.stats small,.ratio{color:var(--secondary)}
.columns{background:repeating-linear-gradient(to top,var(--rule) 0 1px,transparent 1px 25%)}
.pie .donut-chart,.pie .donut-chart circle:hover{stroke-width:56}
.legend button{position:relative;gap:3px}
.legend small{color:var(--secondary)}
.horizontal button{padding:8px;isolation:isolate;margin:4px 0}
.share-bar{position:absolute;inset:0 auto 0 0;opacity:.2;z-index:-1;border-radius:4px;animation:grow .7s ease-out;transform-origin:left}
.plots.single{grid-template-columns:1fr}
@container(min-width:600px){.plots.double{grid-template-columns:repeat(2,minmax(0,1fr))}}

.stats>div,.plots>section{border-radius:9px;min-width:0}
.stats>div{font-size:13px;line-height:1.5;border:1px solid color-mix(in srgb,var(--rule) 80%,transparent);background:linear-gradient(110deg,var(--tint),color-mix(in srgb,var(--tint) 52%,var(--paper-bg)))}
.stats>div>div{margin-top:4px;font-variant-numeric:tabular-nums}
.stats b{font-size:clamp(23px,3.6cqw,35px);font-weight:650;letter-spacing:-.025em}
.plots>section{background:var(--paper-bg);box-shadow:0 3px 9px #152f4b06}
.charts h4{font-size:14px;font-weight:600}
.track{height:7px}
.charts .rank>div{padding:5px 2px 9px}
@container (max-width:360px){.stats{grid-template-columns:repeat(2,minmax(0,1fr))}.stats>div{font-size:12px;padding:10px}.stats b{font-size:21px}}
</style>
