import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes,createRequire} from 'node:module';
import assert from 'node:assert/strict';

const {chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM ?? import.meta.url)('playwright-core');
const src=(name)=>readFileSync(new URL('../src/ui/'+name,import.meta.url),'utf8');
const data=source=>'data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source));
const modal=data(process.argv[2]?readFileSync(process.argv[2],'utf8'):src('dialog.ts'));
const goto=data(src('goto-dialog.ts').replace("'./dialog'",JSON.stringify(modal)));
const browser=await chromium.launch({channel:'chrome'});
const outcomes=[];
try {
 for(const scenario of ['cancel','escape','close button','confirm focuses editor','reopen']){
  const p=await browser.newPage({viewport:{width:390,height:800}});
  await p.setContent('<button id="opener">열기</button><button id="editor">편집</button>');
  await p.evaluate(async module=>{
   const {GotoDialog}=await import(module);
   const model={pageCount:9,getPositionOfPage:()=>({ok:true,sec:0,para:1,charOffset:0})};
   const input={moveCursorTo(){document.querySelector('#editor').focus();return true;}};
   const dlg=new GotoDialog({wasm:model,getInputHandler:()=>input});
   document.querySelector('#opener').onclick=()=>dlg.show();
  },goto);
  await p.locator('#opener').click();
  if(scenario==='escape')await p.keyboard.press('Escape');
  else if(scenario==='close button')await p.locator('.dialog-close').click();
  else if(scenario==='confirm focuses editor')await p.locator('.dialog-btn-primary').click();
  else await p.getByRole('button',{name:'취소'}).click();
  const first=await p.evaluate(()=>document.activeElement.id);
  let reopened=true;
  if(scenario==='reopen'){
   await p.locator('#opener').click();
   await p.keyboard.press('Escape');
   reopened=await p.evaluate(()=>document.activeElement.id==='opener');
  }
  outcomes.push([scenario,first,reopened]);
  assert.equal(await p.locator('.modal-overlay').count(),0);
  await p.close();
 }
}finally{await browser.close();}
console.log(JSON.stringify(outcomes));
for(const [scenario,focus,reopened] of outcomes){
 assert.equal(focus,scenario==='confirm focuses editor'?'editor':'opener');
 assert.equal(reopened,true);
}
