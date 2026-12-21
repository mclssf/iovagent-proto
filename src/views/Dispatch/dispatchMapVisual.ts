import { strokeIconPaths } from '@/views/AgentWork/strokeIconPaths';
import { vehiclePlates, type DispatchEvent } from './dispatchDemo';


export function dispatchTruckContent(color: string, headingDegrees: number) {
  const root = document.createElement('div');
  root.className = 'dispatch-truck-marker';
  root.style.borderColor = color;
  root.style.color = color;
  root.style.transform = `rotate(${headingDegrees}deg)`;
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', '27');
  svg.setAttribute('height', '27');
  svg.setAttribute('fill', 'none');
  svg.setAttribute('stroke', 'currentColor');
  svg.setAttribute('stroke-width', '1.8');
  svg.setAttribute('stroke-linecap', 'round');
  svg.setAttribute('stroke-linejoin', 'round');
  const path = document.createElementNS('http://www.w3.org/2000/svg', 'path');
  path.setAttribute('d', strokeIconPaths.truck);
  svg.append(path);
  root.append(svg);
  return root;
}

export function dispatchMarkerContent(label: string, color: string, dx = 0, dy = -33) {
  const root = document.createElement('div');
  root.className = 'dispatch-map-callout';
  const anchor = document.createElement('span');
  anchor.className = 'dispatch-map-anchor';
  const line = document.createElement('span');
  line.className = 'dispatch-map-leader';
  const lineEndY = dy + 26;
  line.style.left = '40px';
  line.style.top = '40px';
  line.style.width = `${Math.hypot(dx, lineEndY)}px`;
  line.style.transform = `rotate(${Math.atan2(lineEndY, dx)}rad)`;
  const pin = document.createElement('span');
  pin.className = 'dispatch-map-pin';
  pin.style.left = `${40 + dx - 13}px`;
  pin.style.top = `${40 + dy}px`;
  pin.style.background = color;
  pin.textContent = label;
  root.append(anchor, line, pin);
  return root;
}

export function dispatchInfoContent(title: string, rows: [string, string][]) {
  const node = document.createElement('div');
  node.className = 'dispatch-map-info';
  const heading = document.createElement('strong');
  heading.textContent = title;
  node.append(heading);
  for (const [label, value] of rows) {
    const body = document.createElement('p');
    const key = document.createElement('span');
    key.textContent = `${label}：`;
    body.append(key, document.createTextNode(value));
    node.append(body);
  }
  return node;
}


export function transportEventSubtitle(event: DispatchEvent, fallbackPlate = '') {
  if (event.transfer) return `${event.transfer.before} → ${event.transfer.after}`;
  return event.kind === 'highway' ? event.plate ?? (event.vehicle ? vehiclePlates[event.vehicle] : fallbackPlate) : undefined;
}

export function transportEventMapRows(event: DispatchEvent, fallbackPlate = ''): [string, string][] {
  const plate = event.plate ?? (event.vehicle ? vehiclePlates[event.vehicle] : fallbackPlate);
  if (event.kind === 'highway') return [['车牌号', plate || '—'], ['收费站', event.place || '暂无收费站信息']];
  if (event.transfer) return [
    ['换车前车牌', event.transfer.before], ['换车后车牌', event.transfer.after],
    ['实际换车时间', `2026-${event.at}`], ['位置', event.place], ['识别来源', event.transfer.source],
  ];
  return [['车牌号', plate || '—'], ['时间', `2026-${event.at}`], ['位置', event.place], ['事件参数', event.detail]];
}

export function fenceMapRows(events: DispatchEvent[], stopName: string, estimatedAt: string, fallbackPlate = ''): [string, string][] {
  const entries = events.filter(event => event.place === stopName && (event.kind === 'station' || event.kind === 'fence')).sort((a, b) => a.at.localeCompare(b.at));
  const entered = entries.filter(event => /到达|进入/.test(event.title)).at(-1);
  if (!entered) return [['预计到达时间', estimatedAt || '暂无']];
  const departed = entries.find(event => event.at >= entered.at && /驶离|离开|驶出/.test(event.title));
  const minutes = departed ? Math.round((Date.parse(`2026-${departed.at.replace(' ', 'T')}:00+08:00`) - Date.parse(`2026-${entered.at.replace(' ', 'T')}:00+08:00`)) / 60000) : undefined;
  const plate = entered.plate ?? (entered.vehicle ? vehiclePlates[entered.vehicle] : fallbackPlate);
  return [
    ['车牌号', plate || '—'], ['进入时间', `2026-${entered.at}`], ['离开时间', departed ? `2026-${departed.at}` : '尚未离开'],
    ['停留时间', minutes === undefined ? '停留中' : `${minutes} 分钟`],
  ];
}
