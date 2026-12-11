import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {createRequire,stripTypeScriptTypes} from 'node:module';
const {chromium}=createRequire(process.env.BROWSER_TEST_DEPS??import.meta.url)('playwright-core');
const source=await readFile(process.argv[2]??new URL('../src/ui/find-dialog.ts',import.meta.url),'utf8');
const module='data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source));
const b=await chromium.launch({channel:'chrome',headless:true});
try{
 const results=[];
 for(const mode of ['find-composing','replace-composing','replace-commit','escape-composing','hold','normal']){
  const p=await b.newPage({viewport:{width:390,height:700}});
  await p.setContent('<p>시험 문서</p>');
  await p.evaluate(async module=>{
   const {FindDialog}=await import(module);
   window.state={search:0,replace:[]};
   const ih={getCursorPosition:()=>({sectionIndex:0,paragraphIndex:0,charOffset:0}),moveCursorTo:()=>true,cursor:{setAnchor(){},moveTo(){}}};
   new FindDialog({getInputHandler:()=>ih,eventBus:{on:()=>()=>{},emit(){}},wasm:{
    searchText(){state.search++;return {found:true,sec:0,para:1,charOffset:2,length:2};},
    replaceText(_s,_p,_o,_l,text){state.replace.push(text);return {ok:true};}
   }},'replace').show();
  },module);
  const q=p.locator('.find-dialog-input').first(),r=p.locator('.find-dialog-input').last();
  await q.fill('원본');await r.fill('바꾼 글');
  if(mode!=='find-composing') await p.getByRole('button',{name:'다음 찾기'}).click();
  const before=await p.evaluate(()=>state.search);
  if(mode==='normal')await r.press('Enter');
  else if(mode==='hold'){
    await r.focus();
    await p.keyboard.down('Enter');await p.keyboard.down('Enter');await p.keyboard.up('Enter');
  }else{
    const field=mode==='find-composing'?q:r;
    const key=mode==='escape-composing'?'Escape':'Enter';
    await field.evaluate((input,{key,compat})=>{
      const e=new KeyboardEvent('keydown',{key,bubbles:true,cancelable:true,isComposing:!compat});
      if(compat)Object.defineProperty(e,'keyCode',{value:229});
      input.dispatchEvent(e);
    },{key,compat:mode==='replace-commit'});
  }
  const after=await p.evaluate(()=>state),open=await q.isVisible();
  const ok=(mode==='normal'||mode==='hold')?after.replace.length===1:
    open&&after.replace.length===0&&after.search===before;
  results.push(ok);console.log(mode,ok,after,open);await p.close();
 }
 assert.deepEqual(results,[true,true,true,true,true,true]);
}finally{await b.close();}
