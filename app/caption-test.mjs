// Browser-side Windows caption checks. Native HWND interactions still need Windows.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright-core';

const base = process.env.BASE || 'http://127.0.0.1:5173/';
const source = await readFile(new URL('../desktop/windows/caption.js', import.meta.url), 'utf8');
const browser = await chromium.launch({ channel: 'chrome' });
try {
  for (const colorScheme of ['light', 'dark']) {
    const page = await browser.newPage({ viewport: { width: 1440, height: 900 }, colorScheme });
    const errors = [];
    page.on('pageerror', e => errors.push(e.message));
    await page.addInitScript({ content: `
      window.calls = [];
      let zoomed = false;
      window.__qingjuCaption = async (key, action) => {
        if (key !== 'test') return false;
        calls.push(action);
        if (action === 'maximize') {
          zoomed = !zoomed;
          dispatchEvent(new Event('resize'));
        }
        return action === 'zoomed' ? zoomed : true;
      };
      (${source})('test');` });
    await page.goto(base, {waitUntil:'domcontentloaded'});
    const caption = page.locator('#qingju-caption');
    await caption.waitFor();
    await page.locator('.xnm-topbar').waitFor();
    const checkButtons = async () => {
      assert.deepEqual(await caption.locator('button').evaluateAll(buttons => buttons.map(b => b.className)),
        ['minimize', 'maximize', 'close']);
      assert((await caption.locator('.caption-drag img').boundingBox()).x < 24);
    };
    await checkButtons();
    for (const width of [1024, 390, 1440]) {
      await page.setViewportSize({width, height:900});
      const selector = width < 1024 ? '.xnm-head' : '.xnm-topbar';
      await page.locator(selector).waitFor();
      const check = await page.evaluate(selector => {
        const a = document.querySelector('#qingju-caption'), b = document.querySelector(selector);
        return [a.getBoundingClientRect().bottom, b.getBoundingClientRect().top,
          getComputedStyle(a).backgroundColor, getComputedStyle(b).backgroundColor,
          document.documentElement.scrollWidth - innerWidth];
      }, selector);
      assert.equal(check[0], check[1]);
      assert.equal(check[2], check[3]);
      assert.equal(check[4], 0);
    }
    assert.equal(await page.locator('.xnm-head').evaluate(h => getComputedStyle(h).backgroundColor), 'rgba(0, 0, 0, 0)');
    if (process.env.CAPTURE && colorScheme === 'light') {
      await page.waitForFunction(() => {
        const visible = [...document.querySelectorAll('.xnm-grid img')].filter(i => i.getBoundingClientRect().top < innerHeight - 26);
        return visible.length >= 12 && visible.every(i=>i.complete);
      }, null, {timeout:25000}).catch(()=>{});
      await page.screenshot({path:process.env.CAPTURE});
    }
    await page.locator('.xnm-tab', {hasText:'我的'}).click();
    await page.locator('.profile-page').waitFor();
    await checkButtons();
    await page.keyboard.press('Alt+ArrowLeft');
    await page.locator('.xnm-topbar').waitFor();
    await page.keyboard.press('Alt+ArrowRight');
    await page.locator('.profile-page').waitFor();
    await page.keyboard.press('Alt+ArrowLeft');
    await page.locator('.xnm-topbar').waitFor();
    await page.evaluate(() => document.documentElement.style.setProperty('--xnm-card', '#19222f'));
    await page.waitForFunction(()=>getComputedStyle(document.querySelector('#qingju-caption')).color === 'rgb(230, 238, 251)');
    assert(await page.evaluate(() => getComputedStyle(document.querySelector('.xnm-topbar')).backgroundColor === 'rgb(25, 34, 47)'));
    const drag = caption.locator('.caption-drag');
    await drag.dblclick();
    await caption.locator('[aria-label="还原"]').click();
    await caption.locator('[aria-label="最大化"]').waitFor();
    await page.mouse.move(500,22); await page.mouse.down(); await page.mouse.move(580,31); await page.mouse.up();
    await drag.click({button:'right'});
    await caption.locator('.minimize').click(); await caption.locator('.close').click();
    const calls = await page.evaluate(()=>calls.filter(x => x !== 'zoomed'));
    assert.deepEqual(calls, ['attach','maximize','maximize','drag','menu','minimize','close']);
    assert.deepEqual(errors, []);
    console.log('PASS', colorScheme, 'seam, theme, history, shortcuts and native command dispatch');
    await page.close();
  }
} finally { await browser.close(); }
