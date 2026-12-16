import { readFileSync } from 'node:fs';
import { createRequire, stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
const { chromium } = createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM ?? import.meta.url)('playwright-core');
const read = (name, arg) => readFileSync(process.argv[arg] || new URL('../src/ui/' + name, import.meta.url), 'utf8');
const data = source => 'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source));
const mod = data(read('goto-dialog.ts',3).replace("'./dialog'", JSON.stringify(data(read('dialog.ts',2)))));
const browser = await chromium.launch({channel:'chrome',headless:true});
const results = {};
try {
  for (const scenario of ['enter','invalid','ime','repeat','click']) {
    const page = await browser.newPage();
    await page.setContent('<main></main>');
    await page.evaluate(async url => {
      const { GotoDialog } = await import(url);
      window.moves = [];
      new GotoDialog({wasm:{pageCount:9,getPageOfPosition:()=>({ok:true,page:0}),getPositionOfPage: n => ({ok:true,sec:0,para:n,charOffset:2})},
        getInputHandler: () => ({getCursorPosition:()=>({sectionIndex:0,paragraphIndex:0}),moveCursorTo:p=>(window.moves.push(p),true)})}).show();
    }, mod);
    const input = page.locator('input[type=number]');
    const dialog = page.locator('.modal-overlay');
    await input.fill(scenario === 'invalid' ? '3.5' : '3');
    if (scenario === 'ime' || scenario === 'repeat') {
      await input.dispatchEvent('keydown',{key:'Enter',bubbles:true,cancelable:true,isComposing:scenario==='ime',repeat:scenario==='repeat'});
    } else if (scenario === 'click') await page.getByRole('button',{name:'확인',exact:true}).click();
    else await input.press('Enter');
    const moves = await page.evaluate(()=>window.moves);
    const visible = await dialog.isVisible();
    results[scenario] = scenario === 'enter' || scenario === 'click'
      ? !visible && moves.length === 1 && moves[0].paragraphIndex === 2
      : visible && moves.length === 0 && (scenario !== 'invalid' || /정수/.test(await page.getByRole('status').first().textContent()));
    await page.close();
  }
} finally { await browser.close(); }
console.log(results);
assert.ok(Object.values(results).every(Boolean));
