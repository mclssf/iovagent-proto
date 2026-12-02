/* Mount only the floating iframe; the host page remains interactive outside its bounds. */
(() => {
  const tag = document.currentScript;
  if (!tag) return;
  // Older installations provide data-widget; current snippets include a usable iframe.
  const existing = tag.previousElementSibling;
  const supplied = !tag.dataset.widget && existing?.matches('iframe[data-iov-human]') ? existing : null;
  const src = tag.dataset.widget || supplied?.getAttribute('src');
  if (!src) return;
  const url = new URL(src, tag.src);
  if (url.origin !== new URL(tag.src).origin || !/^https?:$/.test(url.protocol)) return;
  const frame = supplied || document.createElement('iframe');
  if (!frame.title) frame.title = '项目数字人';
  // Previously issued page snippets included this loader too. Keep those pages inline.
  if (!(url.pathname + url.hash.split('#release=')[0]).includes('/embed/project-chat/')) {
    frame.style.cssText = 'display:block;width:100%;height:600px;border:0';
    if (!supplied) {frame.src=url.href;tag.before(frame);}
    return;
  }
  frame.style.cssText = 'position:fixed;right:12px;bottom:12px;border:0;background:transparent;z-index:9998;color-scheme:light;max-width:calc(100vw - 24px);max-height:calc(100dvh - 24px)';
  frame.referrerPolicy = 'strict-origin-when-cross-origin';
  function size(open) {
    frame.style.width = open ? '470px' : '118px';
    frame.style.height = open ? '600px' : '116px';
  }
  function receive(event) {
    if (event.source !== frame.contentWindow || event.origin !== url.origin || event.data?.type !== 'iov-human:size') return;
    size(event.data.open === true);
  }
  size(false);
  window.addEventListener('message', receive);
  if (!supplied) {
    frame.src=url.href;
    document.body.appendChild(frame);
  }
})();
