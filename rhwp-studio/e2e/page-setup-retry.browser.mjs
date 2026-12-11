// Test the actual Page Setup dialog in Chrome with controlled editor responses.
import assert from "node:assert/strict";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";
const req=createRequire(process.env.PLAYWRIGHT_REQUIRE_FROM??import.meta.url);
const {chromium}=req("playwright-core"),{build}=req("esbuild");
const variant=process.argv.includes("--previous")?"previous":"page-setup-dialog";
const dir=fileURLToPath(new URL("../src/ui/",import.meta.url));
const built=await build({stdin:{resolveDir:dir,loader:"ts",contents:`
import {PageSetupDialog} from "./`+variant+`";
window.openFixture=(outcomes)=>{
  const box={width:59528,height:84188,landscape:false,binding:0,marginLeft:3000,marginRight:3000,marginTop:3000,marginBottom:3000,marginHeader:500,marginFooter:500,marginGutter:0};
  let current={...box};const events=[],attempts=[];
  const wasm={getPageDef:()=>({...current}),setPageDef(_index,next){
    attempts.push({...next});const kind=outcomes.shift();
    if(kind==="throw")throw Error("Engine rejected change");
    if(kind==="fail")return {ok:false,pageCount:1};
    current={...next};return {ok:true,pageCount:1};
  }};
  const dialog=new PageSetupDialog(wasm,{emit:name=>events.push(name)},0);
  dialog.show();
  window.snapshot=()=>({events,attempts,current,focus:document.activeElement?.getAttribute("role")});
};
`},bundle:true,write:false});
const b=await chromium.launch({channel:"chrome",headless:true});
const checks={};
try {
  for(const [name,outcomes,goAgain] of [["success",["ok"],false],["reject and retry",["fail","ok"],true],["exception and retry",["throw","ok"],true],["reject and cancel",["fail"],false]]){
    const p=await b.newPage({viewport:{width:620,height:740}});
    await p.setContent("<main></main>");const errors=[];
    p.on("pageerror",e=>errors.push(e.message));
    await p.addScriptTag({content:built.outputFiles[0].text});
    await p.evaluate(outcomes=>window.openFixture(outcomes),outcomes);
    const field=p.locator(".margin-grid input").first(),confirm=p.getByRole("button",{name:"확인",exact:true});
    await field.fill("20.1");await confirm.click();
    const first=await p.evaluate(()=>window.snapshot());
    const panel=p.locator(".modal-overlay"),alert=panel.locator('[role="alert"]:visible');
    if(name==="success"){
      checks[name]=!await panel.count() && first.events.join()==="document-changed" && first.current.marginTop===5698;
    }else{
      const stayed=await panel.count()===1;
      let recovery=false;
      if(stayed){
        const notice=await alert.count()===1 && /적용하지 못했어요/.test(await alert.innerText()) && first.focus==="alert";
        const retained=await field.inputValue()==="20.1" && first.events.length===0 && first.current.marginTop===3000;
        if(goAgain)await confirm.click();else await p.getByRole("button",{name:"취소",exact:true}).click();
        const done=await p.evaluate(()=>window.snapshot());
        recovery=notice && retained && !await panel.count() &&
          done.current.marginTop===(goAgain?5698:3000) && done.attempts.length===(goAgain?2:1) &&
          done.events.join()===(goAgain?"document-changed":"");
      }
      checks[name]=recovery && errors.length===0;
    }
    await p.close();
  }
  console.log(JSON.stringify(checks));
  assert.deepEqual(Object.values(checks),[true,true,true,true]);
}finally{await b.close();}
