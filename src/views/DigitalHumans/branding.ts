export const palettes=['#196b62','#315f9a','#704e87','#994d32','#384453'];
export function themeColor(value:string) {
  const hex=value.trim();
  if(/^#[\da-f]{6}$/i.test(hex))return hex;
  if(/^#[\da-f]{3}$/i.test(hex))return '#'+[...hex.slice(1)].map(c=>c+c).join('');
  return '';
}
export async function readHostTheme(source:string) {
  let url:URL;
  try {url=new URL(source);} catch {throw Error('请输入包含 https:// 或 http:// 的系统地址。');}
  if(!['https:','http:'].includes(url.protocol)||url.username||url.password)throw Error('请使用不含账号或密码的网页地址。');
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),5000);
  try {
    const r=await fetch(url.href,{signal:controller.signal,credentials:'omit',referrerPolicy:'no-referrer',redirect:'error'});
    if(!r.ok || !r.headers.get('content-type')?.includes('text/html') || !r.body)throw Error();
    const reader=r.body.getReader(),decoder=new TextDecoder();let source='',bytes=0;
    try {while(bytes<192000){const chunk=await reader.read();if(chunk.done)break;source+=decoder.decode(chunk.value.subarray(0,192000-bytes),{stream:true});bytes+=chunk.value.length;}} finally {await reader.cancel();}
    const inert=document.createElement('template');inert.innerHTML=source;
    const css=Array.from(inert.content.querySelectorAll('style')).map(el=>el.textContent).join('\n');
    const color=themeColor(inert.content.querySelector('meta[name="theme-color"]')?.getAttribute('content') || '')
      || themeColor(css.match(/--(?:el-color-primary|primary(?:-color)?|brand(?:-color)?)\s*:\s*(#[a-f0-9]{6}|#[a-f0-9]{3})\b/i)?.[1] || '');
    if(!color)throw Error();
    const radius=Number(css.match(/(?:--(?:el-border-radius-base|radius)|border-radius)\s*:\s*(\d{1,2})px/i)?.[1]??8);
    const compact=/--density\s*:\s*compact/i.test(css)||/font-size\s*:\s*(?:11|12)px/i.test(css);
    return {url:url.origin+url.pathname,color,radius:Math.min(12,radius),compact};
  } catch {throw Error('未读取到可用主题色。请确认目标网页允许跨域访问，或在编排对话中指定主题色。');}
  finally {clearTimeout(timer);}
}
export async function logoFile(file:File) {
  if(!['image/png','image/jpeg','image/webp'].includes(file.type)||file.size>2*1024*1024)throw Error('请选择 2 MB 以内的 PNG、JPG 或 WebP 图片。');
  const bitmap=await createImageBitmap(file);
  try{
    const canvas=document.createElement('canvas');canvas.width=96;canvas.height=64;
    const scale=Math.min(96/bitmap.width,64/bitmap.height,1),w=bitmap.width*scale,h=bitmap.height*scale;
    canvas.getContext('2d')!.drawImage(bitmap,(96-w)/2,(64-h)/2,w,h);
    return canvas.toDataURL('image/webp',.82);
  }finally{bitmap.close();}
}
