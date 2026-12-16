import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Browser-free check of ColumnSettingsDialog.onConfirm (column-settings.test.mjs needs the dev server).
const dataModule = (source) => 'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source));
const read = (name) => readFileSync(new URL('../src/ui/' + name, import.meta.url), 'utf8');
const moduleText = read('column-settings-dialog.ts').replace("'./dialog'", JSON.stringify(dataModule(read('dialog.ts'))));
const { ColumnSettingsDialog } = await import(dataModule(moduleText));

const field = (value) => ({
  value: String(value), checked: false, focused: false,
  get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
  focus() { this.focused = true; },
});

function fixture(def = { columnCount: 2, columnType: 0, sameWidth: true, spacing: 2288 }, fail = false) {
  const calls = [], events = [];
  const wasm = { setColumnDef(...args) { if (fail) throw new Error('rejected'); calls.push(args); } };
  const dialog = new ColumnSettingsDialog(wasm, { emit: (name) => events.push(name) }, 0);
  dialog.original = def;
  dialog.feedback = { textContent: '' };
  dialog.countInput = field(Math.max(def.columnCount, 1));
  dialog.typeSelect = field(def.columnType);
  dialog.sameWidthCheck = { checked: def.sameWidth, focus() { this.focused = true; } };
  // populateFields shows the gap rounded to 0.1 mm (2288 HU -> 8.1 mm).
  dialog.spacingInput = field(Math.round(def.spacing / (7200 / 25.4) * 10) / 10);
  return { dialog, calls, events };
}

test('confirming without edits writes nothing', () => {
  const f = fixture();
  assert.equal(f.dialog.onConfirm(), true);
  assert.deepEqual(f.calls, []);
  assert.deepEqual(f.events, []);
});

test('changing only the column count keeps the exact stored gap', () => {
  const f = fixture();
  f.dialog.countInput.value = '3';
  assert.equal(f.dialog.onConfirm(), true);
  assert.deepEqual(f.calls, [[0, 3, 0, 1, 2288]]);
  assert.deepEqual(f.events, ['document-changed']);
});

test('fractional count, negative gap and failed reads keep the dialog open', () => {
  const fractional = fixture();
  fractional.dialog.countInput.value = '2.5';
  assert.equal(fractional.dialog.onConfirm(), false);

  const negative = fixture({ columnCount: 2, columnType: 0, sameWidth: true, spacing: 0 });
  negative.dialog.countInput.value = '3';
  negative.dialog.spacingInput.value = '-0.001';
  assert.equal(negative.dialog.onConfirm(), false);
  assert.match(negative.dialog.feedback.textContent, /단 간격/);

  const unread = fixture();
  unread.dialog.original = null;
  assert.equal(unread.dialog.onConfirm(), false);

  for (const f of [fractional, negative, unread]) assert.deepEqual(f.calls, []);
});

test('unequal widths without width inputs and engine errors are reported, not applied', () => {
  const unequal = fixture();
  unequal.dialog.sameWidthCheck.checked = false;
  assert.equal(unequal.dialog.onConfirm(), false);
  assert.equal(unequal.dialog.sameWidthCheck.focused, true);
  assert.deepEqual(unequal.calls, []);

  const failing = fixture(undefined, true);
  failing.dialog.countInput.value = '3';
  assert.equal(failing.dialog.onConfirm(), false);
  assert.match(failing.dialog.feedback.textContent, /적용하지 못했어요/);
  assert.deepEqual(failing.events, []);
});
