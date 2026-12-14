import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import path from 'node:path';
const require=createRequire(process.env.BROWSER_TEST_DEPS ?? path.join(process.cwd(),'package.json'));
const {chromium}=require('playwright-core');
const source=await readFile(process.argv[2] ?? 'src/ui/find-dialog.ts','utf8');
const module='data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source));
const browser=await chromium.launch({channel:'chrome'});
const results=[];
try{
 for(const mode of ['unreachable','recovered','normal']){
  const p=await browser.newPage({viewport:{width:390,height:700}});
  await p.setContent('<p>시험 문서</p>');
  await p.evaluate(async ({module,mode})=>{
   const {FindDialog}=await import(module);
   const state={allowed:mode==='normal',replaced:[],anchors:0};
   const input={getCursorPosition:()=>({sectionIndex:0,paragraphIndex:0,charOffset:0}),
    moveCursorTo(){return state.allowed;},cursor:{setAnchor(){state.anchors++;},moveTo(){}}};
   const bus={on(){return ()=>{};},emit(){}};
   new FindDialog({getInputHandler:()=>input,eventBus:bus,wasm:{
    searchText(){return {found:true,sec:0,para:55,charOffset:9,length:2};},
    replaceText(_s,para,_off,_length,text){state.replaced.push([para,text]);return {ok:true};},
   }},'replace').show();
   window.state=state;
  },{module,mode});
  const fields=p.locator('.find-dialog-input');
  await fields.first().fill('원본');
  await fields.last().fill('대체');
  await p.getByRole('button',{name:'다음 찾기'}).click();
  const note=await p.locator('.find-dialog-status').textContent();
  const button=p.getByRole('button',{name:'바꾸기',exact:true});
  await button.click();
  const first=await p.evaluate(()=>({replaced:state.replaced.slice(),anchors:state.anchors}));
  if(mode==='recovered'){
   await p.evaluate(()=>{state.allowed=true;});
   await p.getByRole('button',{name:'다음 찾기'}).click();
   await button.click();
  }
  results.push({mode,note,first,final:await p.evaluate(()=>state.replaced.slice())});
  await p.close();
 }
}finally{await browser.close();}
console.log(JSON.stringify(results));
for(const row of results){
 if(row.mode==='normal'){assert.deepEqual(row.first.replaced,[[55,'대체']]);continue;}
 assert.match(row.note,/이동할 수 없어/);
 assert.deepEqual(row.first,{replaced:[],anchors:0});
 assert.deepEqual(row.final,row.mode==='recovered'?[[55,'대체']]:[]);
}
