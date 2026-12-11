import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes,createRequire} from 'node:module';
import assert from 'node:assert/strict';

const {chromium}=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM ?? import.meta.url)('playwright-core');
const data=source=>'data:text/javascript,'+encodeURIComponent(stripTypeScriptTypes(source));
const src=file=>readFileSync(new URL('../src/ui/'+file,import.meta.url),'utf8');
const baseline=process.argv.includes('--baseline');
const dialog=data(src(baseline?'dialog-before.ts':'dialog.ts'));
const module=data(src(baseline?'goto-before.ts':'goto-dialog.ts').replace("'./dialog'",JSON.stringify(dialog)));
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 for(const mode of ['tab','enter','space','pointer','escape','tab-key']){
  const page=await browser.newPage({viewport:{width:390,height:844}});
  await page.route('**/*',r=>r.abort());
  await page.setContent('<button id="other">Behind modal</button>');
  await page.addStyleTag({content:readFileSync(new URL('../src/styles/dialogs.css',import.meta.url),'utf8')});
  await page.evaluate(async({module,mode})=>{
    const {GotoDialog}=await import(module);
    window.moved=[];
    const bookmarks=[{name:'Alpha',sec:0,para:6,charPos:3},{name:'Beta',sec:0,para:8,charPos:4}];
    const cursor={moveCursorTo(pos){window.moved.push(pos.paragraphIndex);return true;}};
    new GotoDialog({wasm:{pageCount:9,getBookmarks:()=>bookmarks},getInputHandler:()=>cursor},'bookmark').show();
  },{module,mode});
  const item=page.locator('.goto-bookmark-item').first(),modal=page.locator('.modal-overlay');
  const focused=()=>page.evaluate(()=>document.activeElement.textContent);
  let correct=false;
  if(mode==='tab'){
    await page.keyboard.press('Tab');
    const cancel=(await focused())==='취소';
    await page.keyboard.press('Tab');
    const first=await page.locator('.dialog-close').evaluate(el=>el===document.activeElement);
    await page.keyboard.press('Shift+Tab');
    const back=(await focused())==='취소';
    correct=cancel&&first&&back;
  }else if(mode==='tab-key'){
    await page.locator('.goto-tab-btn').first().focus();
    await page.keyboard.press('Enter');
    correct=await page.locator('.goto-panel input').isVisible();
  }else if(mode==='escape'){
    await page.keyboard.press('Escape');correct=await modal.isHidden();
  }else if(mode==='pointer'){
    await item.click();
    assert.equal(await modal.isVisible(),true);
    assert.deepEqual(await page.evaluate(()=>window.moved),[]);
    await page.locator('.dialog-btn-primary').click();
    correct=await modal.isHidden()&&(await page.evaluate(()=>window.moved)).join(',')==='6';
  }else{
    await item.focus();
    await page.keyboard.press(mode==='space'?'Space':'Enter');
    correct=await modal.isHidden()&&(await page.evaluate(()=>window.moved)).join(',')==='6';
  }
  assert.equal(correct,!baseline||mode==='pointer'||mode==='escape',mode);
  console.log(mode,correct);
  await page.close();
 }
}finally{await browser.close();}
