// Runs the real FormulaDialog handler with a small bridge model, not WASM/browser integration.
// Node >= 22.13; no dependency installation required.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import { runInNewContext } from 'node:vm';
import assert from 'node:assert/strict';
import { test } from 'node:test';
const source = process.env.FORMULA_DIALOG_SOURCE || new URL('../src/ui/formula-dialog.ts', import.meta.url);
const ts = readFileSync(source, 'utf8');
const js = stripTypeScriptTypes(ts).replace(/^import .*;$/gm, '').replace('export class FormulaDialog', 'class FormulaDialog');
const FormulaDialog = runInNewContext(js + '\nFormulaDialog;', { ModalDialog: class {}, makeOption() {}, setTimeout });

function fixture({ value = 3, index = 0, comma = true, merged = false, invalid = false, format = 'default', failWrite = false } = {}) {
  const cells = merged
    ? [{row:0,col:0,text:'11',extra:'keep'}, {row:1,col:0,text:'21',extra:'keep'}, {row:1,col:1,text:'22',extra:'keep'}]
    : [{row:0,col:0,text:'old😀',extra:'keep'}, {row:0,col:1,text:'12',extra:'keep'}, {row:1,col:0,text:'21',extra:'keep'}, {row:1,col:1,text:'22',extra:'keep'}];
  const calls = [], events = [];
  const bridge = {
    getTableProperties() { return { borderFillId: 0 }; },
    getTableDimensions() { return { rowCount: 2, colCount: 2, cellCount: cells.length }; },
    getCellInfo(_s,_p,_c,i) { return invalid ? {row:0,col:2} : cells[i]; },
    evaluateTableFormula(_s,_p,_c,row,col,formula,write) {
      calls.push(['evaluate', row, col, write]);
      // Candidate native target-grid contract; this bridge remains synthetic.
      const target = cells.find(c => c.row === row && c.col === col);
      if (!target) throw new Error('invalid target');
      if (write) target.text = String(value);
      return JSON.stringify({ok:true,result:value,formula});
    },
    insertTextInCell(_s,_p,_c,index,_para,_offset,text) { cells[index].text = text + cells[index].text; },
    writeFormattedTableFormula(_s,_p,_c,row,col,formula,decimals,comma) {
      calls.push(['write', row, col, decimals, comma]);
      if (failWrite) throw new Error('formula failed');
      const number = decimals === undefined ? String(value) : value.toFixed(decimals);
      const [whole, fraction] = number.split('.');
      const display = (comma ? whole.replace(/\B(?=(\d{3})+(?!\d))/g, ',') : whole) + (fraction === undefined ? '' : '.' + fraction);
      cells.find(c => c.row === row && c.col === col).text = display;
      return JSON.stringify({ok:true,result:value,formula});
    },
  };
  const dialog = new FormulaDialog(bridge, {emit: event => events.push(event)}, {sec:0,ppi:0,ci:0,cellIndex:index});
  dialog.formulaInput = {value:'=1+2',classList:{add(){},remove(){}},focus(){}};
  dialog.formatSelect = {value:format}; dialog.commaCheck = {checked:comma}; dialog.errorMsg = {style:{},textContent:''};
  return {dialog,cells,calls,events};
}
test('B1 uses actual coordinates and leaves A2 intact (commas disabled)',()=>{
  const f=fixture({index:1,value:7,comma:false}); assert.equal(f.dialog.onConfirm(),true);
  assert.equal(f.cells[1].text,'7'); assert.equal(f.cells[2].text,'21');
  assert.deepEqual(f.calls,[['write',0,1,undefined,false]]);
});
test('merged table B2 storage index is not row-major grid index',()=>{
  const f=fixture({index:2,merged:true,value:7,comma:false}); assert.equal(f.dialog.onConfirm(),true);
  assert.equal(f.cells[2].text,'7'); assert.equal(f.cells[1].text,'21');
  assert.deepEqual(f.calls,[['write',1,1,undefined,false]]);
});
test('invalid target fails before evaluation or editing',()=>{
  const f=fixture({invalid:true,comma:false}); assert.equal(f.dialog.onConfirm(),false);
  assert.equal(f.calls.length,0); assert.equal(f.cells[0].text,'old😀'); assert.equal(f.events.length,0);
});

test('default thousands formatting writes once, with no appended duplicate',()=>{
  const f=fixture({value:12345}); assert.equal(f.dialog.onConfirm(),true);
  assert.equal(f.cells[0].text,'12,345');
  assert.deepEqual(f.calls,[['write',0,0,undefined,true]]);
  assert.deepEqual(f.events,['document-changed']);
});
test('fixed decimal precision applies even without thousands grouping',()=>{
  const f=fixture({value:12345.5,format:'decimal2',comma:false});
  assert.equal(f.dialog.onConfirm(),true);
  assert.equal(f.cells[0].text,'12345.50');
});
test('write error preserves existing cell and keeps dialog open',()=>{
  const f=fixture({failWrite:true}); assert.equal(f.dialog.onConfirm(),false);
  assert.equal(f.cells[0].text,'old😀'); assert.deepEqual(f.events,[]);
});
