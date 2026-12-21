// Run against the local Vite dev server. No external catalog or media required.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE || 'http://127.0.0.1:5173/';
const caption = await readFile(new URL('../desktop/windows/caption.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chrome', headless: !process.env.HEADED,
  args: ['--autoplay-policy=no-user-gesture-required', '--window-size=1240,860'] });
try {
  const page = await browser.newPage({ viewport: process.env.HEADED ? null : { width: 1280, height: 850 } });
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.addInitScript({content:`
    window.commands = [];
    window.__qingjuCaption = async (key, action) => {
      if (key !== 'test') return false;
      commands.push(action);
      return action !== 'zoomed';
    };
    (${caption})('test');`});
  await page.goto(base + '?tab=me');
  await page.locator('#qingju-caption').waitFor();
  await page.locator('.profile-name').waitFor();
  assert.match(await page.locator('.xnm-side').evaluate(el=>getComputedStyle(el).backgroundImage), /linear-gradient\(to right, .*50%/);
  console.log('PASS Windows caption keeps desktop sidebar gradient');
  // Render the real component with a bundled MP4 in the same clipped media box.
  await page.evaluate(() => import('/player-fixture.jsx'));
  const player = page.locator('.xp');
  const controls = player.locator('.xp-ctrl');
  const time = () => player.locator('video').evaluate(v => v.currentTime);
  await page.waitForFunction(() => document.querySelector('.xp video')?.currentTime > 0.3);
  const start = await time();
  await player.hover({position:{x:180,y:110}});
  await controls.waitFor();
  await page.waitForTimeout(3700);
  assert(await controls.isVisible());
  await page.mouse.move(15,65);
  await controls.waitFor({ state:'hidden',timeout:1500 });
  assert(await time() > start);
  await player.hover({position:{x:150,y:150}});
  await controls.waitFor();
  console.log('PASS hover holds, leave hides, re-entry restores without pausing');
  await player.getByText('倍速',{exact:true}).click();
  await page.mouse.move(15,65);
  assert.equal(await player.locator('.xp-panel-body').evaluate(el=>getComputedStyle(el).scrollbarWidth),'thin');
  console.log('PASS player panel keeps thin native scrollbar');
  await player.getByText('1.5x',{exact:true}).click();
  assert.equal(await player.locator('video').evaluate(v=>v.playbackRate),1.5);
  console.log('PASS open menu survives pointer leave');
  const before = await player.boundingBox();
  await player.getByRole('button',{name:'全屏',exact:true}).click();
  const checkFull = async () => {
    await page.waitForFunction(()=>document.fullscreenElement?.matches('.xp.is-full') && window.commands.at(-1) !== 'leave-fullscreen');
    await page.waitForFunction(()=> {
      const r = document.fullscreenElement?.getBoundingClientRect();
      return r && r.width===innerWidth && r.height===innerHeight && r.x===0 && r.y===0;
    });
    assert(await page.locator('#qingju-caption').isHidden());
    assert(await page.evaluate(()=>!document.querySelector('.xp video').paused));
  };
  const checkRestored = async () => {
    await page.waitForFunction(()=>!document.fullscreenElement && !document.querySelector('.xp.is-full'));
    await page.locator('#qingju-caption').waitFor();
    assert.deepEqual(await player.boundingBox(), before);
  };
  await checkFull();
  await page.mouse.move(245,160);
  await controls.waitFor({state:'hidden',timeout:6000});
  await page.mouse.move(246,160);
  await controls.waitFor();
  await player.getByRole('button',{name:'退出全屏'}).click();
  await checkRestored();
  console.log('PASS fullscreen fills viewport, hides title bar, idle hides, mouse wakes, button restores');
  await player.focus();
  await page.keyboard.press('f');
  await checkFull();
  await page.keyboard.press('Escape');
  await checkRestored();
  assert(await time() > start+5);
  console.log('PASS F and Esc round trip with playback continuing');
  await player.focus();
  await page.keyboard.press('f');
  await checkFull();
  await player.getByRole('button',{name:'返回',exact:true}).click();
  await player.waitFor({state:'detached'});
  await page.waitForFunction(()=>!document.fullscreenElement && !document.documentElement.hasAttribute('data-player-fullscreen'));
  assert.deepEqual(await page.evaluate(()=>commands.filter(c=>c.endsWith('fullscreen'))),Array(3).fill(['enter-fullscreen','leave-fullscreen']).flat());
  assert.deepEqual(errors,[]);
  console.log('PASS closing the player restores the shell, no JS errors');
} finally { await browser.close(); }
