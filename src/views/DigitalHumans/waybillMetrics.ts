import catalog from './metricLibrary.json';

// V1.1「指标-运单在途」启用非趋势指标 T01–T31，按编号顺序绑定计算逻辑。
export const library=catalog;
if(library.length!==31)throw Error('运单在途指标清单不完整。');
library.forEach((entry,index)=>{
  if(entry.id!=='T'+String(index+1).padStart(2,'0'))throw Error('运单指标编号与计算口径不一致。');
});

export const retiredTrendCode = (code?: number) => code === 32 || code === 33 || code === 34;
