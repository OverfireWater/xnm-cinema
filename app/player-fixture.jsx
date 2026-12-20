// Imported only by player-test.mjs via the Vite dev server.
import React from 'react';
import { createRoot } from 'react-dom/client';
import Player from './src/Player';

const host = document.createElement('div');
host.className = 'detail-media';
host.style.cssText = 'position:fixed;left:60px;top:90px;width:740px;height:420px;z-index:99;margin:0';
document.body.append(host);
const root = createRoot(host);
const item = { title: '播放器测试', episodes: [{url:'/media/sintel.mp4'}] };
root.render(<Player item={item} save={()=>{}} close={()=>root.unmount()} />);
