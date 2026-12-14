/**
 * 모달 다이얼로그 베이스 클래스 (WebGian dialog_wrap 패턴)
 *
 * DOM은 show() 호출 시 생성된다 (ES2022 class field 초기화 순서 이슈 방지).
 */
export abstract class ModalDialog {
  /** 열린 순서대로 쌓인 모달 (마지막이 최상위) */
  private static openStack: ModalDialog[] = [];

  protected overlay!: HTMLDivElement;
  protected dialog!: HTMLDivElement;
  private title: string;
  private width: number;
  private built = false;
  private opener: HTMLElement | null = null;
  private captureHandler: ((e: KeyboardEvent) => void) | null = null;

  constructor(title: string, width: number) {
    this.title = title;
    this.width = width;
  }

  private build(): void {
    if (this.built) return;
    this.built = true;

    this.overlay = document.createElement('div');
    this.overlay.className = 'modal-overlay';

    this.dialog = document.createElement('div');
    this.dialog.className = 'dialog-wrap';
    this.dialog.setAttribute('role', 'dialog');
    this.dialog.setAttribute('aria-modal', 'true');
    this.dialog.setAttribute('aria-label', this.title);
    this.dialog.style.width = `${this.width}px`;

    // 타이틀 바
    const titleBar = document.createElement('div');
    titleBar.className = 'dialog-title';
    titleBar.textContent = this.title;

    const closeBtn = document.createElement('button');
    closeBtn.className = 'dialog-close';
    closeBtn.setAttribute('aria-label', '닫기');
    closeBtn.textContent = '\u00D7'; // ×
    closeBtn.addEventListener('click', () => this.hide());
    titleBar.appendChild(closeBtn);

    this.dialog.appendChild(titleBar);

    // 본문
    const body = this.createBody();
    body.classList.add('dialog-body');
    this.dialog.appendChild(body);

    // 하단 버튼
    const footer = document.createElement('div');
    footer.className = 'dialog-footer';

    const confirmBtn = document.createElement('button');
    confirmBtn.className = 'dialog-btn dialog-btn-primary';
    confirmBtn.textContent = '확인';
    confirmBtn.addEventListener('click', () => {
      const shouldClose = this.onConfirm();
      if (shouldClose !== false) this.hide();
    });

    const cancelBtn = document.createElement('button');
    cancelBtn.className = 'dialog-btn';
    cancelBtn.textContent = '취소';
    cancelBtn.addEventListener('click', () => this.hide());

    footer.appendChild(confirmBtn);
    footer.appendChild(cancelBtn);
    this.dialog.appendChild(footer);

    this.overlay.appendChild(this.dialog);

    // 오버레이 클릭 시 닫기 (다이얼로그 외부)
    this.overlay.addEventListener('click', (e) => {
      if (e.target === this.overlay) this.hide();
    });

  }

  show(): void {
    this.build();
    if (this.overlay.isConnected) return;
    this.opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    document.body.appendChild(this.overlay);
    ModalDialog.openStack.push(this);

    // document capture 단계에서 키 이벤트를 가로채 편집 영역 도달 차단
    // input/textarea 내부의 일반 타이핑은 허용한다.
    this.captureHandler = (e: KeyboardEvent) => {
      // 겹쳐 열린 모달(옵션 → 글꼴 세트 → 편집)은 모두 핸들러를 등록하므로
      // 최상위 모달만 키보드를 처리한다. 아래 모달이 Tab 포커스를 빼앗지 않게 한다.
      if (ModalDialog.openStack[ModalDialog.openStack.length - 1] !== this) return;
      const target = e.target as HTMLElement | null;
      const isEditable = target instanceof HTMLInputElement
        || target instanceof HTMLTextAreaElement
        || target instanceof HTMLSelectElement;

      if (e.isComposing || e.keyCode === 229) {
        e.stopPropagation();
        return;
      }
      if (e.key === 'Tab') {
        const controls = Array.from(this.dialog.querySelectorAll<HTMLElement>('button, input, select, textarea, a[href], [tabindex]'))
          .filter(node => node.tabIndex >= 0 && !node.matches(':disabled') && node.getClientRects().length > 0);
        e.stopPropagation();
        e.preventDefault();
        if (controls.length) {
          const index = controls.indexOf(document.activeElement as HTMLElement);
          const next = index < 0 ? (e.shiftKey ? controls.length - 1 : 0)
            : (index + (e.shiftKey ? -1 : 1) + controls.length) % controls.length;
          controls[next].focus();
        }
        return;
      }
      if (e.key === 'Escape') {
        e.stopPropagation();
        e.preventDefault();
        this.hide();
        return;
      }
      // A focused button keeps its own keyboard action instead of invoking Confirm.
      if (target instanceof HTMLButtonElement && this.dialog.contains(target) && (e.key === 'Enter' || e.key === ' ')) {
        e.stopPropagation();
        return;
      }
      const explicitEnter = target instanceof HTMLInputElement && this.dialog.contains(target)
        && target.dataset.modalEnterConfirm === 'true';
      if (e.key === 'Enter' && (!isEditable || explicitEnter)) {
        e.stopPropagation();
        e.preventDefault();
        if (explicitEnter && e.repeat) return;
        const btn = this.dialog.querySelector('.dialog-btn-primary') as HTMLButtonElement | null;
        btn?.click();
        return;
      }
      // 편집 가능한 요소 내부 → 키 입력 허용, 외부 전파만 차단
      e.stopPropagation();
      if (!isEditable) {
        e.preventDefault();
      }
    };
    document.addEventListener('keydown', this.captureHandler, true);

    // 확인 버튼에 포커스 → 시각적 피드백 + 접근성
    const btn = this.dialog.querySelector('.dialog-btn-primary') as HTMLButtonElement | null;
    btn?.focus();
  }

  hide(): void {
    if (this.captureHandler) {
      document.removeEventListener('keydown', this.captureHandler, true);
      this.captureHandler = null;
    }
    const stackIndex = ModalDialog.openStack.indexOf(this);
    if (stackIndex >= 0) ModalDialog.openStack.splice(stackIndex, 1);
    const restore = this.overlay?.contains(document.activeElement);
    const opener = this.opener;
    this.opener = null;
    this.overlay?.remove();
    // A successful command may already have moved focus back into the editor.
    if (restore && opener?.isConnected) opener.focus({ preventScroll: true });
  }

  /** 서브클래스에서 본문 DOM을 생성 */
  protected abstract createBody(): HTMLElement;

  /** 서브클래스에서 확인 버튼 동작 구현. false 반환 시 대화상자 유지 */
  protected abstract onConfirm(): void | boolean;
}
