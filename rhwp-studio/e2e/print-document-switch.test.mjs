import { runTest, assert, createNewDocument } from './helpers.mjs';

await runTest('인쇄 준비 중 같은 이름 문서로 바뀌어도 섞이지 않음', async ({ page }) => {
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
      await fileCommands.find(c => c.id === 'file:print').execute({ wasm, eventBus: window.__eventBus });
      return { windows, switched, message: document.getElementById('sb-message')?.textContent };
    } finally {
      window.open = oldOpen;
      wasm.renderPageSvg = oldRender;
    }
  });
  assert(result.switched && result.windows === 0, '문서를 바꾼 인쇄의 미리보기 창을 열지 않음');
  assert(result.message?.includes('문서가 바뀌어'), '사용자에게 중단 이유 알림');
});

await runTest('인쇄 준비 중 같은 문서를 편집해도 앞뒤 내용이 섞이지 않음', async ({ page }) => {
  await createNewDocument(page);
  const result = await page.evaluate(async () => {
    const { fileCommands } = await import('/src/command/commands/file.ts');
    const wasm = window.__wasm, eventBus = window.__eventBus;
    const oldRender = wasm.renderPageSvg, oldOpen = window.open;
    const session = wasm.documentSession;
    let windows = 0;
    let edited = false;
    window.open = () => { windows++; return null; };
    wasm.renderPageSvg = function (i) {
      const svg = oldRender.call(this, i);
      if (!edited) queueMicrotask(() => {
        wasm.insertText(0, 0, 0, 'PRINT EDIT');
        edited = true;
        eventBus.emit('document-changed');
      });
      return svg;
    };
    try {
      await fileCommands.find(c => c.id === 'file:print').execute({ wasm, eventBus });
      return { windows, edited, sameDocument: session === wasm.documentSession,
        message: document.getElementById('sb-message')?.textContent };
    } finally {
      window.open = oldOpen;
      wasm.renderPageSvg = oldRender;
    }
  });
  assert(result.edited && result.sameDocument && result.windows === 0, '같은 문서를 편집하면 인쇄 미리보기 중단');
  assert(result.message?.includes('문서가 편집되어'), '편집했기 때문에 중단했음을 안내');
});
