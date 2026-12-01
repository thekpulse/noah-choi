// v422 — 사례 글 계산용: 저장소의 index.html을 띄워 계산 엔진(ctx · solveMaxPrice · calcCosts · monthlyPaymentCalc)에 사례를 넣고 결과를 JSON으로 출력. 사용: node tools/v422/engine.mjs <저장소> tools/v422/cases.json
import fs from 'node:fs'; import path from 'node:path'; import {pathToFileURL} from 'node:url';
const root=process.argv[2]; const cases=JSON.parse(fs.readFileSync(process.argv[3],'utf8'));
const {chromium}=await import(pathToFileURL(process.env.YK_PLAYWRIGHT_PATH||'/opt/npm-tools/node_modules/playwright-core/index.mjs'));
const b=await chromium.launch({executablePath:process.env.YK_CHROMIUM_PATH||'/usr/bin/google-chrome',args:['--no-sandbox']}); const q=await b.newPage();
await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});const f=path.resolve(root,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!fs.existsSync(f))return route.fulfill({status:404,body:''});return route.fulfill({path:f});});
await q.goto('http://yeongkkeul.test/');
const out=await q.evaluate(cases=>cases.map(cs=>{const base={cash:null,income:null,noLoan:false,mciCovered:false,loanCap:null,houseStatus:'none',ownCount:1,disposePlan:false,debtMonthly:0,lockedPrice:null,interior:0};
  Object.assign(S,base,cs.S); if(cs.D) Object.assign(D,cs.D); else Object.assign(D,{rate:RATE_DEFAULT,years:30,rateType:'variable',fixedYears:0}); SIM_RATE=null;
  const c=ctx(); const price=solveMaxPrice(man(S.cash),c); const r=calcCosts({...c,price}); const L=computeLoan({...c,price});
  const plain=o=>{const x={};for(const k in o){const v=o[k];if(typeof v==='number'||typeof v==='string'||typeof v==='boolean')x[k]=v;else if(v&&typeof v==='object'&&!Array.isArray(v)){for(const k2 in v){const v2=v[k2];if(typeof v2==='number'||typeof v2==='string'||typeof v2==='boolean')x[k+'.'+k2]=v2;}}}return x;};
  return {name:cs.name,ctx:plain(c),price,costs:plain(r),asof:POLICY_ASOF,rate:simRate(),years:D.years,monthly:monthlyPaymentCalc(r.mortgageLoan,simRate(),D.years)};}),cases);
console.log(JSON.stringify(out,null,1)); await b.close();
