import { anchor } from './assessment';
import type { Observation, OrderContext, PlaceDraft, Point } from './model';

const pair = /(-?\d{1,3}(?:\.\d+)?)\s*[,，、\s]\s*(-?\d{1,3}(?:\.\d+)?)/;
const risk = /高危(?:风险)?(?:点位|点|区域|地点)|危险(?:点|区域|地点)|风险(?:点位|点|地点)|敏感点|倾倒(?:点|窝点)/;
export const validPosition = ([lon,lat]: Point) => Number.isFinite(lon) && Math.abs(lon) <= 180 &&
  Number.isFinite(lat) && Math.abs(lat) <= 90 && (lon !== 0 || lat !== 0);

export function reportsPoint(text:string) {
  if (/为什么|为何|哪些|多少|是否|吗[?？]?$|^(查看|查询|只看|统计|筛选)/.test(text)) return false;
  if (/规则|(?:分钟|小时).*(?:提醒|通知|预警|核查)|停车超过|如果|一旦|只要/.test(text)) return false;
  return (risk.test(text) && /添加|新增|标记|标注|登记|收录|录入|保存|加入|记录|知道|上报|线下|提交|补充|发现|有个|有一|是|在|叫|[:：]/.test(text)) ||
    /(?:标记|标注|登记|新增|添加|上报).{0,6}(?:点位|地点|位置)|(?:加入|记入|纳入).{0,6}知识库/.test(text) ||
    (pair.test(text) && (risk.test(text) || /经纬度|坐标|^\s*-?\d+\./.test(text)));
}

export function draftPoint(text:string, ctx:OrderContext, previous?:PlaceDraft, selected?:Observation) {
  const coordinates = text.match(pair);
  const position: Point | undefined = coordinates ? [Number(coordinates[1]), Number(coordinates[2])] : undefined;
  const number = text.match(/(?:第|#|编号)\s*(\d+)/)?.[1];
  const record = number ? ctx.observations.find(e=>e.number === Number(number))
    : ctx.observations.find(e=>text.includes(e.address)) || (/这里|这个点|当前位置|这一处|该点/.test(text) ? selected : undefined);
  const radius = Number(text.match(/(?:半径|范围)\s*(?:改为|为)?\s*(\d+)\s*米/)?.[1] || previous?.radius || 100);
  const clean = text.replace(pair, '').replace(/(?:半径|范围)\s*(?:改为|为)?\s*\d+\s*米/, '')
    .replace(/经纬度|坐标/g, '')
    .replace(/(?:是个|是一个|是|作为|设为|标为|标记为)?(?:一个|个)?(?:(?:高危|危险|高风险|敏感|倾倒)?(?:风险)?(?:点位|地点|区域|倾倒窝点)|(?:高危|危险|高风险|敏感|倾倒)(?:风险)?点|风险点)(?:在|是|叫|位于)?/, '')
    .replace(/^(?:请|帮我|我|想|要|在线下|线下|知道|有|发现|把|将|这里|这个|一处|一个|个|处|新增|添加|标记|登记|上报|标注|补充|提交|录入|记录|高危|风险|位置|名称|叫做|叫|位于|在|是|改为|改成|[:：，, ])+/, '')
    .replace(/(?:加入|纳入|记入).*知识库/, '').trim();
  const [name, ...notes] = clean.split(/[，,。；]/);
  const describes = !!previous?.name && /^(?:这里|这是|以前|曾经|经常|备注|风险原因)/.test(text);
  const named = record?.address || (describes ? '' : name?.trim());
  const draft: PlaceDraft = {
    route:ctx.route, radius, name:named || previous?.name || '',
    note:describes ? text : notes.join('，') || previous?.note || '',
    position:position && validPosition(position) ? position :
      coordinates ? undefined : record && record.kind !== '缺口' ? anchor(record) :
        named && previous?.name && named !== previous.name ? undefined : previous?.position,
  };
  const reply = !draft.name ? '这个点具体是什么地方？可以告诉我地名、附近的厂区或路口，或者打开地图标记。'
    : !draft.position ? '你说的“' + draft.name + '”具体在哪儿？可以补充经纬度，或在地图上选点。确认后我再记到这条线路。'
    : '这里是“' + draft.name + '”吗？请在地图上核对位置和范围。确认后，我会把它存入这条线路的私有风险点知识库。';
  return { draft, reply };
}
