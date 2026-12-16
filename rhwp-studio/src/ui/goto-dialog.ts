import type { CommandServices } from '@/command/types';
import type { BookmarkInfo } from '@/core/types';
import { ModalDialog } from './dialog';

/**
 * 찾아가기 대화상자 — 쪽/책갈피 탭으로 이동 위치 선택
 */
export class GotoDialog extends ModalDialog {
  private services: CommandServices;
  private pageInput!: HTMLInputElement;
  private statusLabel!: HTMLSpanElement;
  private activeTab: 'page' | 'bookmark' = 'page';
  private pagePanel!: HTMLElement;
  private bookmarkPanel!: HTMLElement;
  private tabBtnPage!: HTMLButtonElement;
  private tabBtnBookmark!: HTMLButtonElement;
  private bookmarkList!: HTMLElement;
  private bookmarkStatus!: HTMLElement;
  private selectedBookmark: BookmarkInfo | null = null;

  constructor(services: CommandServices, tab?: 'page' | 'bookmark') {
    super('찾아가기', 300);
    this.services = services;
    if (tab) this.activeTab = tab;
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');
    body.className = 'goto-dialog-body';

    // ─── 탭 바 ───
    const tabBar = document.createElement('div');
    tabBar.className = 'goto-tab-bar';

    this.tabBtnPage = document.createElement('button');
    this.tabBtnPage.className = 'goto-tab-btn';
    this.tabBtnPage.textContent = '쪽';
    this.tabBtnPage.addEventListener('click', () => this.switchTab('page'));

    this.tabBtnBookmark = document.createElement('button');
    this.tabBtnBookmark.className = 'goto-tab-btn';
    this.tabBtnBookmark.textContent = '책갈피';
    this.tabBtnBookmark.addEventListener('click', () => this.switchTab('bookmark'));

    tabBar.appendChild(this.tabBtnPage);
    tabBar.appendChild(this.tabBtnBookmark);
    body.appendChild(tabBar);

    // ─── 쪽 패널 ───
    this.pagePanel = document.createElement('div');
    this.pagePanel.className = 'goto-panel';

    const totalPages = this.services.wasm.pageCount;
    const row = document.createElement('div');
    row.className = 'dialog-row';
    const label = document.createElement('label');
    label.textContent = '쪽 번호:';
    label.style.width = '60px';
    this.pageInput = document.createElement('input');
    this.pageInput.type = 'number';
    this.pageInput.min = '1';
    this.pageInput.step = '1';
    this.pageInput.dataset.modalEnterConfirm = 'true';
    this.pageInput.max = String(totalPages);
    this.pageInput.value = '1';
    this.pageInput.style.width = '80px';
    this.pageInput.style.height = '24px';
    this.pageInput.style.border = '1px solid #aaa';
    this.pageInput.style.padding = '0 4px';
    this.pageInput.style.fontSize = '12px';

    const rangeLabel = document.createElement('span');
    rangeLabel.textContent = ` / ${totalPages}쪽`;
    rangeLabel.style.color = '#666';

    row.appendChild(label);
    row.appendChild(this.pageInput);
    row.appendChild(rangeLabel);
    this.pagePanel.appendChild(row);

    this.statusLabel = document.createElement('div');
    this.statusLabel.setAttribute('role', 'status');
    this.pageInput.addEventListener('input', () => { this.statusLabel.textContent = ''; });
    this.statusLabel.style.color = '#c00';
    this.statusLabel.style.fontSize = '11px';
    this.statusLabel.style.marginTop = '4px';
    this.pagePanel.appendChild(this.statusLabel);
    body.appendChild(this.pagePanel);

    // ─── 책갈피 패널 ───
    this.bookmarkPanel = document.createElement('div');
    this.bookmarkPanel.className = 'goto-panel';

    this.bookmarkList = document.createElement('div');
    this.bookmarkList.className = 'goto-bookmark-list';
    this.bookmarkPanel.appendChild(this.bookmarkList);
    this.bookmarkStatus = document.createElement('div');
    this.bookmarkStatus.setAttribute('role', 'status');
    this.bookmarkStatus.style.cssText = this.statusLabel.style.cssText;
    this.bookmarkPanel.appendChild(this.bookmarkStatus);
    body.appendChild(this.bookmarkPanel);

    this.switchTab(this.activeTab);
    return body;
  }

  private switchTab(tab: 'page' | 'bookmark'): void {
    this.activeTab = tab;
    this.tabBtnPage.classList.toggle('active', tab === 'page');
    this.tabBtnBookmark.classList.toggle('active', tab === 'bookmark');
    this.pagePanel.style.display = tab === 'page' ? '' : 'none';
    this.bookmarkPanel.style.display = tab === 'bookmark' ? '' : 'none';
    if (tab === 'bookmark') {
      this.refreshBookmarks();
    }
  }

  private refreshBookmarks(): void {
    this.bookmarkList.replaceChildren();
    this.selectedBookmark = null;
    this.bookmarkStatus.textContent = '';
    const bookmarks = this.services.wasm.getBookmarks();
    if (bookmarks.length === 0) {
      const empty = document.createElement('div');
      empty.style.cssText = 'color:#999;font-size:11px;padding:12px;text-align:center';
      empty.textContent = '등록된 책갈피가 없습니다.';
      this.bookmarkList.appendChild(empty);
      return;
    }
    // 이름순 정렬
    bookmarks.sort((a, b) => a.name.localeCompare(b.name));
    for (const bm of bookmarks) {
      const item = document.createElement('button');
      item.type = 'button';
      item.className = 'goto-bookmark-item';
      item.setAttribute('aria-pressed', 'false');
      item.textContent = bm.name || '(이름 없음)';
      item.addEventListener('click', (event) => {
        this.bookmarkList.querySelectorAll('.goto-bookmark-item').forEach(el => {
          el.classList.remove('selected');
          el.setAttribute('aria-pressed', 'false');
        });
        item.classList.add('selected');
        item.setAttribute('aria-pressed', 'true');
        this.selectedBookmark = bm;
        this.bookmarkStatus.textContent = '';
        if (event.detail === 0 && this.moveToBookmark()) this.hide();
      });
      item.addEventListener('dblclick', () => {
        this.selectedBookmark = bm;
        if (this.moveToBookmark()) this.hide();
      });
      this.bookmarkList.appendChild(item);
    }
  }

  private moveToBookmark(): boolean {
    if (!this.selectedBookmark) {
      this.bookmarkStatus.textContent = '이동할 책갈피를 선택하세요.';
      return false;
    }
    const bm = this.selectedBookmark;
    const ih = this.services.getInputHandler();
    // 표 문단 등 커서 이동 불가 → 인접 문단 탐색
    if (!ih || !(this.tryMoveCursor(ih, bm.sec, bm.para, bm.charPos) || this.fallbackMove(ih, bm.sec, bm.para))) {
      this.bookmarkStatus.textContent = '해당 책갈피로 이동할 수 없습니다.';
      return false;
    }
    this.bookmarkStatus.textContent = '';
    return true;
  }

  /** moveCursorTo 래퍼 — 성공하면 true */
  private tryMoveCursor(ih: any, sec: number, para: number, offset: number): boolean {
    return ih.moveCursorTo({ sectionIndex: sec, paragraphIndex: para, charOffset: offset });
  }

  /** 지정 문단 전후 ±5 범위에서 커서 이동 가능한 문단 탐색 */
  private fallbackMove(ih: any, sec: number, para: number): boolean {
    for (let d = 1; d <= 5; d++) {
      if (this.tryMoveCursor(ih, sec, para + d, 0)) return true;
      if (para - d >= 0 && this.tryMoveCursor(ih, sec, para - d, 0)) return true;
    }
    return false;
  }

  show(): void {
    super.show();
    if (this.activeTab === 'page') {
      const ih = this.services.getInputHandler();
      if (ih) {
        const pos = ih.getCursorPosition();
        const pageResult = this.services.wasm.getPageOfPosition(pos.sectionIndex, pos.paragraphIndex);
        if (pageResult.ok && pageResult.page != null) {
          this.pageInput.value = String(pageResult.page + 1);
        }
      }
      this.pageInput.focus();
      this.pageInput.select();
    }
  }

  protected onConfirm(): void | boolean {
    if (this.activeTab === 'bookmark') {
      return this.moveToBookmark();
    }

    const totalPages = this.services.wasm.pageCount;
    const pageNum = this.pageInput.valueAsNumber;

    if (!Number.isInteger(pageNum) || pageNum < 1 || pageNum > totalPages) {
      this.statusLabel.textContent = `1~${totalPages} 범위의 정수 쪽 번호를 입력하세요.`;
      this.pageInput.focus();
      return false;
    }

    const posResult = this.services.wasm.getPositionOfPage(pageNum - 1);
    if (!posResult.ok || posResult.sec == null || posResult.para == null) {
      this.statusLabel.textContent = '해당 쪽을 찾을 수 없습니다.';
      this.pageInput.focus();
      return false;
    }

    const ih = this.services.getInputHandler();
    if (!ih?.moveCursorTo({
      sectionIndex: posResult.sec,
      paragraphIndex: posResult.para,
      charOffset: posResult.charOffset ?? 0,
    })) {
      this.statusLabel.textContent = '해당 쪽으로 이동할 수 없습니다.';
      this.pageInput.focus();
      return false;
    }
  }
}
