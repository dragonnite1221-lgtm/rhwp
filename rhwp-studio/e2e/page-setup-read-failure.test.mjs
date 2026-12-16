import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
const source=readFileSync(process.argv[2]||new URL("../src/ui/page-setup-dialog.ts",import.meta.url),"utf8");

function run(source, outcomes) {
  const start=source.indexOf("  show(): void {"), stop=source.indexOf("\n  protected createBody",start);
  const hints=[], history=[];
  const field=new Function("alert","superShow",source.slice(start,stop).replace("  show(): void {","function show() {").replace("super.show()","superShow()")+"\nreturn show;")(
    message=>hints.push(message),()=>history.push("open")
  );
  const changes=[];
  const context={sectionIdx:2,wasm:{getPageDef(index){changes.push(index);const next=outcomes.shift();if(next===null)throw Error("section gone");return next;}},populateFields(){history.push(this.pageDef.width);}};
  let escaped=0;
  const times=outcomes.length;
  for(let i=0;i<times;i++)try{field.call(context)}catch{escaped++;}
  return [changes,history,escaped,hints.length];
}
const wanted=[
 [[{width:62000}],[[2],["open",62000],0,0]],
 [[null],[[2],[],0,1]],
 [[null,{width:59528}],[[2,2],["open",59528],0,1]]
];
for(const [values,expected] of wanted) assert.deepEqual(run(source,values),expected);
console.log(wanted.length+" page setup load checks passed");
