import type { Board } from './model';
import { adjustPlan, createPlan, library, missingFieldNotice, promptGroups, retainLibraryFields } from './metricReview';
import { readAppearance } from './pageStyle';

const unsupportedFormula = /自定义(?:指标|字段|列|公式)|计算公式|修改口径|调整口径|(?:指标|字段|率|占比)\s*[=＝]|[÷×]/;
const styleCommand = /样式|风格|主题|配色|布局|背景|大屏|驾驶舱|动效/;
const dataCommand = /新增|增加|添加|加上|加入|补充|展示|筛选|字段|指标|运单/;

function checkRequest(text: string) {
  if (unsupportedFormula.test(text) || [...text.matchAll(/\bT\d{2,}\b/gi)].some(([code]) =>
    !library.some(row => row.id === code.toUpperCase()))) throw Error(missingFieldNotice);
}

function validateBoard(board: Board) {
  if (retainLibraryFields(board) || (!board.requirements.length && board.format !== '列表')) throw Error(missingFieldNotice);
  return board;
}

export function generateBoard(text: string, project: string, name: string, group: number, template: string) {
  const trimmed = text.trim();
  const preset = promptGroups.flatMap(group => group.cards).find(card =>
    trimmed === card.text || (template === card.text && trimmed.startsWith(card.text)));
  checkRequest(preset ? trimmed.slice(preset.text.length) : trimmed);
  return validateBoard(createPlan(text, project, name, group, template));
}

export function reviseBoard(text: string, project: string, current: Board) {
  checkRequest(text);
  if (styleCommand.test(text) && !readAppearance(text, current) && !dataCommand.test(text)) {
    throw Error('未能识别这项样式要求。请尝试指定主题、配色或布局。');
  }
  const direct = text.replace(/(?:，?并且|，?并)(?=(?:把|将)?(?:样式|风格|主题|配色)|改成|改为|增加|添加|移除|去掉)/g, '，');
  return validateBoard(adjustPlan(direct, project, current));
}
