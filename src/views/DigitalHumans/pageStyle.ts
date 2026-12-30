import type { Board } from './model';

const tones = {
  青绿: ['#146b60','#5ed6bf'], 商务蓝: ['#245bad','#8dbbff'], 琥珀橙: ['#a34c10','#ffc486'],
  紫色: ['#7045a4','#c6a5ff'], 红色: ['#b63549','#ff9ba8'], 深灰: ['#404f60','#cad5e5']
};
export interface PageStyle {
  tone: keyof typeof tones;
  dark: boolean;
  presentation: boolean;
  listFirst: boolean;
  dense: boolean;
  stripes: boolean;
  columns: number;
  animated: boolean;
  share: '环形图' | '饼图' | '占比条形图';
  distribution: '柱状图' | '条形图';
  rank: '横向条形图' | '棒棒糖图';
}

export function initialStyle(board?: Board): PageStyle {
  return {
    tone: board?.style === '商务蓝' ? '商务蓝' : '青绿', dark:false, presentation:false, listFirst:false, dense:board?.style === '紧凑',
    stripes:false, columns:0, animated:true, share:'环形图',
    distribution:'柱状图', rank:board?.requirements?.some(m=>m.code===20) ? '棒棒糖图' : '横向条形图',
    ...board?.appearance
  };
}

export function styleSections(s: PageStyle, codes: number[]) {
  const parts = [s.presentation ? '汇报科技大屏' : s.dark ? '深色背景' : '浅色背景', s.tone + '主色', s.dense ? '紧凑间距' : '标准间距',
    s.listFirst ? '运单列表在上、图表在下' : '图表在上、运单列表在下', s.columns ? '图表' + s.columns + '列' : '图表自适应分栏'];
  const charts: string[] = [];
  const includes = (group: number[]) => group.every(code => codes.includes(code));
  if ([[2,3,4,5,6],[7,8,9],[10,11],[12,13]].some(includes)) charts.push(s.share === '占比条形图' ? '占比用条形图' : '占比用' + s.share);
  if (codes.some(c=>[15,30].includes(c))) charts.push('分类用' + s.distribution);
  if (codes.some(c=>[14,19,20,21,22,24,29].includes(c))) charts.push('排名与分布用' + s.rank);
  parts.push(s.stripes ? '列表隔行底色' : '列表纯色行', s.animated ? '开启动效' : '关闭动效');
  return { layout:parts.join('，'), charts:charts.join('，') };
}

export function describeStyle(board: Board) {
  const { layout, charts } = styleSections(initialStyle(board), (board.requirements || []).map(m => m.code).filter(Boolean));
  return [layout, charts].filter(Boolean).join('，');
}

// Apply edits in reading order. A later instruction overrides only the named properties.
export function readAppearance(text: string, board?: Board): PageStyle | undefined {
  const result = initialStyle(board);
  let matched = false;
  text = text.replace(/(?:图表)?(?:一行|每行)(?:两个|两张)(?:图表)?/g, '图表双列')
    .replace(/科技感大屏|汇报(?:用)?科技(?:风)?大屏/g, '科技大屏');
  for (const part of text.split(/[，,。；;、\n]/)) {
    const assign = (patch: Partial<PageStyle>) => { Object.assign(result,patch); matched = true; };
    if (/大屏|驾驶舱|科技感|科技风|深蓝科技|指挥中心|汇报科技|科技蓝|科技看板|科技风格/.test(part)) {
      assign({presentation:true,dark:true,tone:'商务蓝',dense:false,stripes:true,listFirst:false,columns:2});
    }
    if (/简洁|简约|清爽|极简|简明|明亮|浅色|白底|白色背景|普通模式|退出大屏/.test(part))
      assign({presentation:false,dark:false,dense:false,stripes:false});
    if (/商务风|商务风格|商务简报|商务简约/.test(part)) assign({tone:'商务蓝',dark:false,presentation:false});

    if (/默认风格|恢复默认|恢复初始|回到默认|原来的样式/.test(part)) assign(initialStyle());
    for (const word of part.match(/深灰|灰色|青绿|绿色|绿|青色|商务蓝|蓝|橙|橘|紫|红|深色|暗色|暗黑|黑色|黑底|夜间|深蓝|浅色|亮色|白色|白底|明亮|紧凑|密集|多行|标准间距|宽松|舒展|常规|默认/g) || []) {
      if (/深色|暗色|暗黑|黑色|黑底|夜间|深蓝/.test(word)) assign({dark:true});
      if (/浅色|亮色|白色|白底|明亮/.test(word)) assign({dark:false,presentation:false});
      if (/蓝/.test(word)) assign({tone:'商务蓝'});
      if (/绿|青/.test(word)) assign({tone:'青绿'});
      if (/橙|橘/.test(word)) assign({tone:'琥珀橙'});
      if (/紫/.test(word)) assign({tone:'紫色'});
      if (/红/.test(word)) assign({tone:'红色'});
      if (/灰/.test(word)) assign({tone:'深灰'});
      if (/紧凑|密集|多行/.test(word)) assign({dense:true});
      if (/标准间距|宽松|舒展|常规/.test(word)) assign({dense:false});
      if (word==='默认') assign(initialStyle());
    }
    if (/列表(?:放|置|显示)?在?(?:上|前)|列表优先|图表(?:放|置|显示)?在?(?:下|后)/.test(part)) assign({listFirst:true});
    if (/图表(?:放|置|显示)?在?(?:上|前)|图表优先|列表(?:放|置|显示)?在?(?:下|后)/.test(part)) assign({listFirst:false});
    if (/斑马|隔行|交替色|纯色行/.test(part)) assign({stripes:!/(不要|关闭|移除|取消|纯色行|不使用)/.test(part)});
    if (/动画|动效|动态效果|静态/.test(part)) assign({animated:!/(关闭|关掉|移除|取消|不要|禁用|静态|无动|不使用)/.test(part)});
    for (const col of part.match(/自适应|(?:(?:图表|卡片|图卡)\s*)?[单双一两二三123]\s*列/g) || [])
      assign({columns:/自适应/.test(col)?0:/三|3/.test(col)?3:/二|双|两|2/.test(col)?2:1});
    if (/环形图|圆环图|环图/.test(part)) assign({share:'环形图'});
    if (/饼图|饼状图/.test(part)) assign({share:'饼图'});
    if (/占比.*条形图/.test(part)) assign({share:'占比条形图'});
    if (/柱状图|柱形图/.test(part)) assign({distribution:'柱状图'});
    if (/棒棒糖图/.test(part)) assign({rank:'棒棒糖图'});
    if (/条形图/.test(part) && !/占比/.test(part)) {
      if (/分类/.test(part)) assign({distribution:'条形图'});
      else assign({rank:'横向条形图'});
    }
  }
  return matched ? result : undefined;
}

export function styleVars(s: PageStyle) {
  const accent = s.presentation&&s.tone==='商务蓝'?'#62daff':tones[s.tone][s.dark ? 1 : 0];
  const screen=s.presentation&&s.dark;
  return {
    '--dh-accent':accent, '--paper-bg':screen?'#0a1930':s.dark?'#142131':'#ffffff',
    '--ink':s.dark?'#edf3fb':'#243640', '--secondary':screen?'#a3c0df':s.dark?'#bdcada':'#536972',
    '--rule':screen?'#264563':s.dark?'#384a60':'#e1e8ec',
    '--tint':'color-mix(in srgb, '+accent+' 8%, var(--paper-bg))',
    '--spacing':s.dense?'7px':'14px'
  };
}
