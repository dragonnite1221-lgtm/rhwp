
import assert from 'node:assert/strict';
import test from 'node:test';
import {EventBus} from '../src/core/event-bus.ts';
import {FindDialog} from '../src/ui/find-dialog.ts';
import type {CommandServices} from '../src/command/types.ts';

class Element {
  className = '';
  textContent = '';
  value = '';
  checked = false;
  style = {};
  children: Element[] = [];
  handlers = new Map<string, () => void>();
  addEventListener(key: string, fn: () => void) { this.handlers.set(key, fn); }
  appendChild(value: Element) { this.children.push(value); }
  remove() {}
  focus() {}
  select() {}
  fire(key: string) { this.handlers.get(key)?.(); }
  find(check: (value: Element) => boolean): Element | undefined {
    return check(this) ? this : this.children.map(child => child.find(check)).find(Boolean);
  }
}

for (const change of ['query', 'case', 'edit', 'reopen', 'replace-document', 'none']) {
  test(`replace only applies to a current search result: ${change}`, () => {
    const old = globalThis.document;
    const body = new Element();
    Object.defineProperty(globalThis, 'document', {configurable: true, writable:true, value:{createElement: () => new Element(), body}});
    FindDialog.lastQuery = '';
    FindDialog.lastCaseSensitive = false;
    const eventBus = new EventBus();
    const input = {getCursorPosition: () => ({sectionIndex:0,paragraphIndex:0,charOffset:0}), moveCursorTo() { return true; }};
    const replaced: number[] = [], queries: string[] = [];
    const dialog = new FindDialog({eventBus, getInputHandler: () => input, wasm: {
      searchText(query: string) { queries.push(query); return {found:true,sec:0,para:0,charOffset:query === 'beta' ? 6 : 0,length:query.length}; },
      replaceText(_s: number, _p: number, offset: number) { replaced.push(offset);return {ok: true}; },
    }} as unknown as CommandServices, 'replace');
    try {
      dialog.show();
      const first = () => body.children.at(-1)!.find(n => n.className === 'find-dialog-input')!;
      first().value='alpha'; first().fire('input'); dialog.findNext();
      if (change === 'query') { first().value='beta'; first().fire('input'); }
      if (change === 'case') body.children.at(-1)!.find(n => Object.hasOwn(n,'id'))!.fire('change');
      if (change === 'edit') eventBus.emit('document-changed');
      if (change === 'reopen') { dialog.hide(); dialog.show(); }
      if (change === 'replace-document') eventBus.emit('document-replaced');
      const replace = () => body.children.at(-1)!.find(n => n.textContent === '바꾸기')!.fire('click');
      replace();
      if (change === 'none') assert.deepEqual(replaced,[0]);
      else {
        assert.deepEqual(replaced, []);
        assert.equal(queries.at(-1), change === 'query' ? 'beta' : 'alpha');
        replace();
        assert.deepEqual(replaced,[change === 'query' ? 6 : 0]);
      }
    } finally { dialog.hide(); Object.defineProperty(globalThis,'document',{configurable:true,writable:true,value:old}); }
  });
}
