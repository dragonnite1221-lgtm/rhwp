import { ModalDialog } from './dialog';
import { appendSvgMarkup } from './dom-utils';
import type { WasmBridge } from '@/core/wasm-bridge';
import type { PageDef } from '@/core/types';
import type { EventBus } from '@/core/event-bus';

const HWPUNIT_PER_MM = 7200 / 25.4; // ≈283.46

function hwpunitToMm(hu: number): number {
  return Math.round(hu * 25.4 / 7200 * 10) / 10; // 소수 1자리
}

function mmToHwpunit(mm: number): number {
  return Math.round(mm * HWPUNIT_PER_MM);
}

/** 용지 프리셋 (이름 → [폭, 길이] HWPUNIT) */
const PAPER_PRESETS: [string, number, number][] = [
  ['A4',     59528,  84188],
  ['A3',     84188, 119055],
  ['B4',     72850, 103040],
  ['B5',     51502,  72850],
  ['Letter', 62208,  80496],
  ['Legal',  62208, 102816],
];

/** 용지 방향 SVG 아이콘 (세로/가로) */
const ORIENT_ICONS: Record<string, string> = {
  portrait: `<svg width="28" height="36" viewBox="0 0 28 36"><rect x="1" y="1" width="26" height="34" rx="2" fill="#fff" stroke="#748bc9" stroke-width="1.5"/><line x1="6" y1="8" x2="22" y2="8" stroke="#aab" stroke-width="1.2"/><line x1="6" y1="12" x2="22" y2="12" stroke="#aab" stroke-width="1.2"/><line x1="6" y1="16" x2="18" y2="16" stroke="#aab" stroke-width="1.2"/></svg>`,
  landscape: `<svg width="36" height="28" viewBox="0 0 36 28"><rect x="1" y="1" width="34" height="26" rx="2" fill="#fff" stroke="#748bc9" stroke-width="1.5"/><line x1="6" y1="7" x2="30" y2="7" stroke="#aab" stroke-width="1.2"/><line x1="6" y1="11" x2="30" y2="11" stroke="#aab" stroke-width="1.2"/><line x1="6" y1="15" x2="24" y2="15" stroke="#aab" stroke-width="1.2"/></svg>`,
};

/** 제본 SVG 아이콘 (한쪽/맞쪽/위로) */
const BINDING_ICONS: Record<string, string> = {
  single: `<svg width="24" height="32" viewBox="0 0 24 32"><rect x="1" y="1" width="22" height="30" rx="1.5" fill="#fff" stroke="#748bc9" stroke-width="1.2"/><line x1="5" y1="7" x2="19" y2="7" stroke="#bbc" stroke-width="1"/><line x1="5" y1="10" x2="19" y2="10" stroke="#bbc" stroke-width="1"/><line x1="5" y1="13" x2="15" y2="13" stroke="#bbc" stroke-width="1"/></svg>`,
  duplex: `<svg width="32" height="32" viewBox="0 0 32 32"><rect x="1" y="1" width="13" height="30" rx="1.5" fill="#fff" stroke="#748bc9" stroke-width="1.2"/><rect x="18" y="1" width="13" height="30" rx="1.5" fill="#fff" stroke="#748bc9" stroke-width="1.2"/><line x1="14" y1="4" x2="14" y2="28" stroke="#335095" stroke-width="1.5" stroke-dasharray="2,2"/></svg>`,
  top: `<svg width="24" height="32" viewBox="0 0 24 32"><rect x="1" y="1" width="22" height="13" rx="1.5" fill="#fff" stroke="#748bc9" stroke-width="1.2"/><rect x="1" y="18" width="22" height="13" rx="1.5" fill="#fff" stroke="#748bc9" stroke-width="1.2"/><line x1="4" y1="15" x2="20" y2="15" stroke="#335095" stroke-width="1.5" stroke-dasharray="2,2"/></svg>`,
};

export class PageSetupDialog extends ModalDialog {
  private wasm: WasmBridge;
  private eventBus: EventBus;
  private sectionIdx: number;
  private pageDef!: PageDef;
  // Dimensions in the document's orientation-independent order, from the original or a chosen preset.
  private referenceWidth = 0;
  private referenceHeight = 0;

  // 입력 필드 참조
  private paperSelect!: HTMLSelectElement;
  private widthInput!: HTMLInputElement;
  private heightInput!: HTMLInputElement;
  private dimensionError!: HTMLParagraphElement;
  private marginError!: HTMLParagraphElement;
  private applyError!: HTMLParagraphElement;
  private landscapeRadios!: HTMLInputElement[];
  private bindingRadios!: HTMLInputElement[];
  private marginInputs!: Record<string, HTMLInputElement>;

  constructor(wasm: WasmBridge, eventBus: EventBus, sectionIdx: number) {
    super('편집 용지', 440);
    this.wasm = wasm;
    this.eventBus = eventBus;
    this.sectionIdx = sectionIdx;
  }

  show(): void {
    try {
      this.pageDef = this.wasm.getPageDef(this.sectionIdx);
    } catch {
      alert('현재 구역의 용지 설정을 읽을 수 없어요. 문서를 확인한 뒤 다시 열어 주세요.');
      return;
    }
    super.show(); // build() → createBody() 호출
    this.populateFields();
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');

    // ── 용지 종류 ──
    const paperSection = this.createSection('용지 종류');
    const paperRow = this.row();

    this.paperSelect = document.createElement('select');
    this.paperSelect.className = 'dialog-select';
    this.paperSelect.style.width = '100px';
    for (const [name] of PAPER_PRESETS) {
      const opt = document.createElement('option');
      opt.value = name;
      opt.textContent = name;
      this.paperSelect.appendChild(opt);
    }
    const customOpt = document.createElement('option');
    customOpt.value = 'custom';
    customOpt.textContent = '사용자 정의';
    this.paperSelect.appendChild(customOpt);

    this.paperSelect.addEventListener('change', () => this.onPaperChange());
    paperRow.appendChild(this.paperSelect);

    const dimRow = this.row();
    dimRow.appendChild(this.label('폭'));
    this.widthInput = this.numberInput();
    dimRow.appendChild(this.widthInput);
    dimRow.appendChild(this.unit('mm'));
    dimRow.appendChild(this.label('길이'));
    this.heightInput = this.numberInput();
    dimRow.appendChild(this.heightInput);
    dimRow.appendChild(this.unit('mm'));

    paperSection.appendChild(paperRow);
    paperSection.appendChild(dimRow);
    this.dimensionError = document.createElement('p');
    this.dimensionError.setAttribute('role', 'alert');
    this.dimensionError.hidden = true;
    paperSection.appendChild(this.dimensionError);
    body.appendChild(paperSection);

    // ── 용지 방향 + 제본 (가로 배치) ──
    const sectionsRow = document.createElement('div');
    sectionsRow.className = 'page-setup-sections';

    // 용지 방향
    const orientSection = this.createSection('용지 방향');
    const orientRow = document.createElement('div');
    orientRow.className = 'dialog-icon-radio-group';
    this.landscapeRadios = [
      this.iconRadio('orient', '세로', 'false', ORIENT_ICONS.portrait, orientRow),
      this.iconRadio('orient', '가로', 'true', ORIENT_ICONS.landscape, orientRow),
    ];
    for (const r of this.landscapeRadios) {
      r.addEventListener('change', () => this.onOrientChange());
    }
    orientSection.appendChild(orientRow);

    // 제본
    const bindSection = this.createSection('제본');
    const bindRow = document.createElement('div');
    bindRow.className = 'dialog-icon-radio-group';
    this.bindingRadios = [
      this.iconRadio('binding', '한쪽', '0', BINDING_ICONS.single, bindRow),
      this.iconRadio('binding', '맞쪽', '1', BINDING_ICONS.duplex, bindRow),
      this.iconRadio('binding', '위로', '2', BINDING_ICONS.top, bindRow),
    ];
    bindSection.appendChild(bindRow);

    sectionsRow.appendChild(orientSection);
    sectionsRow.appendChild(bindSection);
    body.appendChild(sectionsRow);

    // ── 용지 여백 ──
    const marginSection = this.createSection('용지 여백');
    const marginGrid = document.createElement('div');
    marginGrid.className = 'margin-grid';

    this.marginInputs = {} as Record<string, HTMLInputElement>;
    const fields: [string, string][] = [
      ['marginTop', '위쪽'],
      ['marginBottom', '아래쪽'],
      ['marginLeft', '왼쪽'],
      ['marginRight', '오른쪽'],
      ['marginHeader', '머리말'],
      ['marginFooter', '꼬리말'],
      ['marginGutter', '제본'],
    ];

    // 2열 배치: grid 직접 자식으로 배치 (label, input, unit × 2)
    const pairs: [number, number | null][] = [[0, 1], [2, 3], [4, 5], [6, null]];
    for (const [a, b] of pairs) {
      marginGrid.appendChild(this.label(fields[a][1]));
      this.marginInputs[fields[a][0]] = this.numberInput();
      marginGrid.appendChild(this.marginInputs[fields[a][0]]);
      marginGrid.appendChild(this.unit('mm'));
      if (b !== null) {
        marginGrid.appendChild(this.label(fields[b][1]));
        this.marginInputs[fields[b][0]] = this.numberInput();
        marginGrid.appendChild(this.marginInputs[fields[b][0]]);
        marginGrid.appendChild(this.unit('mm'));
      }
    }
    marginSection.appendChild(marginGrid);
    this.marginError = document.createElement('p');
    this.marginError.setAttribute('role', 'alert');
    this.marginError.hidden = true;
    marginSection.appendChild(this.marginError);
    body.appendChild(marginSection);

    // ── 적용 범위 ──
    const scopeRow = this.row();
    scopeRow.appendChild(this.label('적용 범위'));
    const scope = document.createElement('span');
    scope.textContent = `현재 구역 (구역 ${this.sectionIdx + 1})`;
    scopeRow.appendChild(scope);
    scopeRow.style.marginTop = '4px';
    body.appendChild(scopeRow);
    this.applyError = document.createElement('p');
    this.applyError.setAttribute('role', 'alert');
    this.applyError.tabIndex = -1;
    this.applyError.hidden = true;
    body.appendChild(this.applyError);

    return body;
  }

  protected onConfirm(): void | false {
    const original = this.pageDef;
    this.marginError.hidden = true;
    this.applyError.hidden = true;
    const landscape = this.landscapeRadios[1].checked;
    // The one-decimal display is only a preview; do not turn unchanged values back into coarser units.
    const read = (input: HTMLInputElement, exact: number) => {
      const shown = input.valueAsNumber;
      return shown === hwpunitToMm(exact) ? exact : mmToHwpunit(shown);
    };
    const [w, h] = landscape ? [this.heightInput, this.widthInput] : [this.widthInput, this.heightInput];
    const width = read(w, this.referenceWidth);
    const height = read(h, this.referenceHeight);
    const validDimension = (value: number) => Number.isInteger(value) && value > 0 && value <= 0xffffffff;
    const invalid = !validDimension(width) ? w : !validDimension(height) ? h : null;
    if (invalid) {
      this.dimensionError.hidden = false;
      this.dimensionError.textContent = '용지의 폭과 길이에는 0보다 큰 값을 입력해 주세요.';
      invalid.focus();
      return false;
    }
    this.dimensionError.hidden = true;
    const newDef: PageDef = {
      width,
      height,
      marginLeft: read(this.marginInputs['marginLeft'], original.marginLeft),
      marginRight: read(this.marginInputs['marginRight'], original.marginRight),
      marginTop: read(this.marginInputs['marginTop'], original.marginTop),
      marginBottom: read(this.marginInputs['marginBottom'], original.marginBottom),
      marginHeader: read(this.marginInputs['marginHeader'], original.marginHeader),
      marginFooter: read(this.marginInputs['marginFooter'], original.marginFooter),
      marginGutter: read(this.marginInputs['marginGutter'], original.marginGutter),
      landscape,
      binding: parseInt(this.bindingRadios.find(r => r.checked)?.value ?? '0'),
    };
    for (const key of ['marginTop', 'marginBottom', 'marginLeft', 'marginRight', 'marginHeader', 'marginFooter', 'marginGutter'] as const) {
      const value = newDef[key];
      const input = this.marginInputs[key];
      if (input.valueAsNumber < 0 || !Number.isInteger(value) || value > 0xffffffff) {
        this.marginError.textContent = '여백을 숫자로 입력해 주세요. 여백을 없애려면 0을 입력해 주세요.';
        this.marginError.hidden = false;
        input.focus();
        return false;
      }
    }
    if ((Object.keys(newDef) as (keyof PageDef)[]).every(key => newDef[key] === original[key])) return;

    // Changing a single valid number can still remove all room for text.
    // Keep legacy geometry when the user did not edit that axis.
    const physical = (page: PageDef) => page.landscape ? [page.height, page.width] : [page.width, page.height];
    const [pageWidth, pageHeight] = physical(newDef);
    const [oldWidth, oldHeight] = physical(original);
    const axes = [
      { size: pageWidth, oldSize: oldWidth, input: this.widthInput,
        keys: ['marginLeft', 'marginRight', 'marginGutter'] as const,
        message: '왼쪽·오른쪽·제본 여백이 용지 폭보다 작아야 본문을 넣을 수 있어요.' },
      { size: pageHeight, oldSize: oldHeight, input: this.heightInput,
        keys: ['marginTop', 'marginBottom', 'marginHeader', 'marginFooter'] as const,
        message: '위쪽·아래쪽·머리말·꼬리말 여백이 용지 길이보다 작아야 본문을 넣을 수 있어요.' },
    ];
    for (const { size, oldSize, input, keys, message } of axes) {
      const changed = keys.find(key => newDef[key] !== original[key]);
      if ((changed || size !== oldSize) && keys.reduce((sum, key) => sum + newDef[key], 0) >= size) {
        this.marginError.textContent = message;
        this.marginError.hidden = false;
        (changed ? this.marginInputs[changed] : !input.disabled ? input : this.paperSelect).focus();
        return false;
      }
    }

    let saved = false;
    try {
      saved = this.wasm.setPageDef(this.sectionIdx, newDef).ok === true;
    } catch { /* Keep the form open when the document engine rejects the change. */ }
    if (!saved) {
      this.applyError.textContent = '용지 설정을 적용하지 못했어요. 다시 시도하거나 취소해 주세요.';
      this.applyError.hidden = false;
      this.applyError.focus();
      return false;
    }
    this.eventBus.emit('document-changed');
  }

  private populateFields(): void {
    const pd = this.pageDef;
    this.referenceWidth = pd.width;
    this.referenceHeight = pd.height;
    // 용지 종류 매칭
    let w = pd.width;
    let h = pd.height;
    // landscape면 실제 표시 크기로 교환
    if (pd.landscape) { [w, h] = [h, w]; }

    const matched = PAPER_PRESETS.find(([, pw, ph]) =>
      (pw === pd.width && ph === pd.height) || (pw === pd.height && ph === pd.width)
    );
    this.paperSelect.value = matched ? matched[0] : 'custom';
    this.widthInput.value = hwpunitToMm(w).toFixed(1);
    this.heightInput.value = hwpunitToMm(h).toFixed(1);
    this.widthInput.disabled = !!matched;
    this.heightInput.disabled = !!matched;

    // 방향
    this.landscapeRadios[pd.landscape ? 1 : 0].checked = true;
    this.updateIconRadioState('orient');

    // 제본
    const bindIdx = Math.min(pd.binding, 2);
    this.bindingRadios[bindIdx].checked = true;
    this.updateIconRadioState('binding');

    // 여백
    this.marginInputs['marginTop'].value = hwpunitToMm(pd.marginTop).toFixed(1);
    this.marginInputs['marginBottom'].value = hwpunitToMm(pd.marginBottom).toFixed(1);
    this.marginInputs['marginLeft'].value = hwpunitToMm(pd.marginLeft).toFixed(1);
    this.marginInputs['marginRight'].value = hwpunitToMm(pd.marginRight).toFixed(1);
    this.marginInputs['marginHeader'].value = hwpunitToMm(pd.marginHeader).toFixed(1);
    this.marginInputs['marginFooter'].value = hwpunitToMm(pd.marginFooter).toFixed(1);
    this.marginInputs['marginGutter'].value = hwpunitToMm(pd.marginGutter).toFixed(1);
  }

  private onPaperChange(): void {
    const val = this.paperSelect.value;
    const preset = PAPER_PRESETS.find(([name]) => name === val);
    if (preset) {
      this.referenceWidth = preset[1];
      this.referenceHeight = preset[2];
      const landscape = this.landscapeRadios[1].checked;
      const [w, h] = landscape ? [preset[2], preset[1]] : [preset[1], preset[2]];
      this.widthInput.value = hwpunitToMm(w).toFixed(1);
      this.heightInput.value = hwpunitToMm(h).toFixed(1);
      this.widthInput.disabled = true;
      this.heightInput.disabled = true;
    } else {
      this.widthInput.disabled = false;
      this.heightInput.disabled = false;
    }
  }

  private onOrientChange(): void {
    // 폭/길이 교환
    const w = this.widthInput.value;
    this.widthInput.value = this.heightInput.value;
    this.heightInput.value = w;
    this.updateIconRadioState('orient');
  }

  /** 아이콘 라디오 버튼의 선택 상태를 CSS 클래스로 반영 */
  private updateIconRadioState(groupName: string): void {
    const radios = groupName === 'orient' ? this.landscapeRadios : this.bindingRadios;
    for (const r of radios) {
      const card = r.closest('.icon-radio-card');
      if (card) {
        card.classList.toggle('selected', r.checked);
      }
    }
  }

  // ─── DOM 헬퍼 ─────────────────────────────

  private createSection(title: string): HTMLDivElement {
    const sec = document.createElement('div');
    sec.className = 'dialog-section';
    const t = document.createElement('div');
    t.className = 'dialog-section-title';
    t.textContent = title;
    sec.appendChild(t);
    return sec;
  }

  private row(): HTMLDivElement {
    const r = document.createElement('div');
    r.className = 'dialog-row';
    return r;
  }

  private label(text: string): HTMLSpanElement {
    const l = document.createElement('span');
    l.className = 'dialog-label';
    l.textContent = text;
    return l;
  }

  private numberInput(): HTMLInputElement {
    const inp = document.createElement('input');
    inp.type = 'number';
    inp.className = 'dialog-input';
    inp.step = '0.1';
    inp.min = '0';
    return inp;
  }

  private unit(text: string): HTMLSpanElement {
    const u = document.createElement('span');
    u.className = 'dialog-unit';
    u.textContent = text;
    return u;
  }

  /** 아이콘+텍스트 라디오 카드 — 라디오 input을 반환, 카드를 container에 추가 */
  private iconRadio(
    name: string, labelText: string, value: string,
    svgHtml: string, container: HTMLElement,
  ): HTMLInputElement {
    const card = document.createElement('label');
    card.className = 'icon-radio-card';

    const inp = document.createElement('input');
    inp.type = 'radio';
    inp.name = name;
    inp.value = value;
    inp.className = 'icon-radio-input';
    inp.addEventListener('change', () => this.updateIconRadioState(name));

    const iconWrap = document.createElement('span');
    iconWrap.className = 'icon-radio-icon';
    appendSvgMarkup(iconWrap, svgHtml);

    const text = document.createElement('span');
    text.className = 'icon-radio-text';
    text.textContent = labelText;

    card.appendChild(inp);
    card.appendChild(iconWrap);
    card.appendChild(text);
    container.appendChild(card);
    return inp;
  }
}
