import assert from 'node:assert/strict';
import {createRequire,stripTypeScriptTypes} from 'node:module';
import {readFile} from 'node:fs/promises';
const {chromium}=createRequire(process.env.BROWSER_TEST_DEPS??import.meta.url)('playwright-core');
const s=await readFile(process.argv[2]??new URL('../src/command/commands/file.ts',import.meta.url),'utf8');
const a=s.indexOf('interface PrintPage'),z=s.indexOf('export const fileCommands',a);
assert.ok(a>=0&&z>a);
const render=stripTypeScriptTypes(s.slice(a,z))+'\nwindow.preview = setupPrintDocument;';
const browser=await chromium.launch({channel:'chrome',headless:true});
try{
 const checks=[];
 for(const [width,name] of [
  [320,'광역 재정사업별 설명 자료 '.repeat(18)+'.hwp'],
  [360,'국가재정사업별세부사업계획'.repeat(24)+'.hwp'],
  [800,'보고서.hwp'],
 ]){
  const p=await browser.newPage({viewport:{width,height:520}});
  await p.setContent('<!doctype html><meta charset="utf-8">');
  await p.addScriptTag({content:render});
  const data=await p.evaluate(name=>{
    const sheet=(w,h)=>({width:w,height:h,svg:'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 '+w+' '+h+'"><rect width="10" height="10"/></svg>'});
    preview(window,name,2,[sheet(794,1123),sheet(1123,794)]);
    const bar=document.querySelector('.print-bar'),title=bar.querySelector('span'),first=document.querySelector('.page');
    const r=bar.getBoundingClientRect(),page=first.getBoundingClientRect();
    const bounds=[...bar.querySelectorAll('button')].map(n=>n.getBoundingClientRect());
    return {below:page.top>=r.bottom,button:bounds.every(b=>b.left>=0&&b.right<=innerWidth&&b.height>=20),
      width:document.documentElement.scrollWidth,titleWidth:title.clientWidth,captionWidth:title.scrollWidth};
  },name);
  await p.evaluate(()=>scrollTo(0,200));
  const pinned=await p.locator('.print-bar').evaluate(n=>n.getBoundingClientRect().top===0);
  await p.emulateMedia({media:'print'});
  const print=await p.evaluate(()=>({hidden:getComputedStyle(document.querySelector(".print-bar")).display==="none",sizes:[...document.querySelectorAll(".page")].map(n=>[getComputedStyle(n).width,getComputedStyle(n).height])}));
  const ok=data.below&&data.button&&data.width===width&&pinned&&print.hidden&&JSON.stringify(print.sizes)==='[["794px","1123px"],["1123px","794px"]]';
  console.log(width,ok,JSON.stringify({data,pinned,print}));checks.push(ok);
  await p.close();
 }
 assert.deepEqual(checks,[true,true,true]);
}finally{await browser.close();}
