/* Host-side adapter. Ticket issuance belongs to the customer's authenticated backend. */
(() => {
  const script=document.currentScript;
  const sdkOrigin = new URL(script.src).origin;
  const entry=script.dataset.entry || new URL('.',script.src).href;
  function pageAddress(id) {
    if(typeof id!=='string'||!id.trim())throw Error('缺少页面 ID');
    const parts=id.split(':');
    const path=parts[0]==='project-chat'&&[2,3].includes(parts.length)&&parts.every(Boolean)
      ? 'embed/project-chat/'+parts.slice(1).map(s=>encodeURIComponent(decodeURIComponent(s))).join('/')
      : 'embed/digital-human/'+encodeURIComponent(id);
    return entry.replace(/\/?$/,'/')+path;
  }
  function connect(frame, options) {
    const url = new URL(options.url);
    if (url.origin !== sdkOrigin || !(frame instanceof HTMLIFrameElement)) throw Error('页面地址不属于此接入服务');
    const chat = (url.pathname+url.hash).includes('/embed/project-chat/');
    let active = true, generation = 0;
    const status = value => { if (active) options.onStatus?.(value); };
    function resize(open) {
      if (!chat) return;
      Object.assign(frame.style, {position:'fixed', right:'12px', bottom:'12px', zIndex:'9998', width:open?'470px':'118px', height:open?'600px':'116px', maxWidth:'calc(100vw - 24px)',maxHeight:'calc(100dvh - 24px)'});
    }
    async function receive(e) {
      if (e.source !== frame.contentWindow || e.origin !== url.origin) return;
      const data = e.data;
      if (data?.type === 'iov-human:size') return resize(data.open === true);
      if (data?.type === 'iov-human:verified' && !data.ok) return status(data.reason==='offline'?'offline':'denied');
      if (data?.type === 'iov-human:loaded') return status('loaded');
      if (data?.type === 'iov-human:load-failed') return status('load-failed');
      if (data?.type === 'iov-human:expired') return status('expired');
      if (data?.type === 'iov-human:ready') {
        const turn = ++generation;
        try {
          const ticket = options.getUserToken ? await options.getUserToken({pageId:options.pageId}) : await options.getTicket();
          if(typeof ticket!=='string'||!ticket)throw Error('未取得用户令牌');
          if (active && turn===generation) frame.contentWindow.postMessage({type:'iov-human:authorize',app:options.appId,ticket},url.origin);
        } catch (error) {
          if(!active || turn!==generation)return;
          const reason=error?.status===410?'offline':error?.status===401?'expired':'denied';
          frame.contentWindow.postMessage({type:'iov-human:unavailable',reason},url.origin);
          status(reason);
        }
      }
    }
    window.addEventListener('message', receive);
    resize(false);
    frame.src = url.href;
    return {destroy(){active=false;window.removeEventListener('message',receive);frame.remove();}};
  }
  window.DakaEmbed = {connect,mount(container,options){
    const url=options.pageId?pageAddress(options.pageId):options.url;
    const frame=document.createElement('iframe');
    frame.title='数字人功能'; frame.width='100%'; frame.height=String(options.height||600);frame.style.border='0';
    container.append(frame);return connect(frame,{...options,url});
  }};
})();
