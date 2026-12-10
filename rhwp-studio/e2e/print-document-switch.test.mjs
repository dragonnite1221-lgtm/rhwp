import { runTest, assert, createNewDocument } from './helpers.mjs';

runTest('인쇄 준비 중 같은 이름 문서로 바뀌어도 섞이지 않음', async ({ page }) => {
  await createNewDocument(page);
  const result = await page.evaluate(async () => {
    const { fileCommands } = await import('/src/command/commands/file.ts');
    const wasm = window.__wasm;
    const name = wasm.fileName;
    const oldRender = wasm.renderPageSvg;
    const oldOpen = window.open;
    let windows = 0;
    let switched = false;
    window.open = () => { windows++; return null; };
    wasm.renderPageSvg = function (i) {
      const svg = oldRender.call(this, i);
      if (!switched) {
        switched = true;
        queueMicrotask(() => {
          this.createNewDocument();
          this.fileName = name;
        });
      }
      return svg;
    };
    try {
      await fileCommands.find(c => c.id === 'file:print').execute({ wasm });
      return { windows, switched, message: document.getElementById('sb-message')?.textContent };
    } finally {
      window.open = oldOpen;
      wasm.renderPageSvg = oldRender;
    }
  });
  assert(result.switched && result.windows === 0, '문서를 바꾼 인쇄의 미리보기 창을 열지 않음');
  assert(result.message?.includes('문서가 바뀌어'), '사용자에게 중단 이유 알림');
});
