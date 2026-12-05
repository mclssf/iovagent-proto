/* Host-side adapter. Ticket issuance belongs to the customer's authenticated backend. */
(() => {
  const sdkOrigin = new URL(document.currentScript.src).origin;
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
          const ticket = await options.getTicket();
          if (active && turn===generation && typeof ticket==='string') frame.contentWindow.postMessage({type:'iov-human:authorize',app:options.appId,ticket},url.origin);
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
    const frame=document.createElement('iframe');
    frame.title='数字人功能'; frame.width='100%'; frame.height=String(options.height||600);frame.style.border='0';
    container.append(frame);return connect(frame,options);
  }};
})();
