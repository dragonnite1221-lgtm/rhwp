/**
 * Regression: opening the column settings must not round-trip the stored gap
 * through the one-decimal display. Run against the rhwp-studio dev server.
 */
import { runTest, createNewDocument, assert } from './helpers.mjs';

runTest('다단 설정의 원래 간격과 잘못된 입력 보호', async ({ page }) => {
  await createNewDocument(page);
  await page.evaluate(async () => {
    const { ColumnSettingsDialog } = await import('/src/ui/column-settings-dialog.ts');
    window.__wasm.setColumnDef(0, 2, 0, 1, 2288);
    new ColumnSettingsDialog(window.__wasm, window.__eventBus, 0).show();
  });

  const confirm = '.modal-overlay .dialog-btn-primary';
  await page.click(confirm);
  let current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.spacing === 2288, '변경 없이 확인하면 원래 간격 유지');

  await page.evaluate(async () => {
    const { ColumnSettingsDialog } = await import('/src/ui/column-settings-dialog.ts');
    new ColumnSettingsDialog(window.__wasm, window.__eventBus, 0).show();
    document.querySelector('.modal-overlay input[type=number]').value = '2.5';
  });
  await page.click(confirm);
  assert(await page.$('.modal-overlay [role=alert]'), '소수 단 수를 적용하지 않고 창 유지');
  current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.columnCount === 2 && current.spacing === 2288, '실패 시 원래 값 유지');

  await page.evaluate(() => {
    document.querySelector('.modal-overlay input[type=number]').value = '3';
  });
  await page.click(confirm);
  current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.columnCount === 3 && current.spacing === 2288, '단 수만 변경하고 원래 간격 유지');
  assert(!(await page.$(confirm)), '성공한 뒤에만 확인 창 닫기');

  await page.evaluate(async () => {
    const { ColumnSettingsDialog } = await import('/src/ui/column-settings-dialog.ts');
    window.__wasm.setColumnDef(0, 2, 0, 1, 0);
    new ColumnSettingsDialog(window.__wasm, window.__eventBus, 0).show();
    const [count, spacing] = document.querySelectorAll('.modal-overlay input[type=number]');
    count.value = '3';
    spacing.value = '-0.001';
  });
  await page.click(confirm);
  assert(await page.$(confirm), '반올림하면 0이 되는 음수도 창을 닫지 않음');
  assert(await page.$eval('.modal-overlay [role=alert]', el => el.textContent.includes('단 간격')), '간격 오류 표시');
  current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.columnCount === 2 && current.spacing === 0, '음수 입력으로 다른 설정도 바꾸지 않음');

  await page.evaluate(() => {
    document.querySelectorAll('.modal-overlay input[type=number]')[1].value = '0';
  });
  await page.click(confirm);
  current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.columnCount === 3 && current.spacing === 0, '실제로 0을 입력하면 함께 변경한 단 수 적용');
  assert(!(await page.$(confirm)), '올바른 입력에서 창 닫기');

  await page.evaluate(async () => {
    const { ColumnSettingsDialog } = await import('/src/ui/column-settings-dialog.ts');
    window.__wasm.setColumnDef(0, 2, 0, 1, 2288);
    new ColumnSettingsDialog(window.__wasm, window.__eventBus, 0).show();
  });
  const sameWidth = '.modal-overlay input[type=checkbox]';
  await page.click(sameWidth); // checked -> unchecked (Puppeteer has no page.uncheck)
  await page.click(confirm);
  assert(await page.$(confirm), '단별 너비를 입력할 수 없어 확인 창 유지');
  assert(await page.$eval(sameWidth, el => document.activeElement === el), '너비 동일로 초점 이동');
  current = await page.evaluate(() => window.__wasm.getColumnDef(0));
  assert(current.sameWidth && current.columnCount === 2 && current.spacing === 2288, '지원하지 않는 변경은 문서에 반영하지 않음');
  await page.click(sameWidth); // unchecked -> checked
  await page.click(confirm);
  assert(!(await page.$(confirm)), '너비 동일을 다시 선택하면 창 닫기');
});
