/** Parse explicit vehicle-query dates in Beijing time; never infer a missing interval. */
export function parseVehicleQueryTimes(text: string, now = Date.now()): string[] {
  const today = new Date(now).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
  const year = Number(today.slice(0, 4));
  const normalized = text.replace(/：/g, ':').replace(/\s*:\s*/g, ':');
  const token = /(?:(\d{4})[-/年])?(\d{1,2})[-/月](\d{1,2})(?:日|号)?|今天|昨天|前天|(?<!\d)(\d{1,2}):(\d{2})(?::(\d{2}))?(?!\d)/g;
  let date = '', match: RegExpExecArray | null;
  const results: string[] = [], dates: string[] = [];
  while ((match = token.exec(normalized))) {
    if (match[2]) {
      const y = Number(match[1] || year), m = Number(match[2]), d = Number(match[3]);
      const candidate = new Date(Date.UTC(y, m - 1, d));
      if (candidate.getUTCFullYear() !== y || candidate.getUTCMonth() !== m - 1 || candidate.getUTCDate() !== d) return [];
      date = `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
      dates.push(date);
    } else if (['今天', '昨天', '前天'].includes(match[0])) {
      const offset = match[0] === '今天' ? 0 : match[0] === '昨天' ? 1 : 2;
      date = new Date(Date.parse(today + 'T00:00:00+08:00') - offset * 86400000).toLocaleDateString('sv-SE', { timeZone: 'Asia/Shanghai' });
      dates.push(date);
    } else {
      if (!date || Number(match[4]) > 23 || Number(match[5]) > 59 || Number(match[6] || 0) > 59) return [];
      results.push(`${date} ${match[4].padStart(2, '0')}:${match[5]}:${match[6] || '00'}`);
    }
  }
  return results.length ? results : dates.map(d => d + ' 00:00:00');
}
