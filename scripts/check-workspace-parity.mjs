import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';

// Serve an unmodified main build separately, then supply BASELINE_URL and APP_URL.
const { chromium } = await import(process.env.PLAYWRIGHT_MODULE || 'playwright');
const baseline = process.env.BASELINE_URL;
assert(baseline, 'BASELINE_URL is required');
const app = process.env.APP_URL || 'http://127.0.0.1:5811';
const browser = await chromium.launch({ channel: process.env.BROWSER_CHANNEL || 'chrome' });
const views = ['agent','daily-tasks','tasks','orders','risk','detail','cargo-sources','cargo-quotes','private-capacity','analytics','projects','projects/new','projects/new?projectId=P001','downloads','knowledge-base','knowledge-base-empty'];
try {
  const old = await browser.newPage();
  const now = await browser.newPage();
  for (const page of [old,now]) {
    await page.route(/^https?:\/\/(?!127\.0\.0\.1|localhost)/, route => route.abort());
    await page.setViewportSize({ width:1440,height:900 });
  }
  await now.goto(app + '/index/agent');
  await now.locator('.project-switcher .el-select__wrapper').click();
  await now.getByRole('combobox',{name:'切换项目',exact:true}).fill('华东干线在途监控');
  await now.getByRole('option',{name:'华东干线在途监控',exact:true}).click();

  async function visit(path, selector) {
    for (const [page, origin] of [[old,baseline],[now,app]]) {
      await page.goto(origin + path, {waitUntil:'domcontentloaded'});
      await page.locator(selector).first().waitFor();
    }
  }
  async function geometry(page, selector) {
    return page.locator(selector).first().evaluate(el => {
      const c = getComputedStyle(el), r = el.getBoundingClientRect();
      return [r.x,r.y,r.height,c.fontFamily,c.fontSize,c.fontWeight,c.lineHeight,c.padding,c.margin,c.borderRadius,c.backgroundColor];
    });
  }
  for (const width of [1440,900]) {
    for (const p of [old,now]) await p.setViewportSize({width,height:900});
    for (const path of views) {
      await visit('/index/'+path,'main h1');
      for (const selector of ['main','main h1']) {
        assert.deepEqual(await geometry(now,selector),await geometry(old,selector),width+' '+path+' '+selector);
      }
      if (path.startsWith('projects/new')) {
        for (const selector of ['main article','main #project-name','main button[type=submit]'])
          assert.deepEqual(await geometry(now,selector),await geometry(old,selector),path+' '+selector);
      }
    }
  }
  console.log('PASS: all existing workspace routes, edit/create forms, desktop and tablet layout.');
  for (const p of [old,now]) await p.setViewportSize({width:390,height:844});
  for (const path of [...views, 'skills']) {
    await now.goto(app+'/index/'+path,{waitUntil:'domcontentloaded'});
    const trigger=now.getByRole('button',{name:'打开导航',exact:true});
    await trigger.click();
    assert(await now.getByLabel('切换项目').isVisible());
    await now.keyboard.press('Escape');
    assert(!(await now.getByLabel('切换项目').isVisible()));
    assert(await trigger.evaluate(el=>el===document.activeElement));
    assert.equal((await now.locator('main').first().boundingBox()).y,0);
  }
  for (const p of [old,now]) await p.setViewportSize({width:1440,height:900});
  await visit('/login','input');
  assert.deepEqual(await geometry(now,'input'),await geometry(old,'input'));
  await visit('/agent-ops','aside nav button');
  for(let i=0;i<await old.locator('aside nav button').count();i++){
    for(const page of [old,now]) await page.locator('aside nav button').nth(i).click();
    assert.deepEqual(await geometry(now,'main'),await geometry(old,'main'));
    assert.equal(await now.locator('main > div').last().locator('h2,h3').first().textContent(),await old.locator('main > div').last().locator('h2,h3').first().textContent());
  }
  for(const file of readdirSync(new URL('../public/demo/', import.meta.url)).filter(f=>f.endsWith('.html'))){
    await visit('/demo/'+file,'body');
    assert.deepEqual(await geometry(now,'body'),await geometry(old,'body'),file);
  }
  console.log('PASS: mobile navigation for every workspace view, login, six operations sections, standalone H5 layouts.');
} finally {
  await browser.close();
}
