// v423 — 월간 「서울 아파트 실거래」 글의 원자료 모으기. 오너 PC에서 한 번 돌린다(Node 18 이상 · 설치할 것 없음).
//   사용:  node tools/monthly/collect.mjs 202610
//   결과:  seoul-202610.json (지금 폴더) — 이 파일을 다음 세션에 올리면 글을 만든다.
// 원칙
//  · 운영 사이트의 /api/apt-price 를 그대로 부른다(국토부 키는 서버에만 있음). 보내는 값은 lawd(구 코드) · ymd(연월)뿐 — 금액 · 소득 없음.
//  · 서울 25개 구 × 1개월 = 25번(실패한 구만 한 번 더 → 최대 50번). 국토부 일일 한도(개발계정 1만 건 안팎)에 비해 작다. 구 사이 1.5초 쉼.
//  · 실패는 「거래 없음」이 아니다: ok:false · 네트워크 오류는 failed 로 적고 건수를 0으로 세지 않는다.
//  · 이 함수는 1쪽(1,000건)만 받는다 → 원본 총건수(total, 해제 포함)가 1,000을 넘으면 truncated:true 로 적는다(글에서 그 구는 「일부」로 표시).
const GU = [['11110','종로구'],['11140','중구'],['11170','용산구'],['11200','성동구'],['11215','광진구'],['11230','동대문구'],['11260','중랑구'],['11290','성북구'],['11305','강북구'],['11320','도봉구'],['11350','노원구'],['11380','은평구'],['11410','서대문구'],['11440','마포구'],['11470','양천구'],['11500','강서구'],['11530','구로구'],['11545','금천구'],['11560','영등포구'],['11590','동작구'],['11620','관악구'],['11650','서초구'],['11680','강남구'],['11710','송파구'],['11740','강동구']];
const ymd = String(process.argv[2] || '').replace(/[^\d]/g, '');
if (ymd.length !== 6) { console.error('연월을 6자리로: node tools/monthly/collect.mjs 202610'); process.exit(1); }
const BASE = process.env.YK_BASE || 'https://www.myhome-price.com';
const sleep = ms => new Promise(r => setTimeout(r, ms));
async function one(lawd){
  try {
    const r = await fetch(`${BASE}/api/apt-price?lawd=${lawd}&ymd=${ymd}`, { headers: { 'accept': 'application/json' } });
    if (!r.ok) return { ok:false, reason:'http-' + r.status };
    const j = await r.json();
    if (!j || j.ok !== true || !Array.isArray(j.items)) return { ok:false, reason:(j && j.reason) || 'bad-json' };
    return { ok:true, items:j.items, total:Number.isFinite(j.total) ? j.total : null };
  } catch (e) { return { ok:false, reason:'network:' + (e && e.message || e) }; }
}
const out = { ymd, collectedAt: new Date().toISOString(), source: BASE + '/api/apt-price (국토교통부 아파트 매매 실거래가 · 해제 거래 · 토지임대부 제외)', gu: [] };
for (const [lawd, name] of GU) {
  let r = await one(lawd);
  if (!r.ok) { await sleep(3000); r = await one(lawd); }
  const row = { lawd, name, ok:r.ok };
  if (r.ok) { row.count = r.items.length; row.total = r.total; row.truncated = r.total != null && r.total > 1000; row.items = r.items; }
  else row.reason = r.reason;
  out.gu.push(row);
  console.log(`${name.padEnd(5)} ${r.ok ? `${row.count}건${row.truncated ? ' (1,000건 넘음 — 일부)' : ''}` : '실패 ' + r.reason}`);
  await sleep(1500);
}
const fs = await import('node:fs');
const file = `seoul-${ymd}.json`;
fs.writeFileSync(file, JSON.stringify(out));
const fail = out.gu.filter(g => !g.ok).map(g => g.name);
console.log(`\n저장: ${file} · 성공 ${25 - fail.length}개 구${fail.length ? ' · 실패 ' + fail.join(', ') + ' (다시 돌리면 됨)' : ''}`);
