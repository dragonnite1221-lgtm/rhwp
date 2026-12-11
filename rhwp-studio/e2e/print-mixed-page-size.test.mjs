import { Buffer } from 'node:buffer';
import { runTest, assert } from './helpers.mjs';

runTest('인쇄 PDF에서 섞여 있는 용지 크기·방향 유지', async ({ page, browser }) => {
  const sheets = [[794, 1123], [1123, 794], [560, 790], [794, 1123]];
  await page.evaluate(async (sizes) => {
    const { fileCommands } = await import('/src/command/commands/file.ts');
    const button = document.createElement('button');
    button.id = 'test-print-mixed-paper';
    button.textContent = '시험 인쇄';
    button.addEventListener('click', () => fileCommands.find(c => c.id === 'file:print').execute({
      eventBus: window.__eventBus,
      wasm: {
        fileName: 'mixed-paper-fixture.hwp',
        pageCount: sizes.length,
        getPageInfo(i) {
          const [width, height] = sizes[i];
          return { width, height };
        },
        renderPageSvg(i) {
          return '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100">' +
            '<text x="20" y="40">PAGE ' + (i + 1) + '</text></svg>';
        },
      },
    }));
    button.style.cssText = 'position:fixed;top:8px;left:8px;z-index:99999';
    document.body.appendChild(button);
  }, sheets);

  const [target] = await Promise.all([
    browser.waitForTarget(t => t.type() === 'page' && t.opener() === page.target()),
    page.click('#test-print-mixed-paper'),
  ]);
  const popup = await target.page();
  try {
    await popup.waitForSelector('.page:last-child');
    await popup.setViewport({ width: 390, height: 720 });
    const visible = await popup.$$eval('.page', pages => pages.map(page => {
      const { left, right, width, height } = page.getBoundingClientRect();
      return { left, right, width, height };
    }));
    assert(visible.length === sheets.length, '미리보기에도 원본 쪽 수가 모두 들어옴');
    visible.forEach((page, i) => {
      const [width, height] = sheets[i];
      assert(page.left >= 0 && page.right <= 390, (i + 1) + '쪽 미리보기 좌우가 화면에 들어옴');
      assert(Math.abs(page.height - page.width * height / width) < 1, (i + 1) + '쪽 미리보기 원래 비율 유지');
    });
    const bytes = await popup.pdf({ preferCSSPageSize: true });
    const data = Buffer.from(bytes).toString('latin1');
    const sizes = [...data.matchAll(/\/MediaBox\s*\[\s*0\s+0\s+([\d.]+)\s+([\d.]+)\s*\]/g)];
    assert(sizes.length === sheets.length, '빈 쪽 추가 없이 원본 쪽 수 유지');
    sizes.forEach((match, i) => {
      const [expectedW, expectedH] = sheets[i].map(px => px * 0.75);
      assert(Math.abs(Number(match[1]) - expectedW) < 0.9 &&
        Math.abs(Number(match[2]) - expectedH) < 0.9, (i + 1) + '쪽 크기·방향 유지');
    });
  } finally {
    await popup.close();
  }
});
