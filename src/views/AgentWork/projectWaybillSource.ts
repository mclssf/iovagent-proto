import type { Order } from './interface';

const aliases = {
  运单号: ['运单号', '运单编号', '订单号', '货单号'],
  车牌号: ['车牌号', '车牌', '车辆牌照'],
  起始地企业: ['起始地企业', '起点企业', '发货企业', '装货地', '起始地'],
  目的地企业: ['目的地企业', '终点企业', '收货企业', '卸货地', '目的地'],
  运单状态: ['运单状态', '订单状态', '运输状态'],
  运单开始时间: ['运单开始时间', '出厂时间', '发运时间', '发车时间', '开始时间'],
  承运商: ['承运商', '承运企业', '运输公司'],
};

export async function readWaybillFiles(files: File[]): Promise<Order[]> {
  const { read, utils } = await import('xlsx');
  const orders = new Map<string, Order>();
  for (const file of files) {
    const bytes = await file.arrayBuffer();
    let csv: string | undefined;
    if (/\.csv$/i.test(file.name)) {
      try { csv = new TextDecoder('utf-8', { fatal: true }).decode(bytes); }
      catch { csv = new TextDecoder('gb18030').decode(bytes); }
    }
    const book = csv === undefined ? read(bytes, { type: 'array', cellDates: true })
      : read(csv, { type: 'string', raw: true });
    for (const sheet of book.SheetNames) {
      const rows = utils.sheet_to_json<Record<string, unknown>>(book.Sheets[sheet]!, { defval: '' });
      for (const row of rows) {
        const fields = Object.fromEntries(Object.entries(row).map(([label, value]) => [label.trim().replace(/^\uFEFF/, ''),
          value instanceof Date ? value.toISOString().replace('T', ' ').slice(0, 19) : String(value ?? '').trim()]));
        const get = (label: keyof typeof aliases) => aliases[label].map(key => fields[key]).find(Boolean) || '';
        const id = get('运单号');
        if (!id) continue;
        for (const label of Object.keys(aliases) as (keyof typeof aliases)[]) {
          if (get(label)) fields[label] = get(label);
        }
        const from = fields['起始地企业'] || '', to = fields['目的地企业'] || '';
        const event = fields['异常类型'] || '';
        orders.set(id, {
          id, plate: fields['车牌号'] || '', driver: fields['司机姓名'] || '', carrier: fields['承运商'] || '',
          route: fields['运输线路'] || (from && to ? `${from} → ${to}` : ''), factory: from,
          status: fields['运单状态'] || '', risk: fields['风险状态'] || '', issue: event, source: 'Excel导入',
          startTime: fields['运单开始时间'] || '', updated: fields['更新时间'] || '', eta: fields['预计到达时间'] || '',
          sourceFields: Object.entries(fields).map(([label, value]) => ({ label, value })),
        });
      }
    }
  }
  if (!orders.size) throw Error('未找到有效运单，请检查表格是否包含运单号。');
  return [...orders.values()];
}

// Account/project-scoped storage; large imported reports do not fit localStorage.
function openWaybills(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('iovagent-project-waybills', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('projects');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function readImportedWaybills(owner: string, project: string): Promise<Order[]> {
  const db = await openWaybills();
  try {
    return await new Promise<Order[]>((resolve, reject) => {
      const request = db.transaction('projects').objectStore('projects').get([owner, project]);
      request.onsuccess = () => resolve(request.result ?? []);
      request.onerror = () => reject(request.error);
    });
  } finally { db.close(); }
}

export async function saveImportedWaybills(owner: string, project: string, rows: Order[]) {
  const db = await openWaybills();
  try {
    return await new Promise<{ added: number; total: number; risk: number }>((resolve, reject) => {
      const tx = db.transaction('projects', 'readwrite'), store = tx.objectStore('projects');
      const key = [owner, project], request = store.get(key);
      let result = { added: 0, total: 0, risk: 0 };
      request.onsuccess = () => {
        const previous: Order[] = request.result ?? [];
        const merged = new Map(previous.map(row => [row.id, row]));
        for (const row of rows) merged.set(row.id, row);
        const records = [...merged.values()];
        result = { added: records.length - previous.length, total: records.length, risk: records.filter(o => o.risk === '高风险').length };
        store.put(records, key);
      };
      tx.oncomplete = () => resolve(result);
      tx.onabort = () => reject(tx.error);
      tx.onerror = () => reject(tx.error);
    });
  } finally { db.close(); }
}
