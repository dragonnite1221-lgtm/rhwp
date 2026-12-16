/** The paper dialog must not commit its rounded preview as a new size. */
import { runTest, createNewDocument, assert } from './helpers.mjs';

runTest('편집 용지에서 바꾸지 않은 용지 크기와 여백 보존', async ({ page }) => {
  await createNewDocument(page);
  const original = await page.evaluate(async () => {
    const { PageSetupDialog } = await import('/src/ui/page-setup-dialog.ts');
    window.__paperFixture = {
      ...window.__wasm.getPageDef(0),
      width: 59987, height: 84237, marginLeft: 6143, marginTop: 4923, landscape: false,
    };
    window.__openPaperFixture = () => new PageSetupDialog(window.__wasm, window.__eventBus, 0).show();
    window.__wasm.setPageDef(0, window.__paperFixture);
    window.__openPaperFixture();
    return window.__wasm.getPageDef(0);
  });
  const confirm = '.modal-overlay .dialog-btn-primary';
  const read = () => page.evaluate(() => window.__wasm.getPageDef(0));
  const check = async (expected, description) => {
    const actual = await read();
    assert(Object.keys(expected).every(key => actual[key] === expected[key]), description);
  };

  await page.click(confirm);
  await check(original, '그대로 확인하면 모든 원래 값 유지');

  for (const [fieldIndex, value] of [[0, ''], [1, '0']]) {
    await page.evaluate(() => window.__openPaperFixture());
    await page.evaluate((index, text) => {
      document.querySelectorAll('.modal-overlay .dialog-input')[index].value = text;
    }, fieldIndex, value);
    await page.click(confirm);
    await page.waitForSelector('.modal-overlay [role="alert"]:not([hidden])');
    await check(original, '빈칸이나 0을 확인해도 원래 용지를 보존');
    assert(await page.evaluate(index => document.activeElement ===
      document.querySelectorAll('.modal-overlay .dialog-input')[index], fieldIndex),
    '잘못된 용지 입력으로 돌아감');
    await page.keyboard.press('Escape');
  }

  for (const value of ['', '-0.001', '9999999999']) {
    await page.evaluate(() => window.__openPaperFixture());
    await page.evaluate(text => { document.querySelector('.modal-overlay .margin-grid input').value = text; }, value);
    await page.click(confirm);
    await page.waitForSelector('.modal-overlay [role="alert"]:not([hidden])');
    await check(original, '잘못된 여백을 입력해도 원래 여백 보존');
    assert(await page.evaluate(() => document.activeElement ===
      document.querySelector('.modal-overlay .margin-grid input')), '잘못된 여백 입력으로 돌아감');
    await page.keyboard.press('Escape');
  }

  for (const [index, value, message] of [[2, '230', '용지 폭'], [0, '290', '용지 길이']]) {
    await page.evaluate(() => window.__openPaperFixture());
    // helpers.mjs gives a Puppeteer page: no Locator.nth()/ElementHandle.textContent().
    await page.evaluate((i, text) => {
      document.querySelectorAll('.modal-overlay .margin-grid input')[i].value = text;
    }, index, value);
    await page.click(confirm);
    const notice = await page.waitForSelector('.modal-overlay [role="alert"]:not([hidden])');
    assert((await notice.evaluate(el => el.textContent)).includes(message), '본문 공간이 없는 쪽을 안내함');
    await check(original, '용지보다 큰 여백을 입력해도 원래 설정 보존');
    await page.keyboard.press('Escape');
  }

  await page.evaluate(() => window.__openPaperFixture());
  await page.evaluate(() => { document.querySelector('.modal-overlay .margin-grid input').value = '20.1'; });
  await page.click(confirm);
  const edited = { ...original, marginTop: 5698 };
  await check(edited, '위쪽 여백만 변경');

  await page.evaluate(() => window.__openPaperFixture());
  await page.click('.modal-overlay label:has(input[name=orient][value=true])');
  await page.click(confirm);
  await check({ ...edited, landscape: true }, '가로로 바꿔도 원래 폭과 길이 유지');

  await page.evaluate(() => window.__openPaperFixture());
  await page.select('.modal-overlay select', 'A4');
  await page.click(confirm);
  await check({ ...edited, landscape: true, width: 59528, height: 84188 }, 'A4 프리셋도 표시용 반올림 없이 저장');

  await page.evaluate(() => window.__openPaperFixture());
  await page.evaluate(() => { document.querySelector('.modal-overlay .margin-grid input').value = '0'; });
  await page.click(confirm);
  await check({ ...edited, landscape: true, width: 59528, height: 84188, marginTop: 0 },
    '명시적으로 0을 입력하면 여백을 없앨 수 있음');
});
