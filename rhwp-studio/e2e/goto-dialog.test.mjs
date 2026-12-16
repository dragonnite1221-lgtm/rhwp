import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

const dataModule = (source) => 'data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source));
const read = (name) => readFileSync(new URL('../src/ui/' + name, import.meta.url), 'utf8');
const moduleText = read('goto-dialog.ts').replace("'./dialog'", JSON.stringify(dataModule(read('dialog.ts'))));
const { GotoDialog } = await import(dataModule(moduleText));

function fixture(position = { ok: true, sec: 0, para: 3, charOffset: 8 }, accepted = true) {
  const lookedUp = [], moved = [];
  const dialog = new GotoDialog({
    wasm: { pageCount: 9, getPositionOfPage(page) { lookedUp.push(page); return position; } },
    getInputHandler: () => ({ moveCursorTo(p) { moved.push(p); return accepted; } }),
  });
  dialog.statusLabel = { textContent: '' };
  dialog.pageInput = { value: '', valueAsNumber: NaN, focus() {} };
  const confirm = (value) => {
    dialog.pageInput.value = value;
    dialog.pageInput.valueAsNumber = value === '' ? NaN : Number(value);
    return dialog.onConfirm();
  };
  return { dialog, confirm, lookedUp, moved };
}

test('a fractional page never moves to a different whole-number page', () => {
  const f = fixture();
  assert.equal(f.confirm('3.5'), false);
  assert.match(f.dialog.statusLabel.textContent, /정수/);
  assert.deepEqual(f.lookedUp, []);
  assert.deepEqual(f.moved, []);
});

test('an empty or out-of-bounds page stays open', () => {
  for (const value of ['', '0', '10']) {
    const f = fixture();
    assert.equal(f.confirm(value), false);
    assert.match(f.dialog.statusLabel.textContent, /1~9/);
    assert.deepEqual(f.lookedUp, []);
  }
});

test('a failed document lookup or cursor move stays open', () => {
  for (const f of [fixture({ ok: false }), fixture({ ok: true }), fixture(undefined, false)]) {
    assert.equal(f.confirm('3'), false);
    assert.match(f.dialog.statusLabel.textContent, /없습니다/);
  }
});

test('a valid page uses the actual first offset and closes normally', () => {
  const f = fixture();
  assert.notEqual(f.confirm('3'), false);
  assert.deepEqual(f.lookedUp, [2]);
  assert.deepEqual(f.moved, [{ sectionIndex: 0, paragraphIndex: 3, charOffset: 8 }]);
});

function bookmarkFixture(move, selected = true) {
  const dialog = new GotoDialog({
    getInputHandler: () => move && ({ moveCursorTo: move }),
  }, 'bookmark');
  dialog.bookmarkStatus = { textContent: '' };
  if (selected) dialog.selectedBookmark = { name: 'section', sec: 0, para: 6, charPos: 3 };
  return dialog;
}

test('confirming without choosing a bookmark keeps its instruction visible', () => {
  const dialog = bookmarkFixture(() => { assert.fail('must not move'); }, false);
  assert.equal(dialog.onConfirm(), false);
  assert.match(dialog.bookmarkStatus.textContent, /선택/);
});

test('a missing editor or failed bookmark and neighbors leave the modal open', () => {
  for (const move of [null, () => false]) {
    const dialog = bookmarkFixture(move);
    assert.equal(dialog.onConfirm(), false);
    assert.match(dialog.bookmarkStatus.textContent, /이동할 수 없습니다/);
  }
});

test('a nearby editable paragraph still counts as a successful bookmark move', () => {
  const moved = [];
  const dialog = bookmarkFixture(pos => { moved.push(pos); return pos.paragraphIndex === 5; });
  assert.equal(dialog.onConfirm(), true);
  assert.deepEqual(moved.map(pos => pos.paragraphIndex), [6, 7, 5]);
  assert.equal(dialog.bookmarkStatus.textContent, '');
});
