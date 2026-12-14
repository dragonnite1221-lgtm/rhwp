import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// Browser-free check of PageSetupDialog.onConfirm (page-setup-precision.test.mjs needs the dev server).
const dataModule = (source) => 'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source));
const read = (name) => readFileSync(new URL('../src/ui/' + name, import.meta.url), 'utf8');
const moduleText = read('page-setup-dialog.ts')
  .replace("'./dialog'", JSON.stringify(dataModule(read('dialog.ts'))))
  .replace("'./dom-utils'", JSON.stringify(dataModule('export function appendSvgMarkup() {}')));
const { PageSetupDialog } = await import(dataModule(moduleText));

const mm = (hu) => (Math.round(hu * 25.4 / 7200 * 10) / 10).toFixed(1);
const input = (value) => ({
  value, disabled: false, focused: false,
  get valueAsNumber() { return this.value === '' ? NaN : Number(this.value); },
  focus() { this.focused = true; },
});
const error = () => ({ hidden: true, textContent: '', focus() {} });
const KEYS = ['marginLeft', 'marginRight', 'marginTop', 'marginBottom', 'marginHeader', 'marginFooter', 'marginGutter'];

function fixture(fail = false) {
  const pageDef = {
    width: 59987, height: 84237, marginLeft: 6143, marginRight: 8504, marginTop: 4923, marginBottom: 4252,
    marginHeader: 4252, marginFooter: 4252, marginGutter: 0, landscape: false, binding: 0,
  };
  const saved = [], events = [];
  const wasm = { setPageDef(sec, def) { saved.push([sec, def]); return { ok: !fail }; } };
  const dialog = new PageSetupDialog(wasm, { emit: (name) => events.push(name) }, 1);
  Object.assign(dialog, {
    pageDef, referenceWidth: pageDef.width, referenceHeight: pageDef.height,
    paperSelect: input('custom'), widthInput: input(mm(pageDef.width)), heightInput: input(mm(pageDef.height)),
    landscapeRadios: [{ checked: true }, { checked: false }], bindingRadios: [{ checked: true, value: '0' }],
    marginInputs: Object.fromEntries(KEYS.map(key => [key, input(mm(pageDef[key]))])),
    dimensionError: error(), marginError: error(), applyError: error(),
  });
  return { dialog, pageDef, saved, events };
}

test('confirming the rounded preview unchanged writes nothing', () => {
  const f = fixture();
  assert.notEqual(f.dialog.onConfirm(), false);
  assert.deepEqual(f.saved, []);
  assert.deepEqual(f.events, []);
});

test('editing one margin keeps every other exact value', () => {
  const f = fixture();
  f.dialog.marginInputs.marginTop.value = '20.1';
  assert.notEqual(f.dialog.onConfirm(), false);
  assert.deepEqual(f.saved, [[1, { ...f.pageDef, marginTop: 5698 }]]);
  assert.deepEqual(f.events, ['document-changed']);
});

test('switching to landscape keeps the exact portrait-order dimensions', () => {
  const f = fixture();
  f.dialog.landscapeRadios[0].checked = false;
  f.dialog.landscapeRadios[1].checked = true;
  [f.dialog.widthInput.value, f.dialog.heightInput.value] = [f.dialog.heightInput.value, f.dialog.widthInput.value];
  assert.notEqual(f.dialog.onConfirm(), false);
  assert.deepEqual(f.saved, [[1, { ...f.pageDef, landscape: true }]]);
});

test('invalid sizes, margins that leave no body and engine failures stay open', () => {
  const empty = fixture();
  empty.dialog.widthInput.value = '';
  assert.equal(empty.dialog.onConfirm(), false);
  assert.equal(empty.dialog.widthInput.focused, true);

  const negative = fixture();
  negative.dialog.marginInputs.marginLeft.value = '-0.001';
  assert.equal(negative.dialog.onConfirm(), false);

  const tooWide = fixture();
  tooWide.dialog.marginInputs.marginLeft.value = '230';
  assert.equal(tooWide.dialog.onConfirm(), false);
  assert.match(tooWide.dialog.marginError.textContent, /용지 폭/);

  for (const f of [empty, negative, tooWide]) assert.deepEqual(f.saved, []);

  const failing = fixture(true);
  failing.dialog.marginInputs.marginTop.value = '20.1';
  assert.equal(failing.dialog.onConfirm(), false);
  assert.equal(failing.dialog.applyError.hidden, false);
  assert.deepEqual(failing.events, []);
});
