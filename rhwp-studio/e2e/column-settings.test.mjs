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
});
