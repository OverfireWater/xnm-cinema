function mountCaption(key) {
  'use strict';
  const command = action => window.__qingjuCaption(key, action);
  document.addEventListener('DOMContentLoaded', async () => {
    if (!document.getElementById('root')) return;
    const root = document.documentElement;
    const bar = document.createElement('header');
    bar.id = 'qingju-caption';
    bar.setAttribute('aria-label', '窗口标题栏');
    const icons = {
      minimize: 'M2 8.5h12', maximize: 'M2.5 2.5h11v11h-11z',
      restore: 'M2.5 5.5h8v8h-8z M5.5 5.5v-3h8v8h-3', close: 'M2 2l12 12M14 2 2 14',
    };
    function icon(button, name, label) {
      button.title = label;
      button.setAttribute('aria-label', label);
      button.innerHTML = `<svg viewBox="0 0 16 16" aria-hidden="true"><path d="${icons[name]}"/></svg>`;
    }
    function button(name, label, run) {
      const element = document.createElement('button');
      element.type = 'button';
      element.className = name;
      icon(element, name, label);
      element.addEventListener('click', run);
      bar.append(element);
      return element;
    }
    const drag = document.createElement('div');
    drag.className = 'caption-drag';
    drag.innerHTML = '<img src="/media/qingju.svg" alt="" draggable="false"><span>青橘放映室</span>';
    bar.append(drag);
    button('minimize', '最小化', () => command('minimize'));
    const zoom = button('maximize', '最大化', () => command('maximize'));
    button('close', '关闭', () => command('close'));
    window.addEventListener('keydown', e => {
      if (!e.altKey || e.ctrlKey || e.metaKey || e.shiftKey || e.isComposing) return;
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault();
      if (!e.repeat) history.go(e.key === 'ArrowLeft' ? -1 : 1);
    });
    // Wait for real pointer movement so a double-click can still maximize/restore.
    let start;
    drag.addEventListener('mousedown', e => { if (e.button === 0) start = [e.screenX, e.screenY]; });
    window.addEventListener('mousemove', e => {
      if (!start) return;
      if (!(e.buttons & 1)) { start = null; return; }
      if (Math.hypot(e.screenX - start[0], e.screenY - start[1]) >= 3) {
        start = null;
        command('drag');
      }
    });
    window.addEventListener('mouseup', () => { start = null; });
    drag.addEventListener('dblclick', () => command('maximize'));
    drag.addEventListener('contextmenu', e => { e.preventDefault(); command('menu'); });
    const edge = document.createElement('div');
    edge.className = 'caption-edge';
    edge.addEventListener('mousedown', e => { if (e.button === 0) command('resize-top'); });
    bar.append(edge);
    async function updateWindow() {
      const maximized = await command('zoomed');
      edge.hidden = maximized;
      icon(zoom, maximized ? 'restore' : 'maximize', maximized ? '还原' : '最大化');
    }
    if (!await command('attach')) return;
    root.dataset.desktopShell = 'windows';
    document.body.prepend(bar);
    function matchTheme() {
      const [r, g, b] = getComputedStyle(bar).backgroundColor.match(/\d+/g).map(Number);
      bar.style.color = 0.2126*r + 0.7152*g + 0.0722*b < 140 ? '#e6eefb' : '';
    }
    matchTheme();
    window.addEventListener('load', matchTheme);
    matchMedia('(prefers-color-scheme: dark)').addEventListener('change', matchTheme);
    new MutationObserver(matchTheme).observe(root, {attributes:true, attributeFilter:['data-theme', 'class', 'style']});
    let frame = 0;
    window.addEventListener('resize', () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(updateWindow);
    });
    // A requestFullscreen() in WebView2 changes the DOM, not the host window.
    // Follow browser exits too (Esc, removal of the player, navigation).
    async function syncFullscreen() {
      const target = document.fullscreenElement;
      const active = !!target?.matches('.xp');
      root.toggleAttribute('data-player-fullscreen', active);
      const ok = await command(active ? 'enter-fullscreen' : 'leave-fullscreen').catch(() => false);
      if (!ok && active && document.fullscreenElement === target) {
        await document.exitFullscreen().catch(() => {});
      }
    }
    document.addEventListener('fullscreenchange', syncFullscreen);
    if (document.fullscreenElement) syncFullscreen();
    window.addEventListener('pagehide', () => {
      root.removeAttribute('data-player-fullscreen');
      command('detach');
    });
    window.addEventListener('pageshow', e => { if (e.persisted) command('attach').then(updateWindow); });
    updateWindow();
  }, {once: true});
}
