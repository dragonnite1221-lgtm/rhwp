import { ModalDialog } from './dialog';
import type { WasmBridge } from '@/core/wasm-bridge';
import type { EventBus } from '@/core/event-bus';

const HWPUNIT_PER_MM = 7200 / 25.4;

function hwpunitToMm(hu: number): number {
  return Math.round(hu / HWPUNIT_PER_MM * 10) / 10;
}

function mmToHwpunit(mm: number): number {
  return Math.round(mm * HWPUNIT_PER_MM);
}

const LABEL_MIN_W = '80px';

export class ColumnSettingsDialog extends ModalDialog {
  private wasm: WasmBridge;
  private eventBus: EventBus;
  private sectionIdx: number;

  private countInput!: HTMLInputElement;
  private typeSelect!: HTMLSelectElement;
  private sameWidthCheck!: HTMLInputElement;
  private spacingInput!: HTMLInputElement;
  private feedback!: HTMLParagraphElement;
  private original: ReturnType<WasmBridge['getColumnDef']> | null = null;

  constructor(wasm: WasmBridge, eventBus: EventBus, sectionIdx: number) {
    super('다단 설정', 360);
    this.wasm = wasm;
    this.eventBus = eventBus;
    this.sectionIdx = sectionIdx;
  }

  show(): void {
    super.show();
    this.populateFields();
  }

  protected createBody(): HTMLElement {
    const body = document.createElement('div');

    const addRow = (label: string): HTMLElement => {
      const row = document.createElement('div');
      row.style.cssText = 'display:flex;align-items:center;margin-bottom:10px;gap:8px;';
      const lbl = document.createElement('label');
      lbl.textContent = label;
      lbl.style.cssText = `min-width:${LABEL_MIN_W};font-size:13px;`;
      row.appendChild(lbl);
      body.appendChild(row);
      return row;
    };

    // 단 수
    const countRow = addRow('단 수');
    this.countInput = document.createElement('input');
    this.countInput.type = 'number';
    this.countInput.min = '1';
    this.countInput.max = '8';
    this.countInput.style.cssText = 'width:60px;padding:4px 6px;font-size:13px;';
    countRow.appendChild(this.countInput);

    // 단 종류
    const typeRow = addRow('종류');
    this.typeSelect = document.createElement('select');
    this.typeSelect.style.cssText = 'width:120px;padding:4px;font-size:13px;';
    for (const [val, text] of [['0', '일반'], ['1', '배분'], ['2', '평행']]) {
      const opt = document.createElement('option');
      opt.value = val;
      opt.textContent = text;
      this.typeSelect.appendChild(opt);
    }
    typeRow.appendChild(this.typeSelect);

    // 너비 동일
    const sameRow = addRow('너비 동일');
    this.sameWidthCheck = document.createElement('input');
    this.sameWidthCheck.type = 'checkbox';
    sameRow.appendChild(this.sameWidthCheck);

    // 단 간격
    const spacingRow = addRow('간격 (mm)');
    this.spacingInput = document.createElement('input');
    this.spacingInput.type = 'number';
    this.spacingInput.min = '0';
    this.spacingInput.step = '0.5';
    this.spacingInput.style.cssText = 'width:80px;padding:4px 6px;font-size:13px;';
    spacingRow.appendChild(this.spacingInput);

    this.feedback = document.createElement('p');
    this.feedback.setAttribute('role', 'alert');
    body.appendChild(this.feedback);
    return body;
  }

  private populateFields(): void {
    this.original = null;
    this.feedback.textContent = '';
    try {
      const def = this.wasm.getColumnDef(this.sectionIdx);
      this.original = def;
      this.countInput.value = String(Math.max(def.columnCount, 1));
      this.typeSelect.value = String(def.columnType);
      this.sameWidthCheck.checked = def.sameWidth;
      this.spacingInput.value = String(hwpunitToMm(def.spacing));
    } catch {
      this.countInput.value = '1';
      this.typeSelect.value = '0';
      this.sameWidthCheck.checked = true;
      this.spacingInput.value = '';
      this.feedback.textContent = '현재 다단 설정을 읽지 못했어요. 문서를 확인한 뒤 창을 다시 열어 주세요.';
    }
  }

  protected onConfirm(): boolean {
    const original = this.original;
    if (!original) return false;

    const count = this.countInput.valueAsNumber;
    const type = Number(this.typeSelect.value);
    const sameWidth = this.sameWidthCheck.checked;
    const mm = this.spacingInput.valueAsNumber;
    const keepsOriginalSpacing = mm === hwpunitToMm(original.spacing);
    const spacingHu = keepsOriginalSpacing ? original.spacing : mmToHwpunit(mm);
    // A newly entered negative distance can round to the stored zero gap.
    // Validate the input itself before deciding the dialog has no changes.
    if (!Number.isFinite(mm) || (!keepsOriginalSpacing && (mm < 0 || spacingHu > 32767))) {
      this.feedback.textContent = '단 간격을 입력 범위 안의 숫자로 입력해 주세요.';
      this.spacingInput.focus();
      return false;
    }
    if (count === Math.max(original.columnCount, 1) && type === original.columnType &&
        sameWidth === original.sameWidth && spacingHu === original.spacing) {
      return true;
    }
    if (!Number.isInteger(count) || count < 1 || count > 8) {
      this.feedback.textContent = '단 수는 1에서 8 사이의 정수로 입력해 주세요.';
      this.countInput.focus();
      return false;
    }
    // This dialog has no per-column width or gap inputs. Do not submit
    // settings that would need missing widths or silently ignore a new gap.
    if (!sameWidth && count > 1 &&
        (original.sameWidth || count !== original.columnCount || !keepsOriginalSpacing)) {
      this.feedback.textContent = '단마다 너비가 다르면 이 창에서 단 수나 간격을 바꿀 수 없어요. 바꾸려면 너비 동일을 선택해 주세요.';
      this.sameWidthCheck.focus();
      return false;
    }
    try {
      this.wasm.setColumnDef(this.sectionIdx, count, type, sameWidth ? 1 : 0, spacingHu);
    } catch (err) {
      console.warn('[ColumnSettingsDialog] 다단 설정 실패:', err);
      this.feedback.textContent = '다단 설정을 적용하지 못했어요. 입력값은 유지했어요.';
      return false;
    }
    this.eventBus.emit('document-changed');
    return true;
  }
}
