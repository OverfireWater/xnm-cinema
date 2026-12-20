(() => {
  if (!Object.hasOwn) Object.hasOwn = (object, key) => Object.prototype.hasOwnProperty.call(object, key);
  if (!Array.prototype.at) Object.defineProperty(Array.prototype, 'at', {
    value(i) { i = Math.trunc(i) || 0; return this[i < 0 ? this.length + i : i]; }, configurable: true
  });
  if (!String.prototype.replaceAll) Object.defineProperty(String.prototype, 'replaceAll', {
    value(search, replacement) {
      if (search instanceof RegExp) return this.replace(search, replacement);
      return this.replace(new RegExp(String(search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g'), replacement);
    }, configurable: true
  });
  // Force a user-initiated top-level navigation so the host can save bundled media as well.
  document.addEventListener('click', e => {
    const link = e.target.closest('a[download]');
    if (link && /^https?:$/.test(link.protocol)) {
      link.removeAttribute('download');
      link.target = '_self';
      setTimeout(() => link.setAttribute('download', ''), 0);
    }
  }, true);
  if (!CSS.supports('selector(:where(*))')) {
    // Ant Design emits runtime style tags with :where(.hash) selectors.
    const adapt = style => {
      const css = style.textContent;
      const next = css.replace(/:where\(([^(),]*)\)/g, '$1')
        .replace(/([;{])inset:0;/g, '$1top:0;left:0;right:0;bottom:0;')
        .replace(/inset-(inline|block)-(start|end):/g, (_,axis,side) =>
          (axis === 'inline' ? (side === 'start' ? 'left' : 'right') : (side === 'start' ? 'top' : 'bottom')) + ':')
        .replace(/(padding|margin)-(inline|block):([^;{}]+);/g, (_,prop,axis,value) =>
          axis === 'inline' ? `${prop}-left:${value};${prop}-right:${value};` : `${prop}-top:${value};${prop}-bottom:${value};`);
      if (next !== css) style.textContent = next;
    };
    new MutationObserver(records => records.forEach(record => {
      if (record.target.nodeName === 'STYLE') adapt(record.target);
      record.addedNodes.forEach(node => { if (node.nodeName === 'STYLE') adapt(node); });
    })).observe(document.documentElement, {childList:true, subtree:true});
  }
  // WebView 83 ignores the entire layered player stylesheet. Use Chromium's own transport controls.
  if (!('CSSLayerBlockRule' in window)) {
    document.addEventListener('DOMContentLoaded', () => {
      const style = document.createElement('style');
      style.textContent = `
        .media-skin {position:relative; background:black; height:min(50vw,60vh); overflow:hidden}
        .media-skin video {width:100%; height:100%; display:block; object-fit:contain}
        .media-skin > :not(video) {display:none!important}
        @supports not (aspect-ratio:1) {
          .poster-img {height:0;padding-top:133.333%}
          .poster-img img {position:absolute;top:0;left:0}
          .poster-img .ph,.listcard-pic .ph {top:0;left:0;right:0;bottom:0}
          .xnm-icp {left:var(--sidebar-width,0px);right:0;bottom:var(--bottom-nav)}
          @media (max-width:1023px) {
            .detail-media {height:56.25vw}
            .detail-media .xp,.detail-resolving,.detail-play {top:0;right:0;bottom:0;left:0;width:100%;height:100%}
            .detail-tab + .detail-tab {margin-left:16px}
            .xnm-cat + .xnm-cat {margin-left:20px}
            .xnm-head-row > * + * {margin-left:10px}
            .xnm-searchbtn > * {margin-right:8px}
          }
          .ant-layout-header .ant-input-affix-wrapper {margin-top:12px}
          .ant-space-horizontal > .ant-space-item + .ant-space-item {margin-left:6px}
          .ant-flex-vertical > * + * {margin-top:8px!important}
          .ant-modal-body .ant-flex:not(.ant-flex-vertical) > * {margin:3px 4px 3px 0}
          .ant-btn-icon + span {margin-left:5px}
          .ant-layout {min-height:100vh}
        }
      `;
      document.head.appendChild(style);
      new MutationObserver(() => {
        document.querySelectorAll('video:not([controls])').forEach(video => video.controls = true);
      }).observe(document.body, {childList:true, subtree:true});
    });
  }
})();

// Keep only the playing surface visible when Android moves this activity into PiP.
window.addEventListener('DOMContentLoaded',()=>{const css=document.createElement('style');css.textContent=`.android-pip .ant-modal,.android-pip .ant-modal-content,.android-pip .ant-modal-container{transform:none!important;animation:none!important}.android-pip video{position:fixed!important;inset:0!important;top:0!important;left:0!important;width:100vw!important;height:100vh!important;object-fit:contain!important;background:black!important;z-index:99999!important}`;document.head.appendChild(css)})
