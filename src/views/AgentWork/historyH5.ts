import type {HistoryVehicle} from './historyTypes';

export function historyH5(vehicle:HistoryVehicle){
  const payload=JSON.stringify(vehicle).replace(/</g,'\\u003c');
  const origin=JSON.stringify(window.location.origin);
  const url=JSON.stringify(new URL('/exported-track',window.location.origin).href);
  return `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>车辆轨迹</title><style>*{box-sizing:border-box}body{margin:0;font:14px Arial;color:#334155}iframe{position:absolute;inset:0;width:100%;height:100dvh;border:0}#status{position:absolute;z-index:2;bottom:16px;left:16px;right:16px;padding:12px;background:#fff;border:1px solid #deded9;border-radius:6px}</style></head><body><div id="status" role="status">正在连接轨迹地图服务…</div><iframe id="track" title="车辆轨迹"></iframe><script type="application/json" id="track-data">${payload}</script><script>
const origin=${origin},frame=document.getElementById('track'),data=JSON.parse(document.getElementById('track-data').textContent);document.title=data.plate+'车辆轨迹';
window.addEventListener('message',e=>{if(e.source!==frame.contentWindow||e.origin!==origin)return;if(e.data?.type==='iov-track-ready')frame.contentWindow.postMessage({type:'iov-track-data',vehicle:data},origin);if(e.data?.type==='iov-track-loaded')document.getElementById('status').hidden=true;});
frame.src=${url};setTimeout(()=>{const status=document.getElementById('status');if(!status.hidden)status.textContent='轨迹地图服务尚未连接，请确认网络及原系统地址可访问后重新打开。';},30000);
</script></body></html>`;
}
