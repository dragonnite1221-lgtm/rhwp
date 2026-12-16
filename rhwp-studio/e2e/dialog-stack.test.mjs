import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';

// 최소한의 DOM 대역: ModalDialog.show()/hide()와 키 캡처가 쓰는 부분만 구현한다.
class FakeElement {
  constructor(tag) {
    this.tagName = tag.toUpperCase();
    this.className = '';
    this.textContent = '';
    this.style = {};
    this.children = [];
    this.parent = null;
    this.dataset = {};
    this.handlers = {};
    this.tabIndex = ['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA'].includes(this.tagName) ? 0 : -1;
    this.classList = { add: (name) => { this.className = `${this.className} ${name}`.trim(); } };
  }
  setAttribute() {}
  addEventListener(type, fn) { (this.handlers[type] ??= []).push(fn); }
  click() { for (const fn of this.handlers.click ?? []) fn({ target: this }); }
  appendChild(child) { child.parent = this; this.children.push(child); return child; }
  remove() {
    if (!this.parent) return;
    this.parent.children = this.parent.children.filter(child => child !== this);
    this.parent = null;
  }
  get isConnected() { let node = this; while (node.parent) node = node.parent; return node === document.body; }
  contains(node) { for (let n = node; n; n = n.parent) if (n === this) return true; return false; }
  descendants() { return this.children.flatMap(child => [child, ...child.descendants()]); }
  querySelector(selector) {
    const name = selector.replace(/^\./, '');
    return this.descendants().find(node => node.className.split(' ').includes(name)) ?? null;
  }
  querySelectorAll() { return this.descendants().filter(node => node.tabIndex >= 0); }
  matches() { return false; }
  getClientRects() { return [{}]; }
  focus() { document.activeElement = this; }
}
class HTMLElement extends FakeElement {}
class HTMLButtonElement extends HTMLElement {}
class HTMLInputElement extends HTMLElement {}
class HTMLTextAreaElement extends HTMLElement {}
class HTMLSelectElement extends HTMLElement {}
const constructors = { button: HTMLButtonElement, input: HTMLInputElement };

const listeners = [];
const document = {
  body: new HTMLElement('body'),
  activeElement: null,
  createElement: (tag) => new (constructors[tag] ?? HTMLElement)(tag),
  addEventListener: (type, fn) => listeners.push(fn),
  removeEventListener: (type, fn) => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1); },
};
Object.assign(globalThis, { document, HTMLElement, HTMLButtonElement, HTMLInputElement, HTMLTextAreaElement, HTMLSelectElement });

function press(key, shiftKey = false, repeat = false) {
  const event = {
    key, shiftKey, repeat, target: document.activeElement, isComposing: false, keyCode: 0,
    stopPropagation() {}, preventDefault() {},
  };
  for (const fn of [...listeners]) fn(event);
}

const source = readFileSync(new URL('../src/ui/dialog.ts', import.meta.url), 'utf8');
const { ModalDialog } = await import('data:text/javascript,' + encodeURIComponent(stripTypeScriptTypes(source)));

class FieldDialog extends ModalDialog {
  createBody() {
    const body = document.createElement('div');
    this.field = body.appendChild(document.createElement('input'));
    return body;
  }
  onConfirm() { this.confirmed = (this.confirmed ?? 0) + 1; return false; }
}

test('only the topmost stacked dialog moves Tab focus', () => {
  const parent = new FieldDialog('options', 300);
  const child = new FieldDialog('font set', 300);
  parent.show();
  child.show();
  child.field.focus();

  press('Tab');
  const cancel = child.dialog.querySelectorAll().at(-1);
  assert.equal(document.activeElement, child.dialog.querySelectorAll()[2], 'Tab moves to the next child control');
  press('Tab', true);
  assert.equal(document.activeElement, child.field, 'Shift+Tab returns within the child');
  child.dialog.querySelectorAll()[2].focus();
  press('Tab');
  assert.equal(document.activeElement, cancel);

  press('Escape');
  assert.equal(child.overlay.isConnected, false, 'Escape closes the child');
  assert.equal(parent.overlay.isConnected, true, 'Escape leaves the parent open');

  // 자식이 닫히면 부모가 다시 키보드를 맡는다.
  parent.field.focus();
  press('Tab');
  assert.equal(document.activeElement, parent.dialog.querySelectorAll()[2]);
  press('Escape');
  assert.equal(parent.overlay.isConnected, false);
  assert.equal(listeners.length, 0);
});

test('Enter confirms only from an input that opts in, and not on key repeat', () => {
  const dialog = new FieldDialog('go to', 300);
  dialog.show();
  dialog.field.focus();
  press('Enter');
  assert.equal(dialog.confirmed, undefined, 'a plain input keeps Enter');

  dialog.field.dataset.modalEnterConfirm = 'true';
  press('Enter', false, true);
  assert.equal(dialog.confirmed, undefined, 'a held Enter does not repeat the command');
  press('Enter');
  assert.equal(dialog.confirmed, 1);
  dialog.hide();
  assert.equal(listeners.length, 0);
});
