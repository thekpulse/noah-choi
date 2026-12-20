// 영끌계산기 배포물 점검 — `npm test` 또는 `node tests/check.mjs` (Windows·macOS 공통, 의존성 없음)
// v287 — source/ 빌드 구조가 배포물에 없어(v253 무렵부터 index.html 직접 수정) 회귀 검사가 돌지 않던 것을
//        최소한의 잠금으로 대신함. 하나라도 실패하면 종료 코드 1.
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const read = f => fs.readFileSync(path.join(ROOT, f), 'utf8');
const exists = f => fs.existsSync(path.join(ROOT, f));
let fail = 0, pass = 0;
const ok = (cond, name, detail = '') => {
  if (cond) { pass++; console.log('  ✓ ' + name); }
  else { fail++; console.log('  ✗ ' + name + (detail ? '\n      ' + detail : '')); }
};

const html = read('index.html');

// 1) 계산 엔진 잠금 — POLICY가 든 <script> 시작부터 「ENGINE END」 표식까지 SHA-256.
//    엔진을 일부러 열었다면 아래 값을 새로 계산해 바꾸고, 왜 열었는지 README에 적는다.
const ENGINE_SHA256 = 'b1edda382d781834529590cec87f4726a67b601d0f572bae2644024e36987302'; // v442 — POLICY 점검: dispose에 yearsBothReg 2(시행령 제28조의5 · 2026.10.1) · seomin.priceCap 8억 · 주석(85㎡ 출처 · 보금자리 생애최초). 계산 함수 그대로(v426 2298b306…)
{
  const p = html.indexOf('const POLICY');
  const st = html.lastIndexOf('<script', p), en = html.indexOf('ENGINE END');
  const ok1 = p > 0 && st >= 0 && en > st && html.indexOf('ENGINE END', en + 1) < 0;
  ok(ok1, '엔진 구간 표식(POLICY · ENGINE END 한 번)');
  if (ok1) {
    const h = crypto.createHash('sha256').update(html.slice(st, en), 'utf8').digest('hex');
    ok(h === ENGINE_SHA256, '계산 엔진 바이트 동일', '지금 ' + h);
  }
}

// 2) 0.5px 단위 글자 금지(규칙)
{
  const bad = [...html.matchAll(/font-size:\s*(\d+\.\d+)px/g)].map(m => m[1]);
  ok(bad.length === 0, '글자 크기에 소수 px 없음', bad.slice(0, 8).join(', '));
}

// 3) 글꼴 파일 — index.html이 부르는 fonts/ 파일이 모두 있음
{
  const urls = [...new Set([...html.matchAll(/url\((fonts\/[^)'"]+)\)/g)].map(m => m[1]))];
  const miss = urls.filter(u => !exists(u));
  ok(urls.length > 0 && miss.length === 0, `글꼴 파일 ${urls.length}개 모두 있음`, miss.slice(0, 5).join(', '));
}

// 3b) 아이콘 파일(v297) — 검색 결과 · 홈 화면 추가용은 data: 주소를 못 씀
ok(['favicon.ico','apple-touch-icon.png'].every(exists), 'favicon.ico · apple-touch-icon.png 있음');

// 4) 이미지 저장 대체 경로 파일
ok(/\/vendor\/html2canvas\.min\.js/.test(html) && exists('vendor/html2canvas.min.js'), 'vendor/html2canvas.min.js 있음');

// 5) 안내 페이지 — 내부 링크 · 파비콘 · sitemap
{
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !/^google[0-9a-f]+\.html$/.test(f) /* v328 — 구글 소유확인 파일은 페이지가 아님 */).sort();
  const sitemap = read('sitemap.xml');
  for (const p of pages) {
    const s = read(p);
    const hrefs = [...s.matchAll(/href="([^"#?]+)"/g)].map(m => m[1])
      .filter(h => !/^(https?:|mailto:|tel:|data:)/.test(h) && !h.includes('${') && !h.includes("'+"));
    // v323 — 내부 링크도 최종 주소(/guide)로 건다. 운영 서버가 /x.html을 /x로 넘기므로 .html 링크는 한 번 넘어가는 주소가 되고,
    // 서치콘솔이 「참조 페이지: 감지된 페이지 없음」으로 본다(2026-11-09 dsr-income-table URL 검사). 확장자 없는 링크는 x.html 파일로 확인.
    const broken = hrefs.filter(h => { const f = h.replace(/^\//, '') || 'index.html'; return !exists(f) && !exists(f + '.html'); });
    ok(broken.length === 0, p + ' 내부 링크', broken.join(', '));
    const viaRedirect = hrefs.filter(h => /\.html$/.test(h));
    ok(viaRedirect.length === 0, p + ' 내부 링크에 .html 없음(넘어가는 주소 금지)', viaRedirect.join(', '));
    ok(/rel="icon"/.test(s) && /href="\/favicon\.ico"/.test(s) && /rel="apple-touch-icon"/.test(s), p + ' 파비콘(svg · ico · 홈 화면 아이콘)');
    // v322 — 운영 서버(Vercel)가 /x.html을 /x로 넘긴다(2026-11-09 브라우저 확인). 서치콘솔 「리디렉션 오류」 4건(guide·budget-examples·
    // dsr-income-table·price-band-cap)의 원인이 canonical·sitemap이 넘어가는 주소(.html)를 가리킨 것이라, 둘 다 최종 주소(확장자 없음)로 쓴다.
    const loc = p === 'index.html' ? 'https://www.myhome-price.com/<' : 'https://www.myhome-price.com/' + p.replace(/\.html$/, '') + '<';
    ok(sitemap.includes('<loc>' + loc.replace('<', '</loc>')), p + ' sitemap 등재(최종 주소)');
    if (p !== 'index.html') {
      const canon = (s.match(/<link rel="canonical" href="([^"]+)"/) || [])[1];
      ok(canon === loc.slice(0, -1), p + ' canonical = 최종 주소(확장자 없음)', canon);
    }
    ok(!/https:\/\/www\.myhome-price\.com\/[a-z0-9-]+\.html/.test(s), p + ' 절대 주소에 .html 없음(넘어가는 주소 금지)');
  }
}

// 6) 공유 이미지에 주택담보대출 월 상환액을 싣지 않는다(오너 결정 2026-09-21 · v152) — renderReport가 rMonthly를 숨기고 비움
{
  const i = html.indexOf('function renderReport');
  const seg = i > 0 ? html.slice(i, html.indexOf('\nfunction ', i + 10)) : '';
  ok(/monthly\.hidden\s*=\s*true/.test(seg) && /monthly\.innerHTML\s*=\s*''/.test(seg), '공유 이미지에 월 상환액 없음(renderReport)');
}

// 7) 인라인 스크립트 문법 — 하나라도 깨지면 그 블록 전체가 안 돎(v294 작업 중 실제로 한 번 깨뜨렸다가 화면 검사로 잡음)
{
  const re = /<script(?![^>]*\bsrc=)([^>]*)>([\s\S]*?)<\/script>/g; let m, n = 0; const bad = [];
  while ((m = re.exec(html))) { n++;
    if (/application\/ld\+json/.test(m[1])) { try { JSON.parse(m[2]); } catch (e) { bad.push(n + '번째(JSON-LD): ' + e.message); } continue; }   // v314 — 구조화 데이터는 JSON으로 검사
    try { new Function(m[2]); } catch (e) { bad.push(n + '번째: ' + e.message); } }
  ok(n > 0 && bad.length === 0, `인라인 스크립트 ${n}개 문법`, bad.join(' / '));
}

// 8) 접근성 구조(v298 · v299 — axe-core 점검 0건 상태를 지킴): 본문 구획 · 결과 화면 h1
ok(/id="welcome232"[^>]*role="main"/.test(html) && /id="result"[^>]*role="main"/.test(html) && /<main[^>]*id="funnel"/.test(html), '본문 구획(main) 세 화면');
ok(/id="result"[^>]*>\s*<h1 class="sr-only">/.test(html), '결과 화면 h1');

// 9) 지역 카드 그림(v300) — 카드의 data-group 값이 바뀌면 그림이 조용히 빠지므로, 세 값이 화면 틀과 그림 규칙 양쪽에 있는지 본다
{
  const groups = ['seoul', 'metro', 'other'];
  const st = (html.match(/<style id="v300-region-icons">([\s\S]*?)<\/style>/) || [])[1] || '';
  const miss = groups.filter(g => !html.includes(`class="zonecard \${S.group==='${g}'?'is-on':''}" data-group="${g}"`) || !st.includes(`[data-group="${g}"]::before{background-image:url("data:image/svg+xml,`));
  ok(st && miss.length === 0, '지역 카드 그림 3개(서울 · 경기·인천 · 그 외)', miss.join(', '));
}

// 10) 안내 페이지 도표(v301 · v302) — 다섯 페이지에 도표가 있고, 그림 부분만 낭독기에서 숨기며 설명 글(figcaption)은 읽히게 둔다
for (const [pg, need, id] of [['loan-limit.html', '약 2억 6,300만원', 'v301'], ['price-band-cap.html', '16억 3,200만원', 'v301'], ['guide.html', '4억 8,000만원', 'v301'], ['dsr-income-table.html', '1억 3,100만원', 'v302'], ['budget-examples.html', '5억 4,300만원', 'v302']]) {
  const s = read(pg); const fig = (s.match(/<figure class="yk-fig[^"]*">([\s\S]*?)<\/figure>/) || [])[1] || '';
  ok(s.includes(`id="${id}-figures"`) && /^<div aria-hidden="true">/.test(fig) && /<figcaption>[^<]+<\/figcaption>$/.test(fig) && !/<figure[^>]*aria-hidden/.test(s) && s.split(need).length > 1,
     pg + ' 도표(그림 숨김 · 설명 읽힘)');
}

// 11) 안내 페이지 글꼴(v304) — 열 페이지가 계산기와 같은 @font-face 92개를 쓰고 본문에 Pretendard를 건다
{
  const ff = (h) => [...h.matchAll(/@font-face\s*\{[^}]*\}/g)].map(m => m[0]).join('');
  const base = ff((html.match(/<style id="pretendard">([\s\S]*?)<\/style>/) || [])[1] || '');
  for (const pg of ['about.html','guide.html','loan-limit.html','buying-costs.html','existing-debt.html','privacy.html','articles.html','budget-examples.html','dsr-income-table.html','price-band-cap.html','switch-home.html','rate-type.html','regulated-area.html','couple-income.html','room-deduction.html','newlywed-first-home.html','first-job-budget.html','cash-rich-low-income.html','rate-change-budget.html','switch-home-timing.html','couple-credit-case.html','seoul-apt-deals-202610.html']) {
    const st = (read(pg).match(/<style id="v304-font">([\s\S]*?)<\/style>/) || [])[1] || '';
    ok(base.length > 0 && ff(st) === base && /html body\{font-family:'Pretendard Variable',/.test(st), pg + ' 글꼴(계산기와 같은 Pretendard)');
  }
}

// 12) 애드센스(v305) — 페이지 11개 모두 광고 코드가 있고 게시자 ID가 ads.txt와 같다 · 첫 화면에 글 7편 링크
{
  const pub = ((read('ads.txt').match(/pub-(\d+)/) || [])[1]) || '';
  const pages = fs.readdirSync(ROOT).filter(f => f.endsWith('.html') && !/^google[0-9a-f]+\.html$/.test(f) /* v328 — 구글 소유확인 파일은 페이지가 아님 */);
  const bad = pages.filter(p => !read(p).includes(`adsbygoogle.js?client=ca-pub-${pub}"`));
  ok(pub && bad.length === 0, `광고 코드 ${pages.length}개 페이지 · 게시자 ID ads.txt와 같음`, bad.join(', '));
  const nav = (html.match(/<nav class="v305-reads[^"]*"[\s\S]*?<\/nav>/) || [])[0] || '';
  ok(nav.includes('href="/articles"') && /#app:has\(#welcome232\[hidden\]\) \.guide-nav\{display:none!important\}/.test(html), '첫 화면 글 링크 한 줄(v315) · 입력 화면에서 안내 링크 줄 숨김');
}

// 13) 조건 입력 불편 줄이기(v306) — 주택 보유 빈 상태 안내 · 「기존 대출 없음」 한 번에 적용
{
  ok(html.includes("if(!S.houseStatus) return '집을 가져본 적이 없으면 생애최초, 가져본 적은 있지만 지금은 없으면 무주택이에요."), '주택 보유 시트 — 고르기 전에도 생애최초·무주택 차이 안내');
  const h = (html.match(/\$\('debtNone'\)\.onclick=\(\)=>\{[\s\S]*?\n  \};/) || [])[0] || '';
  ok(/S\.debtMonthly=0;[\s\S]*closeSheet\('q'\)/.test(h), '「기존 대출 없음」 누르면 바로 적용 · 시트 닫힘');
}

// 14) 부부 소득 합산(v307) — 합치면 배우자 대출도 넣으라는 문구가 연 소득 칸 · 기존 대출 시트에 있고, 「합산 가능」만 단독으로 남지 않는다
{
  ok(html.includes("'부부 합산 시 배우자 대출도 입력'") && html.includes('부부 소득을 합쳤다면 배우자 대출도 넣어요.') && !html.includes("'부부 소득 합산 가능'"), '부부 소득 합산 — 배우자 대출 함께 입력 안내(유리한 오차 막기)');
  // v316 — 근거를 기사에서 감독 규정 원문으로 바꿈. 출처 주석이 빠지거나 기사로 돌아가면 실패
  const c = (html.match(/\/\* v307 — 부부 소득을 합치면[\s\S]*?\*\//) || [])[0] || '';
  ok(c.includes('은행업감독업무시행세칙') && c.includes('<별표18>') && c.includes('9.(연소득의 산정) 나목') && !c.includes('금융위 원문은 못 찾음'), '부부 소득 합산 — 출처 = 은행업감독업무시행세칙 <별표18> 9.나');
}

// 15) 비교 지역 접기(v308) — 고른 비교 지역이 없으면 접힌 채 시작 · 제목이 펼침 버튼 · 접혀도 고른 지역 줄은 남김
{
  ok(/const open = CMP_OPEN \|\| DEAL\.compareCodes\.length > 0;/.test(html) && html.includes('id="cmpToggle" aria-expanded="\'+open+\'" aria-controls="inputRegionGrid"') && html.includes('id="inputRegionGrid"'), '비교 지역 — 접힌 채 시작 · 펼침 버튼');
  ok(/\.input-compare\.is-collapsed>p:not\(#inputRegionStatus\)/.test(html), '비교 지역 — 접혀도 고른 지역 줄 남김');
}

// 16) 지역 → 주택 보유 잇기(v309) — 「선택 완료」로 닫고 주택 보유가 비었으면 주택 보유 시트를 엶(✕로 닫으면 안 엶)
{
  ok(/const chain = QMODE==='region' && !S\.houseStatus;\s*closeSheet\('q'\);\s*if\(chain\)/.test(html) && html.includes(`document.querySelector('#crows [data-mode="house"]')?.click()`), '지역 선택 완료 → 주택 보유 시트 이어 열기');
}

// 17) 유주택 LTV(v310) — 기존 집을 안 파는 1주택 이상은 수도권 비규제에서도 0%(지방 비규제만 60%). 안내 페이지 표도 같은 값
{
  ok(/multi:\s*\{reg: 0, metro: 0, other: 0\.6\}/.test(html) && html.includes("return reg ? L.multi.reg : metro ? L.multi.metro : L.multi.other;"), 'LTV — 수도권 비규제 1주택(처분 안 함) 0%');
  ok(read('loan-limit.html').includes('<td class="num">수도권 0% · 지방 60%</td>'), 'loan-limit 표 — 1주택 이상 수도권 0% · 지방 60%');
}

// 18) 지방 스트레스 금리 기한(v311) — 지방 주담대 0.75%p는 금융위 행정지도로 2026.12.31까지만 유예.
//     2027.1.1부터 이 검사가 실패한다 → 금융위 발표를 다시 확인하고 STRESS.local 값 또는 이 날짜를 고칠 것.
//     (연장 없이 3단계가 되면 변동형 1.50%p — 0.75%p로 두면 지방 한도가 유리하게 나옴)
{
  const today = new Date();
  ok(today < new Date('2027-01-01T00:00:00+09:00') || !/variable: \{ capital: 3\.00, local: 0\.75 \}/.test(html),
     '지방 스트레스 금리 0.75%p 유예 기한(2026.12.31) 안', '기한 지남 — 금융위 스트레스 DSR 행정지도 연장 여부 확인 후 STRESS.local 갱신');
}

// 19) 1주택 0원 안내(v311) — 처분 안 한 1주택이 0원이면 이유와 「기존 주택 처분 예정」을 말함
{
  ok(html.includes("if(S.houseStatus==='multi' && S.ownCount===1 && !S.disposePlan)") && html.includes('6개월 안에 팔기로 하면 「기존 주택 처분 예정」으로 계산할 수 있어요.'), '1주택 0원 — 이유 · 처분 예정 안내');
}

// 20) 글 구조화 데이터(v314) — 해설 글 12편(v317 couple-income · v318 room-deduction)에 Article JSON-LD 하나씩 · JSON으로 읽힘 · headline = <h1> 글자
{
  const strip = h => h.replace(/<[^>]+>/g,'').replace(/&amp;/g,'&').trim();
  for (const pg of ['guide.html','loan-limit.html','buying-costs.html','existing-debt.html','budget-examples.html','dsr-income-table.html','price-band-cap.html','switch-home.html','rate-type.html','regulated-area.html','couple-income.html','room-deduction.html','newlywed-first-home.html','first-job-budget.html','cash-rich-low-income.html','rate-change-budget.html','switch-home-timing.html','couple-credit-case.html','seoul-apt-deals-202610.html']) {
    const s = read(pg), m = [...s.matchAll(/<script type="application\/ld\+json">([\s\S]*?)<\/script>/g)];
    let okj = false, why = '';
    try { const j = JSON.parse(m[0][1]); const h1 = strip((s.match(/<h1[^>]*>([\s\S]*?)<\/h1>/)||[])[1]||'');
          okj = m.length === 1 && j['@type'] === 'Article' && j.headline === h1 && /^https:\/\/www\.myhome-price\.com\//.test(j.mainEntityOfPage); why = j.headline + ' / ' + h1; }
    catch(e){ why = String(e); }
    ok(okj, pg + ' Article 구조화 데이터', why);
  }
}

// 21) 맞벌이 글(v317) — 규정 원문(배우자 소득 합산 시 배우자 명의 대출 포함) · 예시 한도가 지금 엔진 값과 같은지
//     엔진(POLICY · 스트레스 금리)이 바뀌면 글 숫자가 낡으므로 여기서 실패시킨다.
{
  const s = read('couple-income.html');
  ok(s.includes('&lt;별표18&gt;') && s.includes('9.(연소득의 산정) 나목·라목') && s.includes('<strong>배우자 명의 대출을 포함</strong>해 산정해야 합니다'), 'couple-income — 규정 원문 · 출처');
  const vm = await import('node:vm');
  const p = html.indexOf('const POLICY'), st = html.indexOf('>', html.lastIndexOf('<script', p)) + 1, en = html.indexOf('ENGINE END');
  const c = vm.createContext({});
  vm.runInContext(html.slice(st, en) + '*/;globalThis.__={computeStressBp,repaymentCapLimit};', c);
  const { computeStressBp, repaymentCapLimit } = c.__;
  const lim = (inc, debt, metro) => repaymentCapLimit({incomeEntered:true, income:inc*1e4, years:30, rate:5.4, stressBp:computeStressBp(metro,'variable',0,30), creditLoan:0, otherDebtMonthly:debt*1e4}, false).limit;
  const won = w => { const m = Math.floor(w/1e4/100)*100, e = Math.floor(m/1e4), r = m % 1e4; return (e ? e+'억 ' : '') + (r ? r.toLocaleString('en-US')+'만원' : '원').replace(/^원$/, ''); };
  const want = [[6000,0,true],[4000,0,true],[10000,0,true],[10000,50,true],[8000,100,true],[6000,0,false],[10000,0,false]].map(([i,d,m]) => won(lim(i,d,m)));
  const miss = want.filter(w => !s.includes(w));
  ok(miss.length === 0, 'couple-income — 예시 한도 7개 = 지금 엔진 값', miss.join(', ') + ' / 기대 ' + want.join(', '));
}

// 22) 방공제 글(v318) — 규정 출처 · 시행령 4단 금액 = 엔진 · 예시 대출액 8개 + DSR 예시 = 지금 엔진 값
{
  const s = read('room-deduction.html');
  ok(s.includes('4호(임차보증금 및 최우선변제 소액임차보증금의 산정)') && s.includes('시행령 제10조 제1항(2023.2.21 개정)') && s.includes('「MCI·MCG 가입 조건 적용」'), 'room-deduction — 규정 출처 · 화면 스위치 이름');
  ok(html.includes('aria-label="MCI·MCG 가입 조건 적용"'), 'room-deduction — 글이 가리키는 스위치가 화면에 있음');
  const vm = await import('node:vm');
  const p = html.indexOf('const POLICY'), st = html.indexOf('>', html.lastIndexOf('<script', p)) + 1, en = html.indexOf('ENGINE END');
  const c = vm.createContext({});
  vm.runInContext(html.slice(st, en) + '*/;globalThis.__={computeLoan,computeStressBp,zoneFromSgg,roomDeductFromSgg};', c);
  const { computeLoan, computeStressBp, zoneFromSgg, roomDeductFromSgg } = c.__;
  const won = (w, floor100) => { let m = Math.round(w/1e4); if (floor100) m = Math.floor(w/1e4/100)*100; const e = Math.floor(m/1e4), r = m % 1e4; return (e ? e+'억 ' : '') + (r ? r.toLocaleString('en-US')+'만원' : '원').replace(/^원$/, ''); };
  const loan = (sgg, price, inc, mci) => { const z = zoneFromSgg(sgg); return computeLoan({price:price*1e4, houseStatus:'none', ownCount:1, disposePlan:false, regulated:z==='reg', metro:z!=='other', income:inc*1e4, incomeEntered:true, rate:5.4, years:30, stressBp:computeStressBp(z!=='other','variable',0,30), creditLoan:0, otherDebtMonthly:0, noLoan:false, loanChoice:'bank', mciCovered:mci, roomDeductAmt:roomDeductFromSgg(sgg)*1e4, manualLoanCap:0, bankSelfCap:0, extraFunding:0, seominCheck:false}); };
  const want = [];
  for (const [sgg, price] of [['11440',80000],['41113',50000],['30170',30000],['47290',30000]]) {
    want.push(won(loan(sgg, price, 10000, false).amount), won(loan(sgg, price, 10000, true).amount));
    const room = roomDeductFromSgg(sgg); want.push(room.toLocaleString('en-US') + '만원');
  }
  const d = loan('11440', 150000, 7000, false);
  want.push('약 ' + won(d.limits.DSR, true), '약 ' + won(d.amount, true));
  const miss = want.filter(w => !s.includes(w));
  ok(miss.length === 0 && d.binding === 'DSR', 'room-deduction — 예시 대출액 · 방공제 금액 = 지금 엔진 값', miss.join(', ') + ' / 기대 ' + want.join(', '));
}

// 23) 실거래 실패 카드(v319) — 부제와 같은 말을 되풀이하거나 지시하지 않음(말투 원칙)
ok(!html.includes('실거래 정보를 불러오지 못했습니다. 아래에서 다시 확인해 주세요.') && html.includes("'실거래 목록에서 다시 불러올 수 있어요.'") && html.includes('다시 불러오기</button>'), '실거래 실패 카드 — 문구 한 번 · 사실만(다시 불러오기 버튼 있음)');

// 23b) 첫 화면(v327) — 큰 제목을 되풀이하는 작은 제목·그림 도장·캡션이 없고, 계산기가 하지 않는 판단(생활 적합성)을 약속하지 않음
{
  const w = html.slice(html.indexOf('<section id="welcome232"'), html.indexOf('</section>', html.indexOf('<section id="welcome232"')));
  ok(w.length > 0 && !/welcome232-(kicker|stamp|caption)/.test(html) && !w.includes('생활에 맞는지') && w.includes('실거래'),
     '첫 화면 소개 — 반복 문구 없음 · 실제 기능(예상 집값·실거래)만 서술');
}


// 24) v320 — 저장/복원/초기화: 실제 함수를 실행해 사용자 조건을 왕복한다.
{
  const vm = await import('node:vm');
  const between = (a,b) => html.slice(html.indexOf(a),html.indexOf(b,html.indexOf(a)));
  const engineStart=html.indexOf('>',html.lastIndexOf('<script',html.indexOf('const POLICY')))+1;
  const engine=html.slice(engineStart,html.indexOf('ENGINE END'))+'*/;';
  const c=vm.createContext({console,window:{scrollTo(){},__condPreview:{base:1}},render(){},resetDealFilters(){}});
  vm.runInContext(engine,c);
  vm.runInContext(`
    const LEGAL_AUTO_MAN=65;
    ${between('const S = { step:0','const $ =')}
    ${between('function sidoOfCode(', 'const shortSido')}
    const initial=JSON.parse(JSON.stringify(S));
    let stored=null; const sessionStorage={setItem(k,v){stored=v},getItem(){return stored},removeItem(){stored=null}};
    const HOUSE={none:1,multi:1,first:1},STEPS=[{}, {}, {}],PYEONG_MAX=100;
    const INTERIOR=[{v:0},{v:100},{v:150},{v:200},{v:-1}];
    function visible(){return [0,1,2]}
    const DEAL={lastPrice:1,sort:'area'}; let SIM_RATE=9,LASTVIEW={price:1};const BUDGET_BY_RULE=new Map([['old',1]]);
    ${between("const DRAFT_KEY =",'function syncCta(){')}
    ${between('function restart(){','window.__selfcheck =')}
    globalThis.t={S,initial,saveDraft,loadDraft,restart,get:()=>JSON.parse(stored),set:o=>{stored=JSON.stringify(o)},reset:()=>Object.assign(S,JSON.parse(JSON.stringify(initial))),cache:BUDGET_BY_RULE};
  `,c);
  const t=c.t;
  const input={cash:20000,income:7000,sgg:'11440',houseStatus:'multi',ownCount:1,disposePlan:true,debtMonthly:0,onResult:true,lockedPrice:400000000,loanCut:30};
  Object.assign(t.S,input);t.saveDraft();t.reset();t.loadDraft();
  ok(t.S.ownCount===1 && t.S.disposePlan===true && t.S.houseStatus==='multi','v320 처분 예정 저장 → 복원 유지');
  ok(t.S.cash===20000 && t.S.income===7000 && t.S.debtMonthly===0 && t.S.loanCut===30,'v320 금액·기존 대출 없음·대출 조정 복원');
  Object.assign(t.S,{ownCount:2,disposePlan:false});t.saveDraft();t.reset();t.loadDraft();
  ok(t.S.ownCount===2 && !t.S.disposePlan,'v320 2주택 이상 저장 → 복원 유지');
  t.set({cash:20000,income:7000,sgg:'11440',houseStatus:'multi',onResult:true,lockedPrice:400000000});t.reset();t.loadDraft();
  ok(t.S.houseStatus===null && !t.S.onResult && t.S.cash===20000,'v320 구버전 유주택 초안은 금액 보존·주택 조건 재선택');
  t.set({...input,ownCount:99});t.reset();t.loadDraft();
  ok(t.S.houseStatus===null && !t.S.onResult,'v320 잘못된 보유 수로 결과 복원 방지');
  ok(html.includes('if(RESUME_RESULT){ S.lockedPrice = null; showResult(false); }'),'v320 복원 시 저장 집값 재사용하지 않고 재계산');
  Object.assign(t.S,{...input,ownCount:2,itCustom:2500,pick:'old',broker:{on:false,v:100},legal:{on:false,v:500},move:{on:true,v:999},appl:{on:true,v:888}});
  t.restart();
  ok(Object.keys(t.initial).every(k=>JSON.stringify(t.S[k])===JSON.stringify(t.initial[k])),'v320 처음부터 다시 — 초기 입력·비용 전 항목 원복');
  ok(t.get()===null && !t.cache.size && c.window.__condPreview.base===null,'v320 재시작 초안·예산 캐시·미리보기 초기화');

  // 실제 엔진으로 다른 지역의 이전/현재 예산을 대조한다.
  vm.runInContext(`
    const man=v=>(v||0)*10000;
    ${between('function previewRegionBudget(', 'function sameRules(')}
    globalThis.regionBudget=previewRegionBudget;
  `,c);
  const context={houseStatus:'none',ownCount:1,disposePlan:false,income:80000000,incomeEntered:true,rate:5.4,years:30,creditLoan:0,otherDebtMonthly:0,noLoan:false,loanChoice:'bank',mciCovered:false,manualLoanCap:0,bankSelfCap:0,extraFunding:0,pyeong:0,interiorPerPyeong:0,interiorTotal:0,brokerOff:false,brokerCustom:null,etc:65,over85:false,firstTimeTaxCut:false,seominCheck:false};
  const snap=cash=>({context:{...context},cash,rate:{rate:5.4,years:30,rateType:'variable',fixedYears:0},budgets:new Map()});
  const before=snap(300000000),after=snap(350000000);
  const seoul=c.regionBudget(before,'11350'),uijeongbu=c.regionBudget(before,'41150'),changed=c.regionBudget(after,'41150');
  ok(seoul<50000 && uijeongbu>50000 && changed>50000,'v320 의정부 5억 거래 — 서울 예산과 달라도 이전/현재 모두 예산 이내');
  ok(c.regionBudget(before,'41150')===uijeongbu && before.budgets.size===2,'v320 지역 규칙별 미리보기 예산 캐시');
  vm.runInContext('globalThis.engine320={solveMaxPrice,calcCosts}',c);
  const small={...context,noLoan:true,regulated:true,metro:true,roomDeductAmt:55000000};
  const smallPrice=c.engine320.solveMaxPrice(4000000,small);
  ok(smallPrice>0 && smallPrice<5000000 && c.engine320.calcCosts({...small,price:smallPrice}).cashNeeded<=4000000,'v320 500만원 미만 가능한 집값 탐색');
  ok(c.engine320.calcCosts({...small,price:smallPrice+10000}).cashNeeded>4000000,'v320 낮은 금액 탐색의 최대값 검증');
  ok(c.engine320.solveMaxPrice(100000,small)===0,'v320 부대비용도 부족하면 0원');
  ok(html.includes('var was = a > oldBudget, now = a > newBudget;'),'v320 비교 미리보기는 지역별 전후 예산 사용');
}
// 25) v320 — 실거래 부분 실패/1,000건 초과/지역 실패와 재시도를 모의 API로 검증.
{
  const vm=await import('node:vm');let mode='partial',calls=0;
  const c=vm.createContext({DEAL:{cache:new Map(),months:3},recentYmd:()=>[202611,202610,202609],fetch:async url=>{
    calls++;const lawd=/lawd=(\d+)/.exec(url)[1],ymd=Number(/ymd=(\d+)/.exec(url)[1]);
    return {ok:true,json:async()=>mode==='allfail'||(mode==='partial'&&ymd===202610)||(mode==='regionfail'&&lawd==='11350')?{ok:false}:{ok:true,items:[{name:'검증단지',amountMan:50000}],total:ymd===202609&&mode==='partial'?1200:1}};
  }});
  vm.runInContext(html.slice(html.indexOf('async function fetchOne(lawd){'),html.indexOf('async function fetchDeals(lawd,')),c);
  const first=await c.fetchOne('11440');
  ok(first.length===2 && first.queryIssues.some(x=>x.kind==='failed'&&x.ymd===202610),'v320 한 달 실패 — 받은 거래 보존·실패 월 표시');
  ok(first.queryIssues.some(x=>x.kind==='truncated'&&x.ymd===202609),'v320 1,000건 초과 조회 정보 보존');
  ok(!c.DEAL.cache.has('11440'),'v320 부분 실패는 성공 캐시에 넣지 않음');
  mode='success';const retry=await c.fetchOne('11440');
  ok(retry.length===3 && !retry.queryIssues.length,'v320 재시도 성공 후 실패 표시 제거');
  const n=calls;await c.fetchOne('11440');ok(calls===n,'v320 정상 조회 캐시 재사용');
  mode='regionfail';const grouped=await c.fetchDealGroups(['11440','11350']);
  ok(grouped.length===3 && grouped.queryIssues.length===3,'v320 한 지역 실패해도 다른 지역 거래 유지');
  mode='allfail';let failed=false;try{await c.fetchOne('11110')}catch{failed=true}
  ok(failed,'v320 모든 월 실패는 거래 없음이 아닌 오류');
  ok(html.includes('id="v320-query-status"') && html.includes("b.onclick=()=>{if(LASTVIEW?.price>0)renderDeals(LASTVIEW.price);}"),'v320 불완전 조회 안내·재시도 동작 연결');
}
// 26) 서버 API의 실제 Node 모듈 로딩. .mjs 검사는 계속 ESM으로 실행.
{
  const {createRequire}=await import('node:module');const require=createRequire(import.meta.url);
  for(const file of ['api/apt-price.js','api/apt-units.js']){
    let valid=false;try{valid=typeof require(path.join(ROOT,file))==='function'}catch{}
    ok(valid,'v320 '+file+' Node 로딩');
  }
}


// 27) v321 선택 실행: 실제 Chromium 렌더·동작. 의존성은 환경 경로로 제공(배포물에 포함하지 않음).

// v324 — 결과에 맞는 해설 글 하나(오너 결정 2026-11-09). 글 주소·제목이 실제 글과 맞고, 고르는 규칙이 의도대로인지.
{
  const src = html;
  ok(/<nav class="v305-reads v315-one read324" id="relatedRead"[^>]*hidden>/.test(src), 'v324 결과 관련 글 자리(처음엔 숨김)');
  ok(/renderLimits\(c, price\); renderRelated\(c\);/.test(src), 'v324 결과를 그릴 때마다 관련 글 갱신');
  const m = src.match(/const RELATED_READ=\{([\s\S]*?)\n\};/);
  ok(!!m, 'v324 RELATED_READ 표');
  const articles = read('articles.html');
  for (const [, slug, title] of (m ? m[1].matchAll(/'([a-z-]+)':'([^']+)'/g) : [])) {
    ok(exists(slug + '.html'), `v324 관련 글 ${slug} 파일 존재`);
    ok(articles.includes(`<a href="/${slug}"><strong>${title}</strong>`), `v324 관련 글 ${slug} 제목이 글 목록의 그 글 제목과 같음`, title);
  }
  const fn = src.match(/function relatedReadSlug\(c\)\{[\s\S]*?\n\}/);
  ok(!!fn, 'v324 relatedReadSlug 함수');
  if (fn) {
    const pick = (S, c) => new Function('S', 'c', fn[0] + '\nreturn relatedReadSlug(c);')(S, c);
    const S0 = { noLoan:false, houseStatus:'none', debtMonthly:0, debtParts:{credit:null,etc:null} };
    const L = { limits:{LTV:1, DSR:2} };
    const cases = [
      [{...S0, noLoan:true}, {...L, binding:'LTV'}, 'buying-costs'],
      [S0, {limits:{}, binding:'none'}, 'buying-costs'],
      [S0, {...L, binding:'구간한도'}, 'price-band-cap'],
      [S0, {...L, binding:'DSR'}, 'dsr-income-table'],
      [{...S0, debtMonthly:100}, {...L, binding:'DSR'}, 'existing-debt'],
      [{...S0, debtParts:{credit:3000,etc:null}}, {...L, binding:'DSR'}, 'existing-debt'],
      [{...S0, houseStatus:'multi'}, {...L, binding:'LTV', roomCut:5500}, 'switch-home'],
      [S0, {...L, binding:'LTV', roomCut:5500}, 'room-deduction'],
      [S0, {...L, binding:'LTV', roomCut:0}, 'loan-limit'],
      [S0, {...L, binding:'manual'}, 'loan-limit'],
    ];
    for (const [S, c, want] of cases) { const got = pick(S, c); ok(got === want, `v324 관련 글 고르기 ${c.binding}/${S.houseStatus}${S.noLoan?'/대출없음':''} → ${want}`, got); }
  }
}

// 26) v328 — 서울 25개 구 · 예상 집값 이하 실거래 건수(순수 함수). 실패는 0건이 아님 · 예산과 같은 값은 「이하」.
{
  const vm=await import('node:vm');
  const a=html.indexOf('var REACH_TILES'), b=html.indexOf('/* ── 화면', a);
  ok(a>0 && b>a, 'v328 순수 함수 구간(REACH_TILES … 화면 앞)');
  const c=vm.createContext({});
  vm.runInContext(html.slice(a,b)+';globalThis.__={REACH_TILES,reachStat,reachLevel,reachRank};',c);
  const {REACH_TILES:T,reachStat,reachLevel,reachRank}=c.__;
  const lawdLine=html.slice(html.indexOf("const LAWD = {"));const lawd=[...lawdLine.slice(lawdLine.indexOf("\"서울특별시\""),lawdLine.indexOf("]],")+2).matchAll(/\["(11\d{3})","([^"]+)"\]/g)];
  const names=new Map(lawd.map(m=>[m[1],m[2]]));
  ok(lawd.length===25 && T.length===25 && new Set(T.map(t=>t[0])).size===25 && T.every(t=>names.has(t[0]) && names.get(t[0]).startsWith(t[1])), 'v328 격자 25칸 — 코드가 지역 표의 서울 25개 구와 같고 칸 이름이 그 구 이름');
  ok(new Set(T.map(t=>t[2]+'/'+t[3])).size===25 && T.every(t=>t[2]>=1&&t[2]<=6&&t[3]>=1&&t[3]<=6), 'v328 격자 칸 자리 겹침 없음(6×6 안)');
  const m=(ymd,ok_,items,total)=>({ymd,ok:ok_,items,total});
  const it=(amountMan,y,mm,d)=>({name:'검증',amountMan,y,m:mm,d});
  const s1=reachStat([m(202611,true,[it(40000,2026,11,3),it(39705,2026,11,9),it(39706,2026,11,1)],3),m(202610,true,[it(30000,2026,10,2),it(0,2026,10,1)],2),m(202609,true,[],0)],39705);
  ok(s1.state==='ok' && s1.total===4 && s1.under===2 && s1.min===30000 && s1.near===2 && s1.nearMin===30000 && s1.nearMax===39705 && s1.underMax===39705, 'v328 건수 — 예산과 같은 값은 이하 · 1만원 높으면 초과 · 금액 0은 세지 않음', JSON.stringify(s1));
  ok(s1.recent.length===2 && s1.recent[0].amountMan===39705, 'v328 최근 이하 거래는 날짜 최신순');
  // v331 — 세는 범위 = 아래 끝(포함) ~ 예상 집값(포함). 「이하 전체」는 따로.
  const band=[m(202611,true,[it(33749,2026,11,1),it(33750,2026,11,2),it(39705,2026,11,3),it(39706,2026,11,4),it(10000,2026,11,5)],5)];
  const s1b=reachStat(band,39705,33750);
  ok(s1b.near===2 && s1b.under===4 && s1b.total===5 && s1b.nearMin===33750 && s1b.nearMax===39705 && s1b.recent.length===2 && s1b.recent.every(x=>x.amountMan>=33750&&x.amountMan<=39705), 'v331 범위 건수 — 아래 끝·예상 집값 둘 다 포함 · 1만원 밖은 제외 · 이하 전체는 따로', JSON.stringify(s1b));
  const lawdBand=/const DEAL = \{[^}]*band:0\.85,/.test(html) && /const lo = Math\.round\(priceMan \* DEAL\.band\);/.test(html) && /function loOf\(budgetMan\)\{ return budgetMan > 0 \? Math\.round\(budgetMan \* bandOf\(\)\) : 0; \}/.test(html);
  ok(lawdBand, 'v331 아래 끝 = 실거래 비교 카드와 같은 식(Math.round(예상 집값 × DEAL.band))');
  ok(s1b.min===10000 && s1b.minDeal && s1b.minDeal.amountMan===10000, 'v333 가장 낮은 거래 한 건을 함께 돌려줌');
  ok(/if\(f && f\.gap > 0\)\{/.test(html.slice(html.indexOf('<script id="v328-reach">'))), 'v333 부족액은 부족할 때만 적음(여유는 적지 않음)');
  const s2=reachStat([m(202611,false,[],null),m(202610,true,[it(20000,2026,10,2)],1200),m(202609,true,[],0)],39705);
  ok(s2.state==='partial' && s2.under===1 && s2.capped===true, 'v328 한 달 실패 → partial · 1,000건 초과 표시');
  const s3=reachStat([m(202611,false,[],null),m(202610,false,[],null),m(202609,false,[],null)],39705);
  ok(s3.state==='failed' && s3.under===0 && s3.total===0, 'v328 세 달 모두 실패 → failed(0건으로 읽지 않음)');
  ok(reachStat([m(202611,true,[it(10000,2026,11,1)],1)],null).under===0, 'v328 예상 집값이 없으면 이하로 세지 않음');
  ok([reachLevel(0,40),reachLevel(1,40),reachLevel(10,40),reachLevel(20,40),reachLevel(30,40),reachLevel(40,40),reachLevel(5,0)].join()==='0,1,2,3,4,4,0', 'v328 색 단계 0~4');
  const rk=reachRank([{i:0,st:{state:'failed',near:0,under:0,total:0}},{i:1,st:{state:'ok',near:3,under:90,total:10}},{i:2,st:{state:'ok',near:3,under:3,total:50}},{i:3,st:{state:'ok',near:9,under:9,total:5}}]).map(r=>r.i).join();
  ok(rk==='3,2,1,0', 'v331 순위 — 범위 건수 → 전체 건수 · 실패한 구는 맨 뒤', rk);
  // 원칙 잠금: 누를 때만 조회 · 금액을 주소에 싣지 않음 · 세대수 API를 25개 구에 부르지 않음
  const js=html.slice(html.indexOf('<script id="v328-reach">'), html.indexOf('</script>', html.indexOf('<script id="v328-reach">')));
  const urls=[...js.matchAll(/fetch\(([^)]*\))/g)].map(m=>m[1]);
  ok(urls.length===2 && urls.some(u=>u==="'/api/apt-reach?ymd=' + ymd)") && urls.some(u=>u==="'/api/apt-price?lawd=' + encodeURIComponent(code)"), 'v329 조회 주소는 ymd · lawd만(금액·소득 없음) — 묶음 1 · 구별 1', urls.join(' | '));
  ok(!/ykUnitsLoad|apt-units/.test(js), 'v328 세대수 API를 부르지 않음');
  ok(/track\('reach_scan', \{ hit: hit === 0 \? 'none'/.test(js) && !/track\([^)]*(budget|amount|price|won)/i.test(js), 'v328 사용 로그는 범주 라벨만');
  ok(/id="reach328"[^>]*hidden/.test(html) && html.indexOf('id="reach328"')>html.indexOf('id="fundingOverview"') && html.indexOf('id="reach328"')<html.indexOf('id="easyMarket"'), 'v328 카드 자리 — 처음엔 숨김 · (v346부터) 예산 카드 다음 · 실거래 카드 앞');   /* v346 옮김 — 옛 기대 「실거래 다음 · 월 상환액 앞」은 시안 C 순서로 바뀜(오너 2026-11-18) */
  ok(/if\(R\.status !== 'done' \|\| !visible\(\)\) return '';/.test(js) && !/reportHtml[\s\S]{0,1500}(scan\(|fetch\()/.test(js.slice(js.indexOf('function reportHtml'), js.indexOf('if(typeof renderReport'))), 'v332 저장 이미지 격자는 조회를 마친 뒤에만 · 이미지를 만들려고 조회하지 않음');
  /* v339 — 이 잠금은 saveImage 안을 보던 것을 공용 그리기 함수(ykCardCanvas)로 옮김(목적 그대로: 카드와 스타일만 베낌) */
  ok(/ignoreElements:function\(n\)\{ return n\.parentElement === document\.body && n !== keep && !\/\^\(STYLE\|LINK\)\$\/\.test\(n\.tagName\); \}/.test(html.slice(html.indexOf('function ykCardCanvas'))) && /const canvas=await ykCardCanvas\(\$\('reportCard'\),'full'\);/.test(html), 'v336 「이미지 저장」도 카드·스타일만 베껴 그림을 만듦(v339부터 ykCardCanvas 안)');
  ok(/track\('reach_save_done', \{ took: sec < 2 \? 'under2s'/.test(js), 'v336 저장에 걸린 시간은 구간 이름으로만 남김');
  // v329 — 묶음 응답 풀기: 실패한 구는 실패 그대로 · 달이 다르면 버림
  const {reachUnpack}=(vm.runInContext('globalThis.__2={reachUnpack}',c),c.__2);
  const un=reachUnpack({ok:true,ymd:202610,gu:{'11110':{ok:true,total:1,d:[[51000,84.9,3,'가','나',5,2010]]},'11350':{ok:false,reason:'gateway-22'}}},202610);
  ok(un && un['11110'].ok && un['11110'].items[0].amountMan===51000 && un['11110'].items[0].y===2026 && un['11110'].items[0].m===10 && un['11110'].items[0].d===3 && un['11350'].ok===false && un['11350'].items.length===0, 'v329 묶음 응답 풀기 — 연·월은 ymd에서 · 실패한 구는 ok:false', JSON.stringify(un));
  ok(reachUnpack({ok:true,ymd:202609,gu:{}},202610)===null && reachUnpack(null,202610)===null && reachUnpack({ymd:202610,gu:{}},202610)===null, 'v329 모양이 아니거나 달이 다른 응답은 버림');
}

// 27) v329 — api/apt-reach.js(서울 25개 구 묶음 조회)를 가짜 국토부 응답으로 직접 실행.
{
  const {createRequire}=await import('node:module');const req=createRequire(import.meta.url);
  ok(exists('api/apt-reach.js'), 'v329 api/apt-reach.js 있음');
  if(exists('api/apt-reach.js')){
    const keep={fetch:globalThis.fetch,key:process.env.MOLIT_API_KEY};
    let now=0,max=0,calls=[],bad='';
    process.env.MOLIT_API_KEY='test';
    globalThis.fetch=async u=>{const lawd=/LAWD_CD=(\d+)/.exec(u)[1];calls.push(lawd);now++;max=Math.max(max,now);await new Promise(r=>setTimeout(r,5));now--;
      if(lawd===bad)return {ok:true,text:async()=>'<OpenAPI_ServiceResponse><cmmMsgHeader><returnReasonCode>22</returnReasonCode></cmmMsgHeader></OpenAPI_ServiceResponse>'};
      return {ok:true,text:async()=>'<response><header><resultCode>000</resultCode></header><body><items><item><aptNm>검증'+lawd+'</aptNm><umdNm>검증동</umdNm><jibun>1</jibun><excluUseAr>84.93</excluUseAr><floor>7</floor><buildYear>2011</buildYear><dealAmount> 51,000</dealAmount><dealYear>2025</dealYear><dealMonth>3</dealMonth><dealDay>9</dealDay></item><item><aptNm>해제</aptNm><umdNm>검증동</umdNm><excluUseAr>59</excluUseAr><dealAmount>40,000</dealAmount><dealYear>2025</dealYear><dealMonth>3</dealMonth><dealDay>2</dealDay><cdealType>O</cdealType></item></items><totalCount>2</totalCount></body></response>'};};
    try{
      const h=req(path.join(ROOT,'api/apt-reach.js'));
      const run=async q=>{const r={h:{},setHeader(k,v){r.h[k]=v;return r},status(){return r},json(o){r.o=o;return r}};await h({query:q},r);return r;};
      const T2=[...html.slice(html.indexOf('var REACH_TILES')).matchAll(/\['(11\d{3})',/g)].slice(0,25).map(m=>m[1]).sort().join();
      ok(h.SEOUL.slice().sort().join()===T2 && h.SEOUL.length===25, 'v329 서버의 구 25개 = 화면 격자의 구 25개');
      bad='11350';const r1=await run({ymd:'202503'});
      ok(calls.length===25 && max<=h.POOL && h.POOL<=5, 'v329 국토부 동시 호출 '+h.POOL+'개 이하 · 25번', calls.length+' / 동시 '+max);
      ok(r1.o.ok===true && r1.o.ymd===202503 && r1.o.failed===1 && r1.o.gu['11350'].ok===false && r1.o.gu['11350'].reason==='gateway-22' && !('d' in r1.o.gu['11350']), 'v329 실패한 구는 ok:false · 이유(빈 성공 아님)', JSON.stringify(r1.o.gu['11350']));
      ok(JSON.stringify(r1.o.gu['11110'])==='{"ok":true,"total":2,"d":[[51000,84.9,9,"검증11110","검증동",7,2011]]}', 'v329 거래 한 건 = [금액,전용㎡,일,단지,동,층,건축년도] · 해제 거래 제외', JSON.stringify(r1.o.gu['11110']));
      ok(r1.h['Cache-Control']==='no-store', 'v329 하나라도 실패하면 캐시 안 함');
      bad='';calls=[];const r2=await run({ymd:'202503'});
      ok(calls.join()==='11350' && r2.o.failed===0 && /^public, s-maxage=21600, stale-while-revalidate=86400$/.test(r2.h['Cache-Control']), 'v329 다시 부르면 실패한 구만 국토부로 · 모두 성공이면 지난 달 6시간 캐시', calls.join()+' '+r2.h['Cache-Control']);
      const d=new Date(),cur=String(d.getFullYear()*100+d.getMonth()+1);const r3=await run({ymd:cur});
      ok(/s-maxage=1800,/.test(r3.h['Cache-Control']), 'v329 이번 달은 30분 캐시');
      const r4=await run({ymd:'2025'}),r5=await run({ymd:'202513',price:'90000'});
      ok(r4.o.ok===false && r4.o.reason==='bad-param' && r5.o.reason==='bad-param' && r4.h['Cache-Control']==='no-store', 'v329 잘못된 ymd는 bad-param');
      const src=read('api/apt-reach.js');
      ok(!/req\.query\.(?!ymd\b)/.test(src.replace(/req\.query &&/g,'')) && /require\('\.\/apt-price\.js'\)/.test(src) && !/apis\.data\.go\.kr/.test(src), 'v329 받는 값은 ymd 하나 · 조회·해석은 apt-price.js 재사용');
    }finally{globalThis.fetch=keep.fetch;if(keep.key===undefined)delete process.env.MOLIT_API_KEY;else process.env.MOLIT_API_KEY=keep.key;}
  }
}

// 28) v330 — 서울 자치구를 목록 하나에서 최대 3곳(기준 1 + 비교 2). 순수 함수.
{
  const vm=await import('node:vm');
  const a=html.indexOf('function pick330Next'), b=html.indexOf('/* ── 화면', a);
  ok(a>0 && b>a, 'v330 순수 함수 구간(pick330Next … 화면 앞)');
  const c=vm.createContext({});
  vm.runInContext(html.slice(a,b)+';globalThis.__={pick330Next};',c);
  const nx=(s,code)=>{const r=c.__.pick330Next(s,code);return r.base+'|'+r.cmp.join(',')+'|'+r.full;};
  ok(nx({base:'',cmp:[]},'A')==='A||false', 'v330 처음 누른 구 = 계산 기준');
  ok(nx({base:'A',cmp:[]},'B')==='A|B|false' && nx({base:'A',cmp:['B']},'C')==='A|B,C|false', 'v330 다음 두 곳 = 비교(누른 순서)');
  ok(nx({base:'A',cmp:['B','C']},'D')==='A|B,C|true', 'v330 네 번째는 안 들어감(상태 그대로 · full)');
  ok(nx({base:'A',cmp:['B','C']},'B')==='A|C|false', 'v330 비교 구를 다시 누르면 해제');
  ok(nx({base:'A',cmp:['B','C']},'A')==='B|C|false' && nx({base:'A',cmp:[]},'A')==='||false', 'v330 기준을 다시 누르면 해제 — 먼저 고른 비교가 기준으로');
  const js=html.slice(html.indexOf('<script id="v330-pick">'));
  ok(/if\(S\.group !== 'seoul'\)\{ if\(S\.sgg\) CMP_OPEN = true; return basePane\(\); \}/.test(js), 'v330 서울 밖은 기존 화면 그대로(비교 목록만 펼쳐 둠)');
}

// 29) v338 — 지도 탭 구·동 알약(정적): 단지 보기는 범위 안 거래의 중앙값 · 범위 안 거래가 없으면 알약을 내지 않음.
{
  ok(/const inMap = new Map\(\);\s+mapDeals\(\)\.forEach/.test(html) && /inCount: shown\.length, inPrice: shown\.length \? median\(shown\) : 0/.test(html), 'v338 묶음마다 범위 안 거래(mapDeals)의 건수·중앙값을 계산');
  ok(/const p = onDeal\(\) && group\.inCount \? group\.inPrice : group\.price/.test(html) && /if \(onDeal\(\) && !group\.inCount\) button\.hidden = true;/.test(html), 'v338 단지 보기 = inPrice · 범위 안 거래 0건이면 숨김 · 동네 시세 = price');
}

// 30) v339 — 저장 그림: 배율 2.5 · 두 버튼 모두 ykCardCanvas · 가짜 그림 도구일 땐 미리 만들지 않음.
{
  const saveSrc=html.slice(html.indexOf('async function saveImage(){'),html.indexOf('async function saveImage(){')+2600);
  ok(/const canvas=await ykCardCanvas\(\$\('reportCard'\),'full'\);/.test(saveSrc) && !/html2canvas\(\$\('reportCard'\)/.test(saveSrc), 'v339 「이미지 저장」은 ykCardCanvas 로 그림');
  const r339=html.slice(html.indexOf('<script id="v339-render">'));
  ok(/var YK339 = \{ chain: Promise\.resolve\(\), cache: \[\], scale: 2\.5 \};/.test(r339) && /c\.fn === fn && c\.sig === sig/.test(r339), 'v339 배율 2.5 · 같은 그림 도구·같은 카드일 때만 다시 씀');
  ok(/window\.html2canvas !== window\.__ykH2C\) return;/.test(r339) && /navigator\.connection\.saveData\) return;/.test(r339), 'v339 가짜 그림 도구·데이터 절약 모드면 미리 만들지 않음');
  const rj=html.slice(html.indexOf('<script id="v328-reach">'),html.indexOf('</script>',html.indexOf('<script id="v328-reach">')));
  ok(/ykCardCanvas\(card, 'map'\)/.test(rj) && !/scale:3/.test(rj), 'v339 「이 지도를 이미지로 저장」도 ykCardCanvas(배율 3 없음)');
}

// 31) v340 — 홈 「내 예산과 실거래 비교」에 작은 지도를 그리지 않음(지도 탭과 겹침) · 결과 카드 제목·여백·간격 하나로.
{
  ok(/function mapWanted\(\)\{\s*\/\*[^]*?\*\/\s*return false;\s*\}/.test(html), 'v340 홈 작은 지도 끔(mapWanted → false)');
  const c340=html.slice(html.indexOf('<style id="v340-cards">'),html.indexOf('</style>',html.indexOf('<style id="v340-cards">')));
  ok(c340.length>0 && /#app #result #viewAnswer\{row-gap:12px!important\}/.test(c340) && /:is\(#easyMarket,#reach328,#payTile\)\{padding:16px!important\}/.test(c340) && /font-size:16px!important;font-weight:700!important/.test(c340), 'v340 카드 사이 12px · 안쪽 16px · 제목 16px/700');
}

// 32) v341 — 맨 아래 묶음: 관련 글 · 외부 사이트 · 계산 기준 안내 · 다시 계산을 카드 「더 알아보기」 한 장으로(옮기기만, 새로 만들지 않음).
{
  const m341=html.slice(html.indexOf('<script id="v341-more">'),html.indexOf('</script>',html.indexOf('<script id="v341-more">')));
  ok(m341.length>0 && /getElementById\('relatedRead'\), next\.querySelector\('\.external-links'\), next\.querySelector\('\.result-notes321'\), document\.getElementById\('restartWrap'\)/.test(m341) && /list\.appendChild\(e\)/.test(m341) && !/cloneNode|outerHTML/.test(m341), 'v341 네 요소를 옮기기만 함(복제·새로 쓰기 없음)');
  const r341=html.slice(html.indexOf('<script id="v339-render">'),html.indexOf('</script>',html.indexOf('<script id="v339-render">')));
  ok(/var timer = 0, want = \[\];/.test(r341) && /if\(want\.indexOf\(mode\) < 0\) want\.push\(mode\);/.test(r341) && /if\(loading\) return loading;/.test(r341) && /return ensureHtml2canvas\(\)\.then/.test(r341), 'v341 미리 만들기: 두 버튼이 같이 보이면 둘 다 · 그림 도구는 한 번만 불러옴 · 차례로 만듦');
  ok(/id="v341-more">[^]*?#more341\{margin:12px 0 0!important;[^}]*border-radius:20px!important\}/.test(html) && /#viewNext>\.easy-next-card\{margin:12px 0 0!important/.test(html), 'v341 카드 모양(모서리 20px) · 안내문은 카드 밖');
}

// 33) v342 — 홈 요약 = 지도 탭 머리와 같은 셈(distributionModel · 같은 예상 집값 · 같은 필터) · 목록 「곳」에 가격 범위 · 안내문 첫 문장 들여쓰기 없음.
{
  const s342=html.slice(html.indexOf('<script id="v342-summary">'),html.indexOf('</script>',html.indexOf('<script id="v342-summary">')));
  ok(s342.length>0 && /distributionModel\(DEAL\.items \|\| \[\], budget, typeof DEAL\.pass === 'function' \? DEAL\.pass : null\)/.test(s342) && /Math\.floor\(LASTVIEW\.price \/ 10000\)/.test(s342) && /Math\.floor\(m\.under \/ m\.n \* 100\)/.test(s342), 'v342 홈 요약은 지도 탭과 같은 함수·예상 집값·버림으로 셈');
  ok(/addEventListener\('deals:ready', sum342\)/.test(s342) && /paintDeals = function\(\)\{ var r = pd\.apply\(this, arguments\); sum342\(\); return r; \}/.test(s342) && /DEAL\.status !== 'ready'/.test(s342), 'v342 원래 문구(불러오는 중·실패·일부 조회) 뒤에 덧씀 · 준비됐을 때만');
  ok(/lead\.textContent = `예상 집값 \$\{Math\.round\(DEAL\.band\*100\)\}~\$\{Math\.round\(\(DEAL\.over \? DEAL\.overBand : 1\)\*100\)\}% 단지 \$\{total\}곳`/.test(html), 'v342 목록 머리줄에 「예상 집값 85~100% 단지」');
  ok(/#viewNext>\.easy-next-card>\.nx-lead\{padding-left:0!important;text-indent:0!important\}/.test(html), 'v342 안내문 첫 문장 내어쓰기 없앰');
}

// 34) v343 — 첫 카드: 현금·대출 칸 상자 없앰(누르는 「포함된 부대비용」만 상자) · 320px 점이 혼자 한 줄 안 됨 · 금액 단위 글자를 총 필요 금액과 같은 크기로.
{
  const c343=html.slice(html.indexOf('<style id="v343-funding">'),html.indexOf('</style>',html.indexOf('<style id="v343-funding">')));
  const s343=html.slice(html.indexOf('<script id="v343-funding">'),html.indexOf('</script>',html.indexOf('<script id="v343-funding">')));
  ok(c343.length>0 && /\.rlab>div\+div\{background:none!important;border:0!important;border-radius:0!important;padding:0!important/.test(c343) && /:not\(\.cash-only\) \.rlab>div\+div\{border-left:1px solid/.test(c343), 'v343 현금·대출 칸은 상자 없이 가운데 세로선');
  ok(/\.rlab \.t\{display:flex!important;flex-direction:row!important;flex-wrap:wrap!important/.test(c343) && /\.rlab \.n\{margin-top:auto!important/.test(c343), 'v343 이름 줄은 가로(점과 이름 한 줄) · 두 금액은 같은 높이');
  ok(/\.rlab \.n i\.u\{[^}]*font-size:var\(--t7\)!important/.test(c343) && /\['easyCash','easyLoan'\]/.test(s343) && /new MutationObserver/.test(s343) && /el\.querySelector\('i\.u'\)\) return/.test(s343), 'v343 금액 단위 글자 감싸기 · 바뀔 때마다 · 되풀이 없음');
}

// 35) v344 — 서울 25개 구 카드를 시안 C 모양으로: 누르기 전 이름만 있는 격자 · 고른 구 거래는 옆으로 넘기는 카드 + 「예상 집값보다 N」(실거래 목록과 같은 함수).
{
  const s344=html.slice(html.indexOf('<script id="v344-reach">'),html.indexOf('</script>',html.indexOf('<script id="v344-reach">')));
  ok(s344.length>0 && /REACH_TILES\.map/.test(s344) && /setAttribute\('aria-hidden', 'true'\)/.test(s344) && /pv\.hidden = !body\.hidden/.test(s344) && /if\(!go\.disabled && !go\.hidden\) go\.click\(\)/.test(s344), 'v344 미리보기 격자 — REACH_TILES 배치 · 읽기 도구에 숨김 · 조회 뒤 숨김 · 누르면 조회 버튼과 같음');
  ok(/dealBudgetGapHtml\(Number\(li\.getAttribute\('data-man'\)\), null, code\)/.test(s344) && (html.match(/<li data-man="' \+ Number\(/g)||[]).length===2, 'v344 거래 카드 「예상 집값보다 N」은 실거래 목록과 같은 dealBudgetGapHtml · 금액은 data-man');
}

// 36) v345 — 25개 구 카드 정리 + 구를 누르면 그 구 둘러보기(내 조건 그대로).
{
  const s345=html.slice(html.indexOf('<script id="v345-browse">'),html.indexOf('</script>',html.indexOf('<script id="v345-browse">')));
  ok(s345.length>0 && /if\(window\.YK_BROWSE\)\{ DEAL\.wide = false; return fetchDealGroups\(\[window\.YK_BROWSE\]\); \}/.test(s345) && /return ofd\.apply\(this, arguments\)/.test(s345), 'v345 둘러보기 중에는 그 구만 조회(fetchDealGroups — 구 단위 캐시) · 아니면 원래대로');
  ok(/if\(view\.hidden\) leave\(true\)/.test(s345) && /showResult = function\(\)\{ if\(window\.YK_BROWSE\)/.test(s345) && /track\('reach_browse', \{\}\)/.test(s345), 'v345 실거래 탭을 떠나거나 다시 계산하면 둘러보기 끝 · 사용 로그는 범주만');
}

// 37) v346 — 홈 순서: 예산 → 서울 25개 구 → 내 예산과 실거래 → 월 상환액(마크업 순서 · PC는 v345 배치 그대로).
{
  const iF=html.indexOf('id="fundingOverview"'), iR=html.indexOf('<section class="reach328" id="reach328"'), iM=html.indexOf('<section class="plot" id="easyMarket"'), iP=html.indexOf('<div class="paywrap" id="payTile">');
  ok(iF>0 && iF<iR && iR<iM && iM<iP, 'v346 마크업 순서 — 예산 → 25개 구 → 실거래 비교 → 월 상환액');
}

// 38) v347 — 내 매수 지역 칸은 둘러보기 없이(아이폰 캡처 「성동구 둘러보는 중 · 성동구로 돌아가기」).
ok(/if\(t\.classList\.contains\('is-mine'\)\)\{[^]*?leave\(true\);[^]*?yk208Navigate\('map'\)/.test(html) && /#browse345 \.reach328-nb\{white-space:nowrap\}/.test(html), 'v347 내 지역 칸은 평소 실거래로 · 둘러보기 머리 범위 줄바꿈 막음');

// 39) v348 — 홈에서 같은 말 두 번 빼기(「인근 지역 포함」 요약 + 「넓혔어요」 안내). 실거래 탭 안내(#dealScopeNote)는 손대지 않음.
{
  const s348=html.slice(html.indexOf('<script id="v348-scope">'),html.indexOf('</script>',html.indexOf('<script id="v348-scope">')));
  ok(s348.length>0 && /getElementById\('resultScopeNote'\)/.test(s348) && !/dealScopeNote/.test(s348.replace(/\/\*[^]*?\*\//g,'')) && /if\(redundant\(\) && !note\.hidden\) note\.hidden = true/.test(s348), 'v348 홈 안내만 감춤 · 실거래 탭 안내는 그대로 · 되풀이 없음');
}

// 40) v349 — 실거래 목록 머리 「단지 N곳 중 M곳」 → 「단지 N곳」(아래 「단지 더 보기 · K곳 남음」과 같은 사실). 더 보기 문구는 그대로.
ok(/lead\.textContent = `예상 집값 \$\{Math\.round\(DEAL\.band\*100\)\}~\$\{Math\.round\(\(DEAL\.over \? DEAL\.overBand : 1\)\*100\)\}% 단지 \$\{total\}곳`;/.test(html) && !/` 중 \$\{shown\}곳`/.test(html) && /more\.textContent='단지 더 보기 · '\+\(rows\.length-shownRows\.length\)\+'곳 남음'/.test(html), 'v349 목록 머리는 범위 안 단지 수만 · 남은 수는 「단지 더 보기」가 말함');

// 41) v350 — 지도 SDK는 실거래 화면이 열릴 때만(페이지 열자마자 부르던 loadSdk() 없음).
ok(!/navermap_authFailure[^]*?\};\n  loadSdk\(\);\n\}\)\(\);/.test(html) && /const loadOnce = \(\) => \{ if \(sdkAsked \|\| !key\) return; sdkAsked = true; loadSdk\(\); \};/.test(html) && /if \(!dealsView\.hidden\) loadOnce\(\)/.test(html) && /window\.__ykMapWant&&window\.__ykMapWant\(\)\)announce\('지도를 불러오고 있어요\.'\)/.test(html), 'v350 지도 SDK 늦게 받기 — 실거래 화면 · 누르는 순간 · 지도 탭 기다림');

// 42) v351 — 머리의 html2canvas CDN 줄 없음(첫 로딩 가볍게 · v339 미리 만들기가 「직접 부른 도구」로 동작). 필요할 때 ensureHtml2canvas → /vendor.
ok(!/<script[^>]+html2canvas[^>]*><\/script>/.test(html) && /return load\('\/vendor\/html2canvas\.min\.js'\)/.test(html), 'v351 첫 로딩에 그림 도구 없음 · 필요할 때 자체 사본');

// 43) v352 — 첫 화면 한 장: 큰 제목 하나 · 문장 하나 · 시작 버튼 하나(두 번째 제목·설명, 기능 소개 2칸 없음).
{
  // v422 — 접힌 「계산 방법 · 자주 묻는 질문」(details.faq422) 안은 첫 화면에 보이지 않으므로 빼고 센다. 접힘(open 없음)은 v422 잠금이 지킨다.
  const w = html.slice(html.indexOf('<section id="welcome232"'), html.indexOf('</section>', html.indexOf('<section id="welcome232"'))).replace(/<details class="faq422" id="faq422">[\s\S]*?<\/details>/, '');
  ok(w.length > 0 && !/welcome232-(next|features)/.test(w) && !/<h2\b/.test(w) && (w.match(/<h1\b/g)||[]).length===1 && w.includes('id="welcomeStart232"') && w.includes('실거래') && w.includes('href="/articles"'),
     'v352 첫 화면 — 제목 1 · 버튼 1 · 기능 소개 칸 없음 · 글 링크 유지');
}

// 44) v353 — 첫 입력 2단계(감싸서 이음) · 숫자 칸은 키보드 「다음」에서만 넘김(입력 도중 시간으로 넘기지 않음).
{
  const s353 = (html.match(/<script id="v353-steps">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(s353.length > 0 && /renderAnswered=function\(\)\{ var r=origRender\.apply/.test(s353) && /syncCta=function\(\)\{ var r=origSync\.apply/.test(s353)
     && /#crows\[data-stage353="1"\]>\.s353-b\{display:none!important\}/.test(html) && /\}, true\);/.test(s353)
     && !/addEventListener\('input'/.test(s353) && !/\.click\(\);\s*\}\s*,\s*[1-9]\d{3,}/.test(s353),
     'v353 2단계 — renderAnswered·syncCta 감쌈 · 숫자 칸 입력 이벤트로 넘기지 않음');
}

// 45) v354 — 결과 홈 나누기: 25개 구 카드는 실거래 탭으로(마크업은 그대로 · 실행할 때 옮김) · 탭 이름 「실거래」 · 홈 실거래 비교는 한 줄(대표 거래 감춤).
{
  const s354 = (html.match(/<script id="v354-split">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/if\(head\) head\.after\(reach\)/.test(s354) && /tab\.textContent='실거래'/.test(s354) && /#viewAnswer>#easyMarket #heroDeals\{display:block!important;order:1!important/.test(html) /* v408 — 홈 대표 거래 감춤 → 보임(오너 시안 ④ 승인). 옛 조건: v354 덩어리의 display:none */
     && /#viewDeals>#reach328\{margin:0 0 16px;padding:16px;/.test(html) && !/fetch\(/.test(s354),
     'v354·v408 홈 나누기 — 25개 구 카드 실거래 탭으로 · 탭 이름 · 홈 대표 거래는 v408부터 보임 · 조회 추가 없음');
}

// 46) v355 — 숫자 칸 「다음」 버튼(아이폰 숫자 키패드에 「다음」·Enter 가 없음): 터치 화면에서만 · 누르는 동안 입력 칸 포커스 유지 · 시간으로 넘기지 않음.
{
  const s355 = (html.match(/<script id="v355-kbnext">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/matchMedia\('\(pointer: coarse\)'\)/.test(s355) && /btn\.addEventListener\('pointerdown', function\(e\)\{ e\.preventDefault\(\); \}\)/.test(s355) && /visualViewport/.test(s355)
     && !/setInterval|addEventListener\('input', function\(e\)\{[^}]*focus\(/.test(s355),
     'v355 숫자 칸 「다음」 버튼 — 터치 화면만 · 포커스 유지 · 키보드 따라 올라감 · 입력 중 자동 이동 없음');
}

// 47) v369 — 홈 머리 「월 상환액 N · 세전 소득의 N%」 줄(v356) 뺌: 바로 아래 ③ 카드와 같은 숫자 두 번(오너 2026-11-20 「어수선」 → 같은 숫자는 한 곳).
ok(!/id="v356-hero-monthly"/.test(html) && !/heroMonthly356/.test(html), 'v369 머리 월 상환액 줄 없음(③ 카드에만)');

// 48) v357 — 실거래 탭 [내 지역 | 서울 25개 구]: 「서울 25개 구」를 누를 때만 조회(조회 버튼을 대신 누름 · 새 조회 경로 없음).
{
  const s357 = (html.match(/<script id="v357-deal-seg">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/if\(go && !go\.hidden && !go\.disabled\) go\.click\(\);/.test(s357) && !/fetch\(|apt-reach|apt-price/.test(s357) && /seg\.hidden=!!reach\.hidden/.test(s357),
     'v357 전환 — 누를 때만 조회(#reach328Go 대신 누름) · 조회 코드 없음 · 25개 구 카드가 숨으면 숨김');
}

// 49) v358 — 홈 자금 흐름 그림: 그려진 값만 옮김(계산 · 정책값 없음) · 옛 덩어리(총 필요 금액 줄 · 현금/대출 막대)는 감춤.
{
  const s358 = (html.match(/<script id="v358-flow">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/'easyCash','easyLoan','easyCashPct','easyLoanPct','heroAmount','easyPrice','easyCost'/.test(s358) && !/monthlyPaymentCalc|computeLoan|solveMaxPrice|LASTVIEW|POLICY|DSR_RATIO/.test(s358)
     && /#fundingOverview \.budget-summary,html body\.yk208 #app #easyBalance>\.ratio\{display:none!important\}/.test(html) && /\$\('easyCostOpen'\); if\(b\) b\.click\(\);/.test(s358),
     'v358 자금 흐름 — 화면 값만 옮김 · 계산 함수 · 정책값 없음 · 부대비용은 원래 버튼으로');
}

// 50) v359 — 글자 · 여백: :root 스케일 변수만 씀(15px · 18px 같은 스케일 밖 값 없음) · 320px 도움말 10px 규칙을 덮음.
{
  const c359 = (html.match(/<style id="v359-type">[\s\S]*?<\/style>/) || [])[0] || '';
  const raw = (c359.replace(/\/\*[\s\S]*?\*\//g,'').match(/font-size:\s*(\d+)px/g) || []).map(x=>+x.match(/\d+/)[0]);
  ok(c359.length>0 && /--t6/.test(c359) && raw.every(n=>n===16) && /@media\(max-width:360px\)\{[^}]*inline-help\{font-size:var\(--t7\)!important\}/.test(c359),
     'v359 글자 — 스케일 변수만(SVG 막대 숫자 16 단위 하나만 예외 — 화면 약 13.6px) · 320px 도움말도 13px', JSON.stringify(raw));
}

// 51) v360 — 카드 속 카드 한 겹(비교표 · 거래 상세 「거래가 흐름」) · 비교 글자 13px 이상 · 비교 금액 한 줄(v259 두 줄 규칙을 풂).
{
  const c360 = (html.match(/<style id="v360-one-layer">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/\.v253-compare-scroll>table\{border:0!important/.test(c360) && /\.dealbox \.trend,[^{]*\{border:0!important;border-top:1px solid var\(--yk-line\)!important;border-radius:0!important/.test(c360)
     && /\[data-cols\] tr\.cmp-hero td>\.cmp-money234 \.cmp-money-part234\{display:inline-block!important\}/.test(c360) && /:is\(#viewCompare,#viewDeals\) :is\(\.tr-legend span/.test(c360),
     'v360 한 겹 — 비교표 · 거래가 흐름 테두리 하나 · 비교 금액 한 줄 · 거래가 흐름 그래프 글자(비교 · 거래 상세 공통)');
}

// 52) v361 — 넓은 화면(960px 이상)만: 홈 「더 알아보기」 오른쪽 칸 · 실거래 목록 2열 · 전환 버튼 최대 폭. 매수 지역 시트 여백은 v330 때문에 그대로.
{
  const c361 = (html.match(/<style id="v361-wide-balance">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/@media\(min-width:960px\)\{/.test(c361) && /#viewAnswer>#viewNext\{grid-column:2!important;grid-row:4!important/.test(c361) && /#dealList\{display:grid!important;grid-template-columns:minmax\(0,1fr\) minmax\(0,1fr\)/.test(c361) && !/#qSheet#qSheet/.test(c361.replace(/\/\*[\s\S]*?\*\//g,'')),
     'v361 넓은 화면 균형 — 960px 이상만 · 매수 지역 시트 여백 그대로');
}

// 53) v362 — 그림은 화면 숫자로 식이 맞을 때만(대출 한도 · 현금 여유) · 숫자를 새로 계산하지 않음.
{
  const s362 = (html.match(/<script id="v362-figures">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/B-R!==A\) return;/.test(s362) && /sum!==total\) return;/.test(s362) && !/calcCosts|dealAfford\(|monthlyPaymentCalc|POLICY|LASTVIEW/.test(s362),
     'v362 그림 — 식이 맞을 때만 그림 · 계산 함수 · 정책값 안 씀');
}

// 54) v363 — 홈 ④ 미니 분포는 실거래 분포를 복제(새 그림 · 새 계산 없음).
{
  const s363 = (html.match(/<script id="v363-mini-dist">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/strip\.cloneNode\(true\)/.test(s363) && /aria-hidden','true'/.test(s363) && !/distributionModel|calcCosts|POLICY|LASTVIEW|<circle/.test(s363),
     'v363 미니 분포 — 실거래 분포 복제 · 꾸밈(낭독 제외) · 새 계산 없음');
}

// 55) v364 — 360px 이하에서만 25개 구 지도 위치를 풀어 5열.
{
  const c364 = (html.match(/<style id="v364-reach-narrow">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/@media\(max-width:360px\)\{/.test(c364) && /repeat\(5,minmax\(0,1fr\)\)!important/.test(c364) && /grid-column:auto!important;grid-row:auto!important/.test(c364),
     'v364 25개 구 — 360px 이하만 5열(지도 위치 풂)');
}

// 56) v365 — 시트: 매수 지역 버튼 줄 바깥 폭 = 시트 여백(18px) · 「기준/비교」 꼬리표는 칸 위 배지(칸 크기 그대로) · 부대비용 금액 상자 누르면 입력칸.
{
  const c365 = (html.match(/<style id="v365-sheets">[\s\S]*?<\/style>/) || [])[0] || '';
  const s365 = (html.match(/<script id="v365-sheets">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/:has\(#regionSearchInput\) \.sheet-actions\{margin-left:-18px!important;margin-right:-18px!important\}/.test(c365) && /\.tag330\{position:absolute;top:-9px/.test(c365) && /closest\('\.costrow \.amt'\)/.test(s365),
     'v365 시트 — 매수 지역 버튼 줄 · 꼬리표 배지 · 부대비용 금액 상자');
}

// 57) v366 — 실거래 머리 표: 앱이 쓰는 값만(dealBudgetFor · #dealBudget) · 값이 하나라도 없으면 원래 문장.
{
  const s366 = (html.match(/<script id="v366-deal-head">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/dealBudgetFor\(x\.lawd\)/.test(s366) && /getElementById\('dealBudget'\)/.test(s366) && /if\(!okAll \|\| !rows\.length\) return;/.test(s366) && !/solveMaxPrice|POLICY|LASTVIEW/.test(s366),
     'v366 실거래 머리 표 — 앱이 쓰는 값만 · 값이 없으면 원래 문장');
}
// 58) v367 — 키보드 「다음」 줄에 숫자 칸이 가리지 않게: 키보드(visualViewport) 높이 · 「다음」 줄 높이 · 상단 바 높이를 재서 칸 묶음 전체를 보이게.
{
  const s367 = (html.match(/<script id="v367-kb-reveal">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/visualViewport/.test(s367) && /getElementById\('kbNext355'\)/.test(s367) && /closest\('\.inline-money'\)/.test(s367) && /barH/.test(s367) && /main-income/.test(s367) && !/scrollIntoView\(\)/.test(s367),
     'v367 숫자 칸 묶음(이름 · 칸 · 읽기 · 도움말)을 키보드 + 「다음」 줄 위로 올림(visualViewport 기준)');
}
// 59) v369 — 모양 줄이기: 카드 머리 한 규칙 · 실거래 탭 점 그림 감춤(홈 ④로) · 입력 2단계 요약 줄 대신 「내 조건」과 같은 두 줄 · 숫자 칸 한 줄.
{
  const c369 = (html.match(/<style id="v369-smooth">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/#dealDistribution>\.dd-strip/.test(c369) && /#stepSum353\{display:none!important\}/.test(c369) && /\.s353-a\.crow\{display:flex!important\}/.test(c369)
     && /\.inline-money\{grid-template-columns:minmax\(0,1fr\) 136px!important/.test(c369) && /\.f-step,#payTile>\.ans-k,#easyMarket>\.m358,#more341>h2/.test(c369)
     && !/font-size:(15|18)px|\.5px/.test(c369),
     'v369 규칙 — 카드 머리 한 모양 · 실거래 탭 점 그림 감춤 · 입력 요약 줄 대신 두 줄 · 숫자 칸 한 줄 · 스케일 밖 글자 없음');
}
// 60) v370 — 「다음」 줄 자리를 창 스크롤에도 다시 셈 · 맞춤 전에 줄 자리부터 · 숫자 칸 폭 · 7자리 글자 · 탭 막대 감춤
{
  const s355 = (html.match(/<script id="v355-kbnext">[\s\S]*?<\/script>/) || [])[0] || '';
  const s367 = (html.match(/<script id="v367-kb-reveal">[\s\S]*?<\/script>/) || [])[0] || '';
  const c370 = (html.match(/<style id="v370-money-field">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/window\.addEventListener\('scroll', place/.test(s355) && /__yk355\.place\(\)/.test(s367) && /kbPad370/.test(s367) && /160px!important/.test(c370) && /#kbNext355:not\(\[hidden\]\)\) #v208Nav\{display:none!important\}/.test(c370),
     'v370 「다음」 줄 자리 다시 셈(창 스크롤) · 숫자 칸 160px · 탭 막대 감춤 · 아래 여유 칸');
}
// 61) v372 — 「더 알아보기」 안 줄 모양 한 벌(오른쪽 표시 · 펼친 내용 왼쪽 · 펼친 아래 여백)
{
  const c372 = (html.match(/<style id="v372-more-rows">[\s\S]*?<\/style>/) || [])[0] || '';
  const s372 = (html.match(/<script id="v372-more-rows">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/\.external-links>a\.mini\{padding:0!important;border-top:0!important\}/.test(c372) && /#restartBtn::after\{content:''!important/.test(c372) && /\.arw\{[^}]*font-size:0!important[^}]*data:image\/svg\+xml/.test(c372)
     && /aria-hidden', 'true'/.test(s372) && !/\.5px|font-size:(?!0!)\d/.test(c372),
     'v372 규칙 — 외부 링크 들여쓰기 · 줄 선 뺌 · 「↗」 글자 → 그림(읽기 도구 감춤) · 다시 계산 줄 끝 표시 · 0.5px · 새 글자 크기 없음');
}
// 62) v373 — 「✓」(U+2713) 글자 → 그림: 실거래 지역 칩 · 입력 시트 지역 칩 · 「기존 대출 없음」 꼬리표
{
  const c373 = (html.match(/<style id="v373-check">[\s\S]*?<\/style>/) || [])[0] || '';
  const tail = html.slice(html.indexOf('<style id="v373-check">'));
  ok(/\.deal-region-chips \.chip\.is-on::before,[^{]*\.input-region-grid \.chip\.is-on::before\{content:''!important/.test(c373) && /margin:0 4px 0 0!important/.test(c373) && /mask:url\("data:image\/svg\+xml/.test(c373)
     && /\.debt-none\.is-on::after\{content:'선택됨'!important/.test(c373) && !/✓/.test(tail.replace(/\/\*[\s\S]*?\*\//g,'')) && !/\.5px/.test(c373),
     'v373 규칙 — 「✓」 세 자리 그림(칩 14px · 4px 띄움 · 꼬리표 「선택됨」) · 블록 안에 「✓」 글자 없음');
}
// 63) v374 — 빼기 기호 「−」(U+2212) 조각 「YK Minus」: 계산기 + 안내 페이지 15개에 같은 @font-face · Pretendard 앞 · 글꼴 파일 · OFL 문서
{
  const FACE374 = "@font-face{font-family:'YK Minus';font-style:normal;font-display:swap;font-weight:45 920;src:url(fonts/pretendard/YKMinus.woff2) format('woff2-variations'),url(fonts/pretendard/YKMinus.woff2) format('woff2');unicode-range:U+2212}";
  const pages374 = 'about articles budget-examples buying-costs couple-income dsr-income-table existing-debt guide loan-limit price-band-cap privacy rate-type regulated-area room-deduction switch-home newlywed-first-home first-job-budget cash-rich-low-income rate-change-budget switch-home-timing couple-credit-case seoul-apt-deals-202610'.split(' ');
  const blk = t => (t.match(/<style id="v374-minus">[\s\S]*?<\/style>/) || [])[0] || '';
  const bad374 = pages374.filter(pg => { const b = blk(fs.readFileSync(path.join(ROOT, pg + '.html'), 'utf8')); return !b.includes(FACE374) || !/html body\{font-family:'YK Minus','Pretendard Variable',/.test(b); });
  const ib = blk(html);
  const woff = fs.existsSync(path.join(ROOT, 'fonts/pretendard/YKMinus.woff2')) ? fs.readFileSync(path.join(ROOT, 'fonts/pretendard/YKMinus.woff2')) : Buffer.alloc(0);
  const ofl = fs.existsSync(path.join(ROOT, 'fonts/pretendard/YKMinus-OFL.txt')) ? fs.readFileSync(path.join(ROOT, 'fonts/pretendard/YKMinus-OFL.txt'), 'utf8') : '';
  ok(ib.includes(FACE374) && /body,button,input,select\{font-family:'YK Minus','Pretendard Variable','Pretendard',/.test(ib) && !bad374.length
     && woff.length > 1000 && woff.length < 12000 && woff.slice(0, 4).toString('latin1') === 'wOF2'
     && /SIL Open Font License, Version 1\.1/.test(ofl) && /Reserved Font Name Pretendard/.test(ofl),
     'v374 「YK Minus」 — 계산기 · 안내 페이지 15개 같은 @font-face(U+2212만) · 글꼴 순서 Pretendard 앞 · woff2 12KB 미만 · OFL 문서', bad374.join(','));
}
// 64) v375 — 「다음」 줄은 키보드가 있을 때만(방금 그 칸 묶음 · 줄을 누른 초점 또는 보이는 영역이 150px 넘게 짧을 때)
{
  const s375 = (html.match(/<script id="v375-kb-gate">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/addEventListener\('pointerdown', function\(e\)\{ lastT=Date\.now\(\); lastEl=e\.target; \}, true\)/.test(s375) && /Date\.now\(\)-lastT > 1000/.test(s375) && /> 150/.test(s375)
     && /closest\('\.inline-money'\)/.test(s375) && /visualViewport\.addEventListener\('resize'/.test(s375) && /matchMedia\('\(pointer: coarse\)'\)/.test(s375) && /__yk355\.place\(\)/.test(s375)
     && html.indexOf('<script id="v375-kb-gate">') > html.indexOf("bar.id='kbNext355'"),
     'v375 규칙 — 누른 초점(1초 · 칸 묶음 · 줄) 또는 키보드(보이는 영역 150px 넘게 짧음)일 때만 「다음」 줄 · 터치 화면만 · v355 뒤에 붙음');
}
// 65) v376 — 거래 분포 점: 규칙이 다른 인근 지역 점은 테두리만(감싸서 잇기 · 엔진 밖 · 점 개수가 다르면 손대지 않음)
{
  const s376 = (html.match(/<script id="v376-other-dots">[\s\S]*?<\/script>/) || [])[0] || '';
  const c376 = (html.match(/<style id="v376-other-dots">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/distributionDots=function\(\)/.test(s376) && /renderDealDistribution=function\(\)/.test(s376) && /!sameRules\(lawd\)/.test(s376) && /cs\.length!==last\.length\) return/.test(s376)
     && /setAttribute\('r', '3'\)/.test(s376) && /setAttribute\('stroke-width', '2'\)/.test(s376) && /그 지역 예상 집값 기준으로 색을 칠했어요/.test(s376)
     && /font-size:var\(--t7\)/.test(c376) && !/\.5px/.test(c376) && html.indexOf('<script id="v376-other-dots">') > html.indexOf('function renderDealDistribution('),
     'v376 규칙 — distributionDots · renderDealDistribution 감싸기 · 규칙 다른 지역(sameRules) 점만 테두리 · 개수 다르면 그대로 · 설명 문구 · 스케일 글자');
}
// 66) v377 — 글자 크기 · 굵기를 :root 스케일 토큰으로(리터럴 px · 550 · 650 없음 · v254/v261보다 센 선택자)
{
  const c377 = (html.match(/<style id="v377-type-scale">[\s\S]*?<\/style>/) || [])[0] || '';
  const body = c377.replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.deal>\.nm,[^{]*\{font-size:var\(--t5\)!important;font-weight:var\(--w-key\)!important\}/.test(body) && /\.deal>\.amt,[^{]*\{font-size:var\(--t3\)!important;font-weight:700!important\}/.test(body)
     && /\.dd-insight b\{font-size:var\(--t2\)!important\}/.test(body) && /#cmpBody h2\{font-size:var\(--t3\)!important\}/.test(body) && /#app#app/.test(body)
     && !/font-size:\d/.test(body) && !/font-weight:(550|650)/.test(body) && !/\.5px/.test(body),
     'v377 규칙 — 목록 · 거래 비율 · 비교 탭 크기와 굵기를 스케일 토큰으로 · 리터럴 크기 · 550 · 650 없음');
}
// 67) v378 — 모서리는 --r-s · --r-m · --r-l 토큰만(리터럴 px 없음) · 입력 묶음은 위/아래 모서리만 · 주 파랑 #2458FF 하나
{
  const c378 = (html.match(/<style id="v378-corners-blue">[\s\S]*?<\/style>/) || [])[0] || '';
  const body = c378.replace(/\/\*[\s\S]*?\*\//g, '');
  const radii = body.match(/border-radius:[^;}]*/g) || [];
  ok(radii.length >= 18 && radii.every(r => /^border-radius:(var\(--r-[slm]\)|0)( (var\(--r-[slm]\)|0))*!important$/.test(r))
     && /\.crow\[data-mode="region"\]\{border-radius:var\(--r-l\) var\(--r-l\) 0 0!important\}/.test(body) && /\.crow\[data-mode="debt"\]\{border-radius:0 0 var\(--r-l\) var\(--r-l\)!important\}/.test(body)
     && /#stepNext353:not\(:disabled\):not\(:hover\),[^{]*#qClose:not\(:disabled\):not\(:hover\),[^{]*\.v208-primary:not\(:disabled\):not\(:hover\)\{background:#2458FF\}/.test(body) && /\.v208-primary\{border-color:#2458FF\}/.test(body) && /\.report-top\{background:#2458FF!important\}/.test(body) && !/1F5BFF/i.test(body) && !/\.5px/.test(body),
     'v378 규칙 — 모서리 토큰만 · 입력 묶음 위/아래 · 「다음」 · 시트 「적용」 · 「단지 찾아보기」 · 공유 이미지 머리 #2458FF');
}

// 68) v379 — 회색 선 2종: 선 #D6DFEC · 입력/선택지 #A4AFC3. 색 선언은 이 둘과 주 파랑 #2458FF뿐 · 고른/누른 상태는 :not(...)로 비켜 감
{
  const c379 = (html.match(/<style id="v379-lines">[\s\S]*?<\/style>/) || [])[0] || '';
  const body = c379.replace(/\/\*[\s\S]*?\*\//g, '');
  const cols = [...new Set((body.match(/#[0-9A-Fa-f]{6}\b/g) || []).map(c => c.toUpperCase()))].filter(c => !/^#(APP|QSHEET)/i.test(c));
  const decls = body.match(/\{[^}]*\}/g) || [];
  ok(c379 && decls.length >= 6 && decls.every(d => /^\{(border(-(top|bottom))?-color|background-color):#(D6DFEC|A4AFC3|2458FF)!important\}$/.test(d))
     && /#dealChips \.chip:not\(\.is-on\):not\(\[aria-pressed="true"\]\):not\(\[aria-expanded="true"\]\):not\(:hover\)/.test(body)
     && /#condPreview#condPreview\{background-color:#2458FF!important\}/.test(body) && /#cmpReportCard#cmpReportCard/.test(body)
     && !/\.5px/.test(body) && !/1F5BFF/i.test(body),
     'v379 규칙 — 선 색 선언은 #D6DFEC · #A4AFC3(+주 파랑 #2458FF)뿐 · 칩은 고른/누른 상태를 비켜 감 · 조건 미리보기 #2458FF', JSON.stringify(decls.filter(d => !/^\{(border(-(top|bottom))?-color|background-color):#(D6DFEC|A4AFC3|2458FF)!important\}$/.test(d)).slice(0,5)));
}
// 69) v380 — ④ 작은 그래프 점 → 12칸 막대(셈이 distributionModel과 다르면 그대로) · ③ 「세전 소득의 N%」 옆 원 숨김
{
  const s380 = (html.match(/<script id="v380-bars">[\s\S]*?<\/script>/) || [])[0] || '';
  const c380 = (html.match(/<style id="v380-bars">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/renderDealDistribution=function\(priceMan\)/.test(s380) && /distributionModel\(DEAL\.items\|\|\[\], budget, pass\)/.test(s380)
     && /cat\[i\]\.mu\+cat\[i\]\.ou!==model\.bins\[i\]\.under \|\| cat\[i\]\.mo\+cat\[i\]\.oo!==model\.bins\[i\]\.over\) return/.test(s380)
     && /Math\.min\(11, Math\.floor\(\(x\.amountMan-model\.lo\)\/\(model\.hi-model\.lo\)\*12\)\)/.test(s380) && !/POLICY|calcCosts|solveMaxPrice/.test(s380)
     && /테두리 막대는 대출 규칙이 다른 /.test(s380) && /#payTile \.v288-ring\{display:none!important\}/.test(c380) && !/\.5px/.test(c380),
     'v380 규칙 — 막대는 distributionModel과 같은 칸 나누기 · 칸마다 셈이 같을 때만 그림 · 정책 값 안 씀 · 설명 문구 · ③ 원 숨김');
}
// 70) v381 — 작은 정리: 주택 보유 시트 「적용」은 1주택 이상일 때만 · ≤360px 「이미지 저장」 그림 · 그림 꺾쇠 2px · 지역 그림 한 벌
{
  const c381 = (html.match(/<style id="v381-tidy">[\s\S]*?<\/style>/) || [])[0] || '';
  const s381 = (html.match(/<script id="v381-tidy">[\s\S]*?<\/script>/) || [])[0] || '';
  const body = c381.replace(/\/\*[\s\S]*?\*\//g, '');
  const icons = ['seoul','metro','other'].map(g => (body.match(new RegExp('\\[data-group="'+g+'"\\]::before\\{background-image:url\\("([^"]+)"\\)')) || [])[1] || '');
  const oneSet = icons.every(u => /%3Crect x='2\.9' y='2\.9' width='18\.2' height='18\.2' rx='4\.5'/.test(u) && /r='7'/.test(u) && /r='2\.8'/.test(u) && /stroke-width='1\.8'/.test(u));
  ok(/#qSheet#qSheet\.house-noapply381 \.sheet-actions\{display:none!important\}/.test(body) && /m==='house' && S\.houseStatus!=='multi'/.test(s381)
     && /@media \(max-width:360px\)\{[\s\S]*#outSave \.arw\{display:flex!important\}/.test(body)
     && /#marketOpen \.chev-r\{[^}]*border-right:2px solid currentColor/.test(body) && /\.f-v::after\{content:""!important[^}]*border-right:2px solid #5F6B7D/.test(body)
     && /#savedHomesOpen233>span\[aria-hidden="true"\]\{[^}]*font-size:0!important[^}]*border-right:2px solid currentColor/.test(body)
     && oneSet && !/\.5px|1\.5px/.test(body),
     'v381 규칙 — 주택 시트 「적용」 1주택 이상만 · ≤360 저장 그림 · 꺾쇠 2px 그림 · 지역 그림 한 도식 · 0.5px 없음', JSON.stringify(icons.map(u=>u.length)));
}
// 71) v382 — 안내 페이지 「연 소득별 한도표」: 3열(연 소득 · 수도권 · 지방) 10줄 + 「한도 / 월 상환액」 전환(라디오 + CSS) · 숫자는 v381과 같음
{
  const pg = read('dsr-income-table.html');
  const sec = (pg.match(/<section id="table">[\s\S]*?<\/section>/) || [])[0] || '';
  const rows = [...sec.matchAll(/<tr><th scope="row">([^<]+)<\/th><td class="num c-lim">([^<]+)<\/td><td class="num c-pay">([^<]+)<\/td><td class="num c-lim">([^<]+)<\/td><td class="num c-pay">([^<]+)<\/td><\/tr>/g)].map(m => m.slice(1).join('|'));
  const want = ['3,000만원|1억 3,100만원|74만원|1억 6,400만원|93만원','4,000만원|1억 7,500만원|99만원|2억 1,800만원|123만원','5,000만원|2억 1,800만원|123만원|2억 7,300만원|154만원','6,000만원|2억 6,200만원|148만원|3억 2,800만원|185만원','7,000만원|3억 600만원|172만원|3억 8,200만원|216만원','8,000만원|3억 5,000만원|197만원|4억 3,700만원|246만원','9,000만원|3억 9,300만원|222만원|4억 9,200만원|277만원','1억원|4억 3,700만원|246만원|5억 4,700만원|308만원','1억 2,000만원|5억 2,500만원|295만원|6억 5,600만원|369만원','1억 5,000만원|6억 5,600만원|369만원|8억 2,000만원|461만원'];
  const css = (pg.match(/<style id="v382-income-table">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(JSON.stringify(rows) === JSON.stringify(want) && !/class="stack/.test(sec)
     && /<input class="t382-r" type="radio" name="t382" id="t382-lim" checked><input class="t382-r" type="radio" name="t382" id="t382-pay">/.test(sec) && /<label for="t382-lim">한도<\/label><label for="t382-pay">월 상환액<\/label>/.test(sec)
     && /\.t382 \.c-pay\{display:none\}/.test(css) && /#t382-pay:checked~\.scroll \.c-lim\{display:none\}/.test(css) && !/<script/.test(sec) && !/\.5px|font-size:15px/.test(css),
     'v382 한도표 — 10줄 숫자 그대로 · 3열 + 한도/월 상환액 전환(라디오 · 자바스크립트 없음) · 처음엔 한도', JSON.stringify(rows.slice(0,2)));
}
// 72) v383 — 시트 안 글자 크기를 스케일 변수로(제목 --t3 · 단위/버튼 --t5 · 지역 칩 --t6 · 대출 칸 --t3/--t1 · 부대비용 --t2/--t5) · 숫자 px 없음
{
  const c383 = ((html.match(/<style id="v383-sheet-type">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const decls = c383.match(/\{[^}]*\}/g) || [];
  ok(decls.length === 8 && decls.every(d => /^\{font-size:var\(--t[1-6]\)!important\}$/.test(d)) && /#qSheetTitle\{font-size:var\(--t3\)/.test(c383) && /#inDebt\{font-size:var\(--t1\)/.test(c383)
     && /#regionPane \.taggrid \.chip>span\{font-size:var\(--t6\)/.test(c383) && /#costImpactTotal\{font-size:var\(--t2\)/.test(c383),
     'v383 규칙 — 시트 글자 8묶음이 모두 스케일 변수(--t1~--t6) · 숫자 px 없음', JSON.stringify(decls));
}
// 73) v384 — 아이콘 선 굵기 한 벌: 그림 선 1.8px(크기별 viewBox 값) · 문서 안 SVG는 non-scaling 1.8px · 테두리 꺾쇠 2px
{
  const c384 = (html.match(/<style id="v384-icon-stroke">[\s\S]*?<\/style>/) || [])[0] || '';
  const body = c384.replace(/\/\*[\s\S]*?\*\//g, '');
  const sw = [...body.matchAll(/stroke-width='([\d.]+)'/g)].map(m => m[1]);
  ok(sw.length >= 12 && sw.every(v => ['2.4','2.7','3.1','3.6'].includes(v)) && sw.filter(v => v === '2.4').length === 7
     && /vector-effect:non-scaling-stroke;stroke-width:1\.8px!important/.test(body) && /#v208Nav button svg/.test(body) && /\.minigrid \.action-icon/.test(body)
     && /\{border-width:2px!important\}/.test(body) && /\.crows \.crow \.v \.chev/.test(body) && !/\.5px/.test(body),
     'v384 규칙 — 18px 그림 2.4 · 16px 2.7 · 14px 체크 3.1 · 12px 체크 3.6(모두 화면 1.8px) · 문서 안 SVG 1.8px · 꺾쇠 2px', JSON.stringify(sw));
}
// 74) v385 — 「표시」 단계 --t0(36px): 큰 숫자(결과 집값 · 금액 입력칸 · ③ 월 상환액)와 넓은 화면 큰 제목은 --t0 · 좁은 화면 큰 제목은 --t1 · 집값 「만원」 --t2
{
  const c385 = ((html.match(/<style id="v385-display">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const fz = [...c385.matchAll(/font-size:([^;}!]+)/g)].map(m => m[1].trim());
  ok(/--d1:64px; --t0:36px; --t1:30px; --t2:26px;/.test(html) && fz.length === 7 && fz.every(v => /^var\(--t[012]\)$/.test(v)) && fz.filter(v => v === 'var(--t0)').length === 4 && /#welcomeTitle232\{font-size:var\(--t1\)!important\}/.test(c385) && /\[data-v208-tab="entry"\] \.funnel \.cond-lead\{font-size:var\(--t2\)!important\}/.test(c385)
     && /#fundingOverview #easyPrice\{font-size:var\(--t0\)!important\}/.test(c385) && /#payTile #tileMonthly\{font-size:var\(--t0\)!important\}/.test(c385)
     && /\.single-money-field input\{font-size:var\(--t0\)!important\}/.test(c385) && /\.rhead #easyPrice \.money-unit\{font-size:var\(--t2\)!important\}/.test(c385)
     && /@media\(min-width:960px\)\{[^{]*#welcomeTitle232,[^{]*\[data-v208-tab="entry"\] \.funnel \.cond-lead\{font-size:var\(--t0\)!important\}\}/.test(c385)
     && !/\d(\.\d+)?px/.test(c385.replace('min-width:960px', '')) && !/#reportCard/.test(c385),
     'v385 규칙 — 스케일 맨 위 「표시」 --t0 36px · 큰 숫자 3곳 · 넓은 화면 큰 제목 --t0 · 좁은 화면 첫 화면 --t1 · 입력 제목 --t2 · 「만원」 --t2 · 숫자 px 없음', JSON.stringify(fz));
  const h385 = ((html.match(/<style id="v385-hover-blue">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#stepNext353:not\(:disabled\):hover,[^{]*#qClose:not\(:disabled\):hover,[^{]*\.v208-primary:not\(:disabled\):hover\{background:var\(--v-blue-deep\)\}/.test(h385) && !/#[0-9A-Fa-f]{6}\b/.test(h385.replace(/#(app|qSheet|stepNext353|qClose)/g, '')),
     'v385 규칙 — 주 버튼(「다음」 · 「적용」 · 「단지 찾아보기」) 마우스 올림은 짙은 파랑 --v-blue-deep(옛 #1F5BFF 아님)');
}
// 75) v386 — 부대비용 시트 덜어내기: 금액 상자 4개 → 글자(밑줄 1px #A4AFC3 · 편집 중 #2458FF · 꺼진 항목 밑줄 없음) · 금액 --t5 · 기존 대출 나눠 입력은 그대로
{
  const c386 = ((html.match(/<style id="v386-cost-text">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^<style[^>]*>|<\/style>$/g, '');
  const sels = (c386.match(/(^|\})([^{}]+)\{/g) || []).map(x => x.replace(/^\}/, '').replace(/\{$/, '').trim());
  const fz = [...c386.matchAll(/font-size:([^;}!]+)/g)].map(m => m[1].trim());
  ok(sels.length >= 9 && sels.every(s => /^html:not\(#yk386\) body\.yk208 #whySheet #(costBox \.costrow|costItems \.line)/.test(s)) && !/debtParts|qSheet/.test(c386)
     && /\.costrow \.amt\{[^}]*background:none!important;border:0!important;border-bottom:1px solid #A4AFC3!important;border-radius:0!important;box-shadow:none!important\}/.test(c386)
     && /\.amt:focus-within\{border-bottom-color:#2458FF!important;box-shadow:0 1px 0 #2458FF!important\}/.test(c386) && /\.amt:has\(input:disabled\)\{border-bottom-color:transparent!important\}/.test(c386)
     && /\.amt::after\{content:'';position:absolute;[^}]*var\(--tap\)/.test(c386) && fz.length === 3 && fz.every(v => v === 'var(--t5)')
     && !/\.5px/.test(c386) && !/1F5BFF/i.test(c386) && (c386.match(/#[0-9A-F]{6}\b/gi) || []).every(c => ['#A4AFC3','#2458FF','#192332','#8490A1'].includes(c.toUpperCase())),
     'v386 규칙 — 부대비용 금액 상자 → 글자(밑줄 #A4AFC3 · 편집 #2458FF · 꺼짐 밑줄 없음) · 금액 · 「만원」 · 취득세 금액 --t5 · 누르는 높이 44 · 부대비용 시트에만', JSON.stringify({n:sels.length,fz}));
}
// 76) v387 — 기존 대출 시트 「대출별로 나눠 입력」 4칸: 상자 → 글자 + 밑줄(v386 방식) · 빈칸이면 「만원」도 회색 · 「만원」/밑줄 아래 눌러도 입력칸
{
  const c387 = ((html.match(/<style id="v387-debt-parts">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^<style[^>]*>|<\/style>$/g, '');
  const j387 = (html.match(/<script id="v387-debt-parts">[\s\S]*?<\/script>/) || [])[0] || '';
  const sels = (c387.match(/(^|\})([^{}]+)\{/g) || []).map(x => x.replace(/^\}/, '').replace(/\{$/, '').trim());
  const fz = [...c387.matchAll(/font-size:([^;}!]+)/g)].map(m => m[1].trim());
  ok(sels.length >= 8 && sels.every(s => /^html:not\(#yk387\) body\.yk208 #qSheet #debtParts \.costrow/.test(s)) && !/whySheet|#inDebt\b/.test(c387)
     && /\.costrow \.amt\{[^}]*background:none!important;border:0!important;border-bottom:1px solid #A4AFC3!important;border-radius:0!important;box-shadow:none!important/.test(c387)
     && /\.amt:focus-within\{border-bottom-color:#2458FF!important;box-shadow:0 1px 0 #2458FF!important;outline:none!important\}/.test(c387) && /input:focus-visible\{outline:none!important\}/.test(c387) && /\.amt:has\(input:placeholder-shown\) u\{color:#8490A1!important\}/.test(c387)
     && /\.amt::after\{content:'';position:absolute;[^}]*var\(--tap\)/.test(c387) && fz.length === 2 && fz.every(v => v === 'var(--t5)') && !/\.5px/.test(c387)
     && (c387.match(/#[0-9A-F]{6}\b/gi) || []).every(c => ['#A4AFC3','#2458FF','#192332','#8490A1'].includes(c.toUpperCase()))
     && /closest\('#debtParts \.costrow \.amt'\)/.test(j387) && /inp\.disabled \|\| inp\.readOnly/.test(j387) && !/amountMan|income|cash/.test(j387),
     'v387 규칙 — 나눠 입력 금액 상자 → 글자(밑줄 #A4AFC3 · 편집 #2458FF · 빈칸 「만원」 회색) · --t5 · 누르는 높이 44 · 「만원」 눌러도 입력칸 · 기존 대출 시트에만', JSON.stringify({n:sels.length,fz}));
}
// 77) v388 — 스케일 밖 남은 글자: 탭 제목 4개 · 실거래 예산 · 조건 탭 금액 → --t2 · 머리줄 「영끌계산기」 → --t3
{
  const c388 = ((html.match(/<style id="v388-scale-rest">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^<style[^>]*>|<\/style>$/g, '');
  const fz = [...c388.matchAll(/font-size:([^;}!]+)/g)].map(m => m[1].trim());
  ok(fz.join(',') === 'var(--t2),var(--t2),var(--t3)' && /\.v232-result-heading h2,[^{]*\.v283-page-head h2,[^{]*#cmpTitle,[^{]*\[data-v208-tab="conditions"\] \.funnel \.cond-lead\{/.test(c388)
     && /strong#dealBudget,[^{]*#condPreview \.cp-v\{/.test(c388) && /#homeBtn,[^{]*#barLabel\{font-size:var\(--t3\)/.test(c388) && !/\d+px/.test(c388) && !/#reportCard/.test(c388),
     'v388 규칙 — 탭 제목 4개 · 실거래 예산 · 조건 탭 금액 --t2 · 머리줄 「영끌계산기」 --t3 · 숫자 px 없음', JSON.stringify(fz));
}
// 78) v389 — 화면 문구에 지시형(「~세요 · ~십시오」) 없음(주석 · 계산 엔진 · 개발자 자가 점검 메시지 제외) · 「실거래 보기」 꺾쇠 앞 간격
{
  const pi = html.indexOf('const POLICY'), es = html.lastIndexOf('<script', pi), ee = html.indexOf('ENGINE END');
  const body = (html.slice(0, es) + html.slice(ee)).replace(/\/\*[\s\S]*?\*\//g, '').replace(/<!--[\s\S]*?-->/g, '').split('\n').filter(l => !/^\s*\/\//.test(l) && !/실행하세요/.test(l)).join('\n');
  const left = body.match(/[가-힣]+(세요|십시오)/g) || [];
  const c389 = ((html.match(/<style id="v389-chev">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(es > 0 && ee > es && left.length === 0 && /#marketOpen\{gap:var\(--sp-1\)!important\}/.test(c389)
     && html.includes("'매수 지역':'매수 지역을 고르지 않았어요.'") && html.includes('단지를 누르면 거래가와 필요 자금이 나와요.') && html.includes('<small>비우면 추정 금리로 계산</small>'),
     'v389 규칙 — 화면 문구 지시형 0개(사실형으로) · 「실거래 보기」 꺾쇠 앞 --sp-1', JSON.stringify(left.slice(0, 12)));
}
// 79) v390 — 계산기 화면 「선 대신 면」: 배경 #F1F4F8 · 카드/시트 테두리 없음 · 입력칸/칩/보조 단추는 면 · 포커스 파랑 2px 하나 · 하단 탭 그림자 · 큰 글자 자간 --ls-ttl · 구 누르면 카드 자리로 다시 맞춤
{
  const c390 = ((html.match(/<style id="v390-surface">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const j390 = (html.match(/<script id="v390-reach-scroll">[\s\S]*?<\/script>/) || [])[0] || '';
  const cols = [...new Set((c390.match(/#[0-9A-Fa-f]{6}\b/g) || []).map(c => c.toUpperCase()))];
  ok(/html:not\(#yk390\)\{background:#F1F4F8!important\}/.test(c390) && /#app#app\.app\{background:#F1F4F8!important\}/.test(c390)
     && /#crows>\.crow,[^{]*#fundingOverview,[^{]*#qSheet#qSheet,[^{]*#whySheet#whySheet\{border-color:transparent!important;box-shadow:none!important\}/.test(c390)
     && /\.inline-money-field:focus-within,[^{]*\.moneycard:focus-within,[^{]*\.region-search-field:focus-within\{box-shadow:inset 0 0 0 2px #2458FF!important;background:#FFFFFF!important\}/.test(c390)
     && /#v208Nav#v208Nav\{border-color:transparent!important;box-shadow:0 1px 3px rgba\(16,24,40,\.06\),0 8px 24px rgba\(16,24,40,\.10\)!important\}/.test(c390)
     && /#tileMonthly\{letter-spacing:var\(--ls-ttl\)!important\}/.test(c390) && !/font-size|border-radius|\.5px/.test(c390)
     && cols.every(c => ['#F1F4F8','#EEF1F5','#2458FF','#FFFFFF','#EDF2FF'].includes(c))
     && /addEventListener\('deals:ready', h\)/.test(j390) && /ct>=b && ct<=b\+40/.test(j390) && !/amountMan|income/.test(j390),
     'v390 규칙 — 배경 #F1F4F8 · 카드/시트 선 없음 · 입력/칩 면 · 포커스 한 겹 · 하단 탭 그림자 · 자간 --ls-ttl · 크기/모서리 그대로 · 구 누름 스크롤 다시 맞춤', JSON.stringify(cols));
}
// 80) v391 — 안내 페이지 15개: 같은 v391-article 블록이 </head> 바로 앞에 하나씩 · 흰 종이 · 소제목 카드 없음 · 본문 --t5 · 제목 스케일 · 강조 상자는 면 · 낱말 줄바꿈
{
  const PG = ['about','articles','budget-examples','buying-costs','couple-income','dsr-income-table','existing-debt','guide','loan-limit','price-band-cap','privacy','rate-type','regulated-area','room-deduction','newlywed-first-home','first-job-budget','cash-rich-low-income','rate-change-budget','switch-home-timing','couple-credit-case','seoul-apt-deals-202610','switch-home'];
  const blocks = PG.map(p => (read(p + '.html').match(/<style id="v391-article">[\s\S]*?<\/style>\n<\/head>/) || [''])[0]);
  const b0 = blocks[0]; const body = b0.replace(/\/\*[\s\S]*?\*\//g, '');
  const cols = [...new Set((body.match(/#[0-9A-Fa-f]{6}\b/g) || []).map(c => c.toUpperCase()))];
  const fz = [...body.matchAll(/font-size:([^;}!]+)/g)].map(m => m[1].trim());
  ok(b0 && blocks.every(b => b === b0) && PG.every(p => (read(p + '.html').match(/v391-article/g) || []).length === 1)
     && /:root\{--t0:36px;--t1:30px;--t2:26px;--t3:19px;--t4:17px;--t5:16px;--t6:14px;--t7:13px;--t8:12px;--ls-ttl:-\.03em\}/.test(body) && /@media\(max-width:400px\)\{:root\{--t1:28px;--t2:24px\}\}/.test(body)
     && /html body main section,html body \.app section\{background:transparent!important;border:0!important;border-radius:0!important;box-shadow:none!important;padding:0!important;margin:48px 0 0!important\}/.test(body)
     && /html body main p,html body main li,html body \.app p,html body \.app li\{font-size:var\(--t5\)!important;line-height:1\.75!important/.test(body)
     && /html body\{word-break:keep-all!important;overflow-wrap:anywhere!important\}/.test(body)
     && fz.every(v => /^var\(--t[0-8]\)$/.test(v)) && !/\.5px/.test(body)
     && cols.every(c => ['#FFFFFF','#192332','#4E5B6E','#2458FF','#6B7789','#F1F4F8','#F3F6FF','#1848D6','#F6F8FB','#EEF2F8','#354258','#E8EDF4','#EEF1F5'].includes(c)),
     'v391 규칙 — 안내 페이지 15개 같은 블록 · 흰 종이 · 소제목 카드 없음 · 본문 16 · 제목 스케일 · 강조 상자 면 · 낱말 줄바꿈', JSON.stringify({miss:PG.filter((p,k)=>blocks[k]!==b0),cols,fz}));
}
// 81) v392 — 결과 홈 ① 합계: 양옆 선 가운데 구분줄 → 「합계 ··· 금액」 한 행(위 옅은 나눔선) · ② 앞 간격 28
{
  const c392 = ((html.match(/<style id="v392-total-row">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.f-join\{display:block!important;margin:16px 0 28px!important;padding-top:12px!important;box-shadow:inset 0 1px 0 #EEF1F5!important/.test(c392)
     && /\.f-join::before,[^{]*\.f-join::after\{content:none!important;display:none!important\}/.test(c392)
     && /\.f-join>span\{display:flex!important;justify-content:space-between!important/.test(c392) && /\.f-total\{font-size:var\(--t5\)!important;font-weight:700!important/.test(c392)
     && !/\d+px;font-size|font-size:\d/.test(c392),
     'v392 규칙 — 합계 한 행(양옆 선 없음 · 위 #EEF1F5 · 금액 --t5 굵게) · ② 앞 28');
}
// 82) v393 — 꾸밈 덜기: 입력 행 아이콘 사각형 바탕 없음(그림 18px만) · 결과 카드 번호 원 바탕 없음(파란 숫자 --t5 · 칸 왼쪽)
{
  const c393 = ((html.match(/<style id="v393-less-deco">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#crows span\.k::before,[^{]*#crows label::before,[^{]*#noLoanT#noLoanT\.nl-t::before\{background-color:transparent!important;width:18px!important;height:18px!important;min-width:18px!important;border-radius:0!important;background-size:18px 18px!important/.test(c393)
     && /#flow358 \.f-step b,[^{]*#viewAnswer \.n358\{background:transparent!important;color:#2458FF!important;font-size:var\(--t5\)!important;font-weight:700!important;justify-content:flex-start!important;text-align:left!important\}/.test(c393),
     'v393 규칙 — 입력 행 아이콘 바탕 없음(18px) · 결과 카드 번호 원 없음(파란 숫자 16 · 칸 왼쪽)');
}
// 83) v394 — 오너 지적: 「기준」 꼬리표 테두리 · 금액 칸 숫자 세로 가운데 · 「15억원」 안내 줄 · 넓은 화면 머리 선(border-image) · 실거래 지도 카드 선
{
  const c394 = ((html.match(/<style id="v394-owner-fix">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.chip\.is-base330 \.tag330\{box-shadow:inset 0 0 0 1px #2458FF,0 0 0 2px #FFFFFF!important\}/.test(c394)
     && /#crows \.inline-money-field input\{height:100%!important/.test(c394) && /\.inline-money \.inline-echo\{margin-left:28px!important\}/.test(c394)
     && /#app#app \.appbar\{border-image:none!important\}/.test(c394)
     && /#dealMapRange button\{border-color:transparent!important;background:#F1F4F8!important/.test(c394) && /#dealMapLayer button\[aria-pressed="true"\]\{box-shadow:none!important/.test(c394),
     'v394 규칙 — 기준 꼬리표 테두리 · 금액 칸 높이 · 안내 28 · 머리 border-image 없음 · 지도 카드 칩 면');
}
// 84) v395 — 첫 화면 · 입력 화면 통일(오너 2026-11-27 시안 승인 → 「통일성」): 서울 25개 구 흰 타일 그림 · 시작 버튼 화살표 없음 · 칸 머리 번호 1 · 2 · 아이콘 없음 · 이름 위 값 아래
{
  const c395 = ((html.match(/<style id="v395-entry-unify">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const scene = (html.match(/<div class="welcome232-scene"[\s\S]*?<\/svg>/) || [''])[0];
  ok(c395.length > 0 && (scene.match(/<rect [^>]*width="40" height="40"/g) || []).length === 25 && (scene.match(/<text\b/g) || []).length === 1 && /내 예산<\/text>/.test(scene) && !/(종로|강남|동작|마포)/.test(scene)
     && html.includes('<button type="button" id="welcomeStart232">내 집 예산 알아보기</button>')
     && html.includes('<span aria-hidden="true">1</span>지역과 주택') && html.includes('<span aria-hidden="true">2</span>사용할 자금')
     && /#crows span\.k::before,[^{]*\{content:none!important;display:none!important\}/.test(c395)
     && /#crows>\.crow:not\(#stepSum353\)\{position:relative!important;display:flex!important;flex-direction:column!important/.test(c395)
     && /#crows \.inline-money-field input\{[^}]*font-size:var\(--t1\)!important/.test(c395) && !/\.5px/.test(c395),
     'v395 규칙 — 서울 25칸 그림(구 이름 없음 · 「내 예산」 하나) · 시작 버튼 화살표 없음 · 칸 머리 번호 1·2 · 입력 아이콘 없음 · 이름 위 값 아래 · 금액 --t1');
}
// 85) v396 — 실거래 탭 「보기 고르기」 단추 통일: 고름 = 파랑 글자 700 하나 · 붙은 단추 틀 #E4E8F1 하나 · 글자 14 · 모서리 스케일 · 필터 흰 면 · 분포 접기 줄 = 결과 접기 줄
{
  const c396 = ((html.match(/<style id="v396-pick-unify">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#seg357 button\[aria-pressed="true"\]\{color:#2458FF!important;font-weight:700!important\}/.test(c396)
     && /:is\(#sortSeg,\.sortseg,\.deal-switch\)\{background:#E4E8F1!important/.test(c396)
     && /button:is\(\.is-on,\[aria-pressed="true"\],\[aria-selected="true"\]\)\{background:#FFFFFF!important;color:#2458FF!important;font-weight:700!important\}/.test(c396)
     && /#dealMapRange button\{border-radius:var\(--r-s\)!important\}/.test(c396) && /#dealFilterBtn\{[^}]*background-color:#FFFFFF!important/.test(c396) && !/\.5px/.test(c396),
     'v396 규칙 — 고름 파랑 700 · 붙은 단추 틀 하나 · 고른 붙은 단추 흰 면 · ±칩 모서리 --r-s · 필터 흰 면');
}
// 86) v397 — 버튼 통일: 주 버튼(17 · 700 · 54 · --r-m · #2458FF) · 작은 파란 버튼(14 · 600 · 44 · --r-m) · 보조 버튼(먹색 · 14 · 600 · --r-m) · 꺼짐 회색 하나
{
  const c397 = ((html.match(/<style id="v397-button-unify">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#welcomeStart232,[^{]*#dock \.cta,[^{]*#qClose\{min-height:var\(--h-cta\)!important;height:auto!important;border-radius:var\(--r-m\)!important;font-size:var\(--t4\)!important;font-weight:700!important/.test(c397)
     && /#dock \.cta:disabled,[^{]*#qClose:disabled\{background:#E0E5EC!important/.test(c397)
     && /:is\(#marketOpen,\.v208-primary\)\{min-height:44px!important;[^}]*border-radius:var\(--r-m\)!important;font-size:var\(--t6\)!important/.test(c397)
     && /:is\(#outSave,#outCopy\)\{border-radius:var\(--r-m\)!important;font-size:var\(--t6\)!important;font-weight:600!important;color:var\(--yk-ink\)!important\}/.test(c397) && !/\.5px/.test(c397),
     'v397 규칙 — 주 버튼 17·700·54·r-m · 꺼짐 회색 · 작은 파란 버튼 14·44·r-m · 보조 버튼 먹색 r-m');
}
// 87) v398 — 비교 빈 화면 「1 · 2 · 3」 칸 점선 → 면
{
  const c398 = ((html.match(/<style id="v398-empty-slots">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#cmpBody \.hc-empty-slots span\{border:0!important;background:#F1F4F8!important/.test(c398), 'v398 규칙 — 비교 빈 칸 선 없음 · 면 #F1F4F8');
}
// 88) v399 — 넓은 화면(1025 이상) 탭 막대를 머리줄 오른쪽 가로 탭으로 · 휴대폰 고른 탭 글자 #2458FF
{
  const c399 = ((html.match(/<style id="v399-pc-nav">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/@media \(min-width:1025px\)\{/.test(c399) && /#v208Nav#v208Nav\{top:4px!important;bottom:auto!important;left:auto!important;right:calc\(50% - 492px\)!important/.test(c399)
     && /#v208Nav#v208Nav button\[aria-current="page"\]\{color:#2458FF!important\}/.test(c399) && !/\.5px/.test(c399),
     'v399 규칙 — 1025 이상 머리줄 오른쪽(50% - 492) · 고른 탭 #2458FF');
}
// 89) v400 — 「쓰는 곳」 막대: 집값 #465262 · 부대비용 #B9C2D0(남색 없음)
{
  const c400 = ((html.match(/<style id="v400-spend-bar">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.f-bar \.p\{background:#465262!important\}/.test(c400) && /\.f-bar \.x\{background:#B9C2D0!important\}/.test(c400) && /\.f-price \.f-k i\{background:#465262!important\}/.test(c400), 'v400 규칙 — 집값 막대 · 범례 #465262 · 부대비용 #B9C2D0');
}
// 90) v401 — 다크 모드: <style id="v401-dark">가 tools/dark.mjs 생성 결과와 바이트 단위로 같음(손으로 고치지 않음 · 색을 고치면 생성기를 다시 돌림) ·
//   html2canvas 복제본에 yk-light(저장 이미지는 밝게) · theme-color 밝음/다크 · 다크 덩어리는 문서의 마지막 <style>
{
  let same=false, why='';
  try{ const gen = await import((await import('node:url')).pathToFileURL(path.join(ROOT,'tools','dark.mjs')).href); same = gen.applyDark(html) === html; if(!same) why='생성 결과와 다름 — node tools/dark.mjs'; }catch(e){ why='tools/dark.mjs 없음/오류: '+e.message; }
  const styles=[...html.matchAll(/<style([^>]*)>/g)].map(m=>m[1]);
  ok(same && /id="v401-dark"/.test(styles[styles.length-1]||'') && /@media \(prefers-color-scheme:dark\)\{:root:not\(\.yk-light\)\{color-scheme:dark\}/.test(html)
     && html.includes('<script id="v401-dark-capture">') && /doc\.documentElement\.classList\.add\('yk-light'\)/.test(html)
     && html.includes('<meta name="theme-color" content="#F1F4F8" media="(prefers-color-scheme: light)">') && html.includes('<meta name="theme-color" content="#14181E" media="(prefers-color-scheme: dark)">'),
     'v401 다크 — 덩어리 = tools/dark.mjs 생성 결과 · 마지막 <style> · 저장 복제본 yk-light · theme-color 둘', why);
}
// 91) v402 — 밝은 화면 글자 대비: 「거래 상세」 --yk-muted · 「참고용」 꼬리표 면 rgba(14,27,69,.22)
{
  const c402 = ((html.match(/<style id="v402-contrast">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#dealList \.deal-expand\{color:var\(--yk-muted\)!important\}/.test(c402) && /\.estimate-tag\{background:rgba\(14,27,69,\.22\)!important\}/.test(c402), 'v402 규칙 — 거래 상세 보조 글자색 · 참고용 꼬리표 남색 면');
}
// 92) v403 — 안내 페이지 15개도 다크: tools/dark.mjs PAGES(계산기 + 안내 15) 전부가 생성 결과와 같음 · 다크 덩어리가 마지막 <style> · theme-color 다크 · 안내 페이지 15개가 PAGES에 다 있음
{
  let bad=[], miss=[];
  try{ const gen = await import((await import('node:url')).pathToFileURL(path.join(ROOT,'tools','dark.mjs')).href);
    const guides=['about','articles','budget-examples','buying-costs','couple-income','dsr-income-table','existing-debt','guide','loan-limit','price-band-cap','privacy','rate-type','regulated-area','room-deduction','newlywed-first-home','first-job-budget','cash-rich-low-income','rate-change-budget','switch-home-timing','couple-credit-case','seoul-apt-deals-202610','switch-home'].map(g=>g+'.html');
    miss=guides.filter(g=>!gen.PAGES.includes(g));
    for(const name of gen.PAGES){ const h=fs.readFileSync(path.join(ROOT,name),'utf8'); const st=[...h.matchAll(/<style([^>]*)>/g)].map(m=>m[1]);
      if(gen.applyDark(h)!==h || !/id="v401-dark"/.test(st[st.length-1]||'') || !h.includes('<meta name="theme-color" content="#14181E" media="(prefers-color-scheme: dark)">')) bad.push(name); }
  }catch(e){ bad=['오류: '+e.message]; }
  ok(!bad.length && !miss.length, 'v403 다크 — 계산기 + 안내 페이지 15개 다크 덩어리 = 생성 결과 · 마지막 <style> · theme-color 다크', JSON.stringify({bad,miss}));
  const g=fs.readFileSync(path.join(ROOT,'guide.html'),'utf8');
  ok(/<style id="v403-caption">[\s\S]*html body main \.example figcaption\{color:#607089!important\}/.test(g), 'v403 계산 방법 글 예시 상자 그림 설명 #607089(대비 4.5 이상)');
}
// 93) v404 — D2: 입체 아이콘 7개 :root --ic-* · 떠 있는 카드 · 파란 카드 그러데이션(바탕색 #2458FF 유지) · 칸 머리 아이콘 36 + 19 · 범례 → 목록 줄 · 쓰는 곳 막대 #7D8AA0/#C8D0DB · 「쓰는 곳」 비율은 엔진 pair()와 같은 규칙 · 다크 그림자 검게
{
  const c404 = ((html.match(/<style id="v404-d2">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const ics=['coin','bank','house','receipt','cal','pin','wallet'].every(k=>new RegExp('--ic-'+k+':url\\("data:image/svg\\+xml,').test(c404));
  const gen=fs.readFileSync(path.join(ROOT,'tools','dark.mjs'),'utf8');
  ok(ics && /background-color:#2458FF!important;background-image:radial-gradient\(/.test(c404) && /\.f-bar \.p\{background:linear-gradient\(180deg,#8F9BB0,#7D8AA0\)!important\}/.test(c404) && /\.f-price \.f-k i\{background:#7D8AA0!important\}/.test(c404)
     && /var pn=\(P>0 && C>=0\) \? Math\.round\(P\/\(P\+C\)\*100\) : null;/.test(html) && /\(100-pn\)\+'%'/.test(html)
     && /role==='shadow'/.test(gen) && /prop\.startsWith\('--ic-'\)/.test(gen) && !/\.5px/.test(c404),
     'v404 규칙 — 입체 아이콘 7개 · 파란 카드 바탕색 유지 + 그러데이션 · 쓰는 곳 막대 · 비율(엔진 pair 규칙) · 생성기 그림자/아이콘 처리');
}
// 95) v406 — 첫 화면 · 실거래 탭 D2 톤: 서울 25칸 그림을 파란 그러데이션 카드 안에(유리 칸 · 흰 「내 예산」 칸 · 동전/은행 아이콘) · 생성기는 그 그림 색을 다크에서도 그대로 · 자금 글 줄 책 아이콘 · 실거래 지역 머리 핀 · 25개 구 머리 입체 타일 · 지도 범례 둥근 점
{
  const c406 = ((html.match(/<style id="v406-welcome-deals">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const gen=fs.readFileSync(path.join(ROOT,'tools','dark.mjs'),'utf8');
  ok(/--ic-grid:url\("data:image\/svg\+xml,/.test(c406) && /\.welcome232-scene\{[^}]*height:224px!important[^}]*radial-gradient\(/.test(c406) && /rect\[width="40"\]\[fill="#2458FF"\]\{fill:#FFFFFF!important/.test(c406)
     && /var\(--ic-coin\)/.test(c406) && /var\(--ic-bank\)/.test(c406) && /#dealMapLegend i\{[^}]*border-radius:50%!important/.test(c406) && /const KEEP_SEL=\/\\\.welcome232-scene\\b\//.test(gen)
     && !/\.5px/.test(c406) && html.indexOf('<style id="v406-welcome-deals">')<html.indexOf('<style id="v401-dark">'),
     'v406 규칙 — 첫 화면 파란 카드 그림(높이 224 · 흰 「내 예산」 칸 · 동전/은행) · 생성기 KEEP_SEL · 25개 구 입체 타일 아이콘 · 지도 범례 둥근 점 · 다크 덩어리보다 앞');
}
// 96) v407 — 주택 보유 세 선택지 입체 아이콘 36 · 비교 빈 화면 입체 비교 아이콘 64 · 시트 금액 칸 숫자 왼쪽 맞춤(입력 화면과 같게)
{
  const c407 = ((html.match(/<style id="v407-sheets-compare">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const ics=['first','key','homes','compare'].every(k=>new RegExp('--ic-'+k+':url\\("data:image/svg\\+xml,').test(c407));
  ok(ics && /\[data-house="first"\]::before\{background-image:var\(--ic-first\)/.test(c407) && /\[data-house="none"\]::before\{background-image:var\(--ic-key\)/.test(c407) && /\[data-house="multi"\]::before\{background-image:var\(--ic-homes\)/.test(c407)
     && /\.v208-empty-mark\{[^}]*var\(--ic-compare\)/.test(c407) && /#qSheet :is\(\.single-money-field,\.mfield\) input\{text-align:left!important\}/.test(c407)
     && !/\.5px/.test(c407) && html.indexOf('<style id="v407-sheets-compare">')<html.indexOf('<style id="v401-dark">'),
     'v407 규칙 — 주택 보유 입체 아이콘 3개 · 비교 빈 화면 입체 아이콘 · 시트 금액 칸 왼쪽 맞춤 · 다크 덩어리보다 앞');
}
// 97) v408 — 결과 홈 ④ 대표 거래 3건 다시 보이기 + 「사면」 한 줄(dealAfford) + 25개 구 단추 · ⑤ 「내 조건에 더 맞춰 보기」 카드 · 더 알아보기 관련 글 칸 · 외부 사이트 아이콘(로고 아님)
{
  const c408 = ((html.match(/<style id="v408-home-reach">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s408 = (html.match(/<script id="v408-home-reach">[\s\S]*?<\/script>/) || [])[0] || '';
  ok(/#heroDeals\{display:block!important/.test(c408) && /--ic-search:url\("data:image\/svg\+xml,/.test(c408) && /--ic-gov:url\("data:image\/svg\+xml,/.test(c408) && !/tune408|--ic-tune|--ic-rate/.test(c408+s408) /* v409 — ⑤ 카드 뺌 */ && /#viewNext>\.card:first-child\{grid-column:1!important;grid-row:2 \/ span 4!important;align-self:start!important;margin-top:var\(--fo409,0px\)/.test(c408)
     && /dealAfford\(x\.amountMan,x\.lawd\)/.test(s408) && /show\('reach',\{query:false\}\)/.test(s408) && !/fetch\(|apt-price/.test(s408) && /window\.showResult=function/.test(s408)
     && !/\.5px/.test(c408) && html.indexOf('<style id="v408-home-reach">')<html.indexOf('<style id="v401-dark">'),
     'v408·v409 규칙 — 홈 대표 거래 보임 · 「사면」 한 줄은 dealAfford · 25개 구 단추는 조회 없이 이동 · 조회(fetch) 추가 없음 · ⑤ 카드 없음 · PC 저장 줄 왼쪽 칸 · 다크 덩어리보다 앞');
}
// 98) v410 — 「이미지 저장」 결과 카드 D2(그러데이션 머리 · 입체 집 · 거래 줄 아이콘 칸 · 알약) · 안내 페이지 15개 D2(머리 아이콘 · 흰 카드 그림자 · 파란 그러데이션 상자 · 단추 그림자)
{
  const c410 = ((html.match(/<style id="v410-report-d2">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const PG410 = ['about','articles','budget-examples','buying-costs','couple-income','dsr-income-table','existing-debt','guide','loan-limit','price-band-cap','privacy','rate-type','regulated-area','room-deduction','newlywed-first-home','first-job-budget','cash-rich-low-income','rate-change-budget','switch-home-timing','couple-credit-case','seoul-apt-deals-202610','switch-home'];
  const miss = PG410.filter(pg => { const h = read(pg + '.html'); const i = h.indexOf('<style id="v410-guide-d2">'), j = h.indexOf('<style id="v391-article">');
    return !(i > 0 && j > i && /:root\{--g410:var\(--ic-[a-z]+\)\}/.test(h) && /\.list li\{background:#FFFFFF!important;box-shadow:/.test(h) && /aside\.start\{background-color:#2458FF!important;background-image:radial-gradient\(/.test(h) && (h.match(/v410-guide-d2/g)||[]).length===1); });
  ok(/--ic-rtile:url\("data:image\/svg\+xml,%3Csvg%20xmlns=%22http:\/\/www\.w3\.org\/2000\/svg%22%20width=%2236%22%20height=%2236%22/.test(c410) && /--ic-rhouse:url\("data:image\/svg\+xml,%3Csvg%20xmlns=%22http:\/\/www\.w3\.org\/2000\/svg%22%20width=%2264%22%20height=%2264%22/.test(c410)
     && /\.report-top\{[^}]*radial-gradient\(/.test(c410) && /#cmpReportCard#cmpReportCard \.cs-top\{[^}]*radial-gradient\(/.test(c410) && /\.rr328-h::before\{content:'';[^}]*var\(--ic-rgrid\)/.test(c410) && /--ic-rgrid:url\("data:image\/svg\+xml,%3Csvg%20xmlns=%22http:\/\/www\.w3\.org\/2000\/svg%22%20width=%2228%22/.test(c410) && /\.d::before\{content:'';width:36px;height:36px;background-image:var\(--ic-rtile\)/.test(c410) && !/\.d::before\{[^}]*background-color/.test(c410)
     && !miss.length && /#viewAnswer|reportCard/.test(c410) && html.indexOf('<style id="v410-report-d2">')<html.indexOf('<style id="v401-dark">'),
     'v410·v411 규칙 — 저장 그림 아이콘은 크기 적힌 SVG · (v411) 지도 격자 머리 아이콘 · 단지 비교 머리 그러데이션 · 가상 요소에 색 없음(html2canvas는 원래 문서 색을 읽음) · 안내 페이지 15개 D2 덩어리(v391 앞 · 주제 아이콘)', JSON.stringify({miss}));
}
// 99) v412 — 「비교」 탭 D2(오너 「비교표도 통일감 있게」) · 지도 구·동 알약 겹침 비켜 놓기(오너 캡처 — 성동구 · 광진구)
{
  const c412 = ((html.match(/<style id="v412-compare-d2">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s412 = ((html.match(/<script id="v412-map-pills">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/\.cmp-lead\{[^}]*radial-gradient\(/.test(c412) && /\.cmp-lead::after\{[^}]*var\(--ic-coin\)/.test(c412) && /\.v253-compare-scroll\{border:0!important;[^}]*box-shadow:0 2px 6px/.test(c412) && /\.cmp-card[^{]*\{border:0!important;border-top:0!important/.test(c412)
     && /tr\.cmp-group:has\(\+tr\.cmp-k\+tr\.cmp-hero\) \.cmp-label256::before\{background-image:var\(--ic-coin\)/.test(c412) && /\.cmp-pill\.is-short\{color:#C2410C/.test(c412) && /a\.cmp-naver::before\{[^}]*var\(--ic-search\)/.test(c412) && !/\.5px/.test(c412)
     && /style\.translate=/.test(s412) && !/\.style\.transform\s*=/.test(s412) && !/fetch\(|apt-price|track\(/.test(s412) && /attributeFilter/.test(s412) && /LIMIT=56/.test(s412)
     && html.indexOf('<style id="v412-compare-d2">')<html.indexOf('<style id="v401-dark">'),
     'v412 규칙 — 비교 탭: 파란 요약 카드 + 동전 · 표 흰 카드 그림자(테두리 없음) · 단지 머리 위 색 띠 없음 · 묶음 머리 아이콘(구입 자금 = 동전) · 부족 알약 주황 · 네이버 단추 돋보기 / 지도 알약: translate로만 비킴(지도 SDK의 transform 그대로) · 최대 56px · 조회 · 기록 추가 없음 · 다크 덩어리보다 앞');
}
// 100) v413 — 「구석구석 통일성」: 홈 대표 거래 숨김 존중 · 실패 때 요약 카드 「다시 불러오기」 · 필터 칩 v390 면 · 비교함 담기 아이콘 · 네이버 단추 · 지도 시트 단추 · 담아 둔 집 D2 · 부대비용 막대 회색 · 다크 글자색
{
  const c413 = ((html.match(/<style id="v413-unify">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s413 = ((html.match(/<script id="v413-unify">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#heroDeals\[hidden\]\{display:none!important\}/.test(c413) && /\.retry413\{/.test(c413) && /#dealChips \.chip\.sm:not\(\.is-on\)[^{]*\{background:#FFFFFF!important;border-color:transparent!important/.test(c413)
     && /\.cmp-btn::before[^{]*\{content:''!important;[^}]*var\(--ic-compare\)/.test(c413) && /\.cmp-btn i[^{]*\{display:none!important\}/.test(c413) && /a\.deal-naver::before[^{]*\{[^}]*var\(--ic-search\)/.test(c413)
     && /#dealMapDetail#dealMapDetail \.yk-sheet-go/.test(c413) && /#dealMapDetail#dealMapDetail \.cmp-save \.cmp-btn/.test(c413) && /#savedHomes233\{border:0!important;[^}]*box-shadow:0 2px 6px/.test(c413) && /#savedHomes233>header h2::before\{[^}]*var\(--ic-compare\)/.test(c413)
     && /\.v288-costbar \.bar i:nth-child\(1\)\{background:#7D8AA0!important\}/.test(c413) && /#reach328Go\{border:0!important;background:#FFFFFF!important/.test(c413) && !/\.amt:has/.test(c413) && !/button\.deal::before/.test(c413) && !/\.5px/.test(c413)
     && /getElementById\('retryDeals'\)/.test(s413) && /\.click\(\)/.test(s413) && !/fetch\(|apt-price|track\(/.test(s413) && /DEAL\.status==='error'/.test(s413)
     && html.indexOf('<style id="v413-unify">')<html.indexOf('<style id="v401-dark">'),
     'v413 규칙 — 홈 대표 거래 hidden이면 숨김 · 실패 때 요약 카드 「다시 불러오기」(목록 단추를 누름 · 조회 추가 없음) · 필터 칩 테 없음 · 비교함 담기 아이콘 · 네이버 돋보기 · 지도 상세 시트에도 같은 단추 · 담아 둔 집 떠 있는 카드 + 아이콘 · 부대비용 막대 회색 · 25개 구 단추 흰 바탕 유지(v337) · 부대비용 금액 밑줄 유지(v386) · 목록 줄 꾸밈 없음 유지(v369) · 다크 덩어리보다 앞');
}
// 101) v414 — 고른 상태 파란 테 2px · 카드 안 보조 단추 회색 면 #E6EBF3 · 페이지 위 흰 단추 그림자 · 지도 상세 시트(이 가격으로 사면 · 알약 · 막대 · 비교표 단추 · 거래가 흐름 줄) · 몰린 지도 알약 숨김
{
  const c414 = ((html.match(/<style id="v414-contrast">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s412b = ((html.match(/<script id="v412-map-pills">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sel = (c414.match(/([^{}]*)\{background:#E5EDFF!important;border-color:transparent!important;box-shadow:inset 0 0 0 2px #2458FF!important/) || [,''])[1];
  ok(['#dealRegions .chip.is-on','#dealMapRange button[aria-pressed="true"]','#dealChips .chip.sm.is-on','#qSheet#qSheet .chip.is-cmp330','#qSheet#qSheet .zonecard.is-on','.cmp-btn[aria-pressed="true"]'].every(x=>sel.includes(x))
     && /#reach328Go\{background:#E6EBF3!important;border:0!important;box-shadow:none!important\}/.test(c414) && /#cmpBar\{background:#FFFFFF!important/.test(c414)
     && /#dealMapDetail#dealMapDetail \.deal-afford\{background:#F6F8FC!important;border:0!important/.test(c414) && /#dealMapDetail#dealMapDetail \.wf362 \.wf-bar\{position:relative!important;height:8px!important/.test(c414) && /\.yk-area li>b\{display:block!important/.test(c414)
     && /\.flow358 \.f-join\{margin:8px 0 20px!important;padding-top:10px!important\}/.test(c414) && /\.yk-map-group\.is-crowd412\{visibility:hidden!important/.test(c414) && /is-crowd412/.test(s412b) && /LIMIT=56/.test(s412b) && /mineName/.test(s412b) && !/fetch\(|apt-price/.test(s412b) && !/\.5px/.test(c414)
     && html.indexOf('<style id="v414-contrast">')<html.indexOf('<style id="v401-dark">'),
     'v414 규칙 — 고른 상태(지역 비교 칩 · 지역 시트 비교 칩 · 서울 칸 · ±% · 필터 칩 · 비교함 담김) 파란 안쪽 테 2px · 카드 안 보조 단추 #E6EBF3 · 비교함 줄 흰 면 · 지도 상세 시트 정리 · 몰린 알약 숨김(매수 지역 먼저 · 56px까지만 옮김) · 다크 덩어리보다 앞');
}
// 102) v415 — 오너 2026-11-30 요청 7가지: 비교표 알약 「만」 · 자금/지출 + 제목 밑 합계 · 지출 로즈 레드 · 단지 줄 집 한 채 · 주담대 줄 꺾쇠 → 계산 기준 · 「모두 쓰는 기준」 문장 감춤 · 지역 고르면 현금 칸 바로(키보드)
{
  const c415 = ((html.match(/<style id="v415-tidy">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s415 = ((html.match(/<script id="v415-tidy">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/#cmpBody \.cmp-pill,[^{]*#cmpBody td \.budget-delta\{padding:2px 4px!important\}/.test(c415) && /'만원' && e\.closest\('\.cmp-pill'\)\.querySelector\('\.cmp-status259'\)\) e\.textContent='만'/.test(s415) && /만원 \(높음\|낮음\)\$/.test(s415)
     && /rename\(steps\[0\],'자금'\); rename\(steps\[1\],'지출'\);/.test(s415) && /steps\[0\]\.after\(join\)/.test(s415) && /steps\[1\]\.after\(j2\)/.test(s415)
     && /\.f-bar \.p\{background:linear-gradient\(180deg,#EC6A86,#E5486A\)!important\}/.test(c415) && /\.f-bar \.x\{background:linear-gradient\(180deg,#F9C8D3,#F6B3C2\)!important\}/.test(c415) && /\.v288-costbar \.bar i:nth-child\(1\),[^{]*\{background:#E5486A!important\}/.test(c415)
     && /#heroDeals \.hd-list li::before\{background-image:var\(--ic-house\)!important\}/.test(c415) && /tr\.cmp-group:not\(:has\(\+tr\.cmp-k\+tr\.cmp-hero\)\) \.cmp-label256::before\{background-image:var\(--ic-house\)!important\}/.test(c415) && /\[data-house="multi"\]::before\{background-image:var\(--ic-homes\)/.test(html)
     && /#easyBalance\.lb415>#reasonCard>#limitToggle\[aria-expanded="false"\]\{display:none!important\}/.test(c415) && /lt\.click\(\)/.test(s415) && /!lb\.hidden && !!lb\.getClientRects\(\)\.length/.test(s415)
     && /\.cash-remainder\[hidden\]\+#cashRemainderNote\{display:none!important\}/.test(c415)
     /* v416 — 보이지 않는 칸 방식(아이폰에서 키보드 안 뜸) → 누름 안에서 「다음」을 바로 누름 */ && !/kbProxy415|px\.focus/.test(s415) && /sheet\.classList\.contains\('on'\)/.test(s415) && /stage\(\)!==1/.test(s415) && /var nb=\$\('stepNext353'\); if\(nb && !nb\.hidden && !nb\.disabled\) nb\.click\(\);/.test(s415)
     && !/fetch\(|apt-price|apt-reach|track\(|localStorage/.test(s415) && !/\.5px/.test(c415)
     && html.indexOf('<script id="v415-tidy">')>html.indexOf('<script id="v358-flow">') && html.indexOf('<script id="v415-tidy">')>html.indexOf('<script id="v353-steps">') && html.indexOf('<style id="v415-tidy">')<html.indexOf('<style id="v401-dark">'),
     'v415 규칙 — 비교표 알약 「만원」→「만」 · 여백 4 / 「자금 · 지출」 · 합계 두 제목 밑 / 지출 로즈 레드(막대 · 점 · 부대비용 시트) / 단지 줄 집 한 채(1주택 이상은 두 채) / 주담대 줄 → 계산 기준 펼침 · 접힌 줄 감춤 / 「모두 쓰는 기준」 감춤 / 1단계 마치는 누름 안에서 2단계 · 현금 칸 초점(v416) · 조회 · 기록 없음 · v353 · v358 뒤 · 다크 덩어리보다 앞');
}
// 103) v416 — 오너 2026-11-30 20:22~20:39: 키보드(누름 안 2단계) · 지출 = 5만원권 다발 · 홈 대표 거래 = 목록 줄 모양 · 단지 이름 동 범위 · 「사면」 줄 덩어리 · 그래프 임팩트(큰 숫자 · 높이 · 그러데이션) · 사족 줄이기 · 아이콘 2곳
{
  const c416 = ((html.match(/<style id="v416-tidy">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s416 = ((html.match(/<script id="v416-tidy">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/--ic-bills:url\("data:image\/svg\+xml/.test(c416) && /\.flow358>\.f-step:not\(:first-child\)::before\{background-image:var\(--ic-bills\)!important\}/.test(c416)
     && /--ic-chart:url\(/.test(c416) && /#easyMarket \.m358::before\{background-image:var\(--ic-chart\)!important\}/.test(c416) && /--ic-nohouse:url\(/.test(c416) && /\[data-house="none"\]::before\{background-image:var\(--ic-nohouse\)!important\}/.test(c416)
     && /#heroDeals::before\{content:none!important/.test(c416) && /grid-template-areas:"nm amt" "sub sub" "gap gap"!important/.test(c416) && /word-break:keep-all!important/.test(c416)
     && /\.stat416 strong\{font-size:var\(--t1\)!important/.test(c416) && /\.mini363 \.dd-strip svg\{height:112px!important\}/.test(c416) && /#cmpBody>\.cmp-lead>small\{display:none!important\}/.test(c416)
     && /var RANGE=/.test(s416) && /areaParts\(m\[1\]\)/.test(s416) && /필요한 현금/.test(s416) && /u416/.test(s416) && /부대비용은 비교표에서 확인해요/.test(s416) && /거래는 비교함에 담을 때의 실거래입니다|거래가는 비교함에 담을 때의 실거래입니다/.test(s416)
     && !/fetch\(|apt-price|apt-reach|track\(|localStorage/.test(s416) && !/\.5px/.test(c416)
     && html.indexOf('<style id="v416-tidy">')<html.indexOf('<style id="v401-dark">') && html.indexOf('<script id="v416-tidy">')>html.indexOf('<script id="v363-mini-dist">'),
     'v416 규칙 — 지출 5만원권 다발 · 실거래와 비교 그래프 아이콘 · 무주택 빈 집 · 홈 대표 거래 목록 줄 모양(소제목 · 집 아이콘 없음) · 이름 단어 단위 줄바꿈 · 큰 숫자 · 그래프 112px · 사족 감춤 · 조회 · 기록 없음 · 다크 덩어리보다 앞');
}
// 104) v417 — 단지 이름은 아파트 이름만(오너 「어떤 건 동이 들어가 있고 어떤 건 아파트명만」): 범위 · 괄호 · 끝 3~4자리 동만 화면에서 뗌
{
  const s417 = ((html.match(/<script id="v417-names">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  let fnOK=false, cases='';
  try{ const R1=new RegExp(s417.match(/R1=\/(.+?)\/g,/)[1],'g'),R2=new RegExp(s417.match(/R2=\/(.+?)\/g,/)[1],'g'),R3=new RegExp(s417.match(/R3=\/(.+?)\/;/)[1]);const c=t=>t.replace(R1,'').replace(R2,'').replace(R3,'$1');
    const want=[['옥수파크힐스101동~116동','옥수파크힐스'],['금호자이(101동)','금호자이'],['힐스테이트101동','힐스테이트'],['e편한세상 금호 101동, 102동','e편한세상 금호'],['목동신시가지7단지','목동신시가지7단지'],['신반포(1차)','신반포(1차)'],['역삼1동','역삼1동'],['래미안 옥수 리버젠','래미안 옥수 리버젠'],['101동 12층','101동 12층']];
    cases=want.map(([a,b])=>a+'→'+c(a)).join(' | '); fnOK=want.every(([a,b])=>c(a)===b); }catch(e){ cases=String(e); }
  ok(fnOK && /'#heroDeals','#heroFit408','#savedHomes233','#cmpBar','#dealList','#viewCompare','#cmpSheet','#dealMapDetail','#dealMap'/.test(s417) && /host\.title=/.test(s417) && !/fetch\(|apt-price|localStorage|dealSameKey\s*=/.test(s417)
     && html.indexOf('<script id="v417-names">')<html.indexOf('<style id="v401-dark">'),
     'v417 규칙 — 동 범위 · 괄호 동 · 끝 3~4자리 동만 뗌(1단지 · (1차) · 역삼1동 · 「101동 12층」은 그대로) · 화면 영역에서만 · 원래 이름 title · 조회 · 저장 그대로', cases);
}
// 105) v418 — v416 손질 스크립트가 늦게 생기는 요소(「사면」 줄 #heroFit408)를 놓치던 것: 처음 있던 요소만 지켜봄 → 문서 전체
{
  const s416b = ((html.match(/<script id="v416-tidy">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  ok(/new MutationObserver\(queue\)\.observe\(document\.body,\{childList:true,subtree:true,characterData:true\}\)/.test(s416b) && !/\['heroDeals','heroFit408'/.test(s416b),
     'v418 규칙 — v416 손질은 문서 전체를 지켜봄(늦게 만들어지는 「사면」 줄도 덩어리 처리)');
}
// 106) v419 — 첫 화면 깜빡임 막기: 머리(<head>)에서 JS가 켜졌을 때만 머리줄 밖을 감추고 DOMContentLoaded 뒤 한 번에 보임 · 8초 안전장치
{
  const head = html.slice(0, html.indexOf('</head>'));
  const b419 = ((head.match(/<script id="v419-boot">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const c419 = (head.match(/<style id="v419-boot">[\s\S]*?<\/style>/) || [])[0] || '';
  ok(/d\.classList\.add\('yk-boot'\)/.test(b419) && /DOMContentLoaded/.test(b419) && /setTimeout\(done, ?8000\)/.test(b419) && !/fetch\(|localStorage|track\(/.test(b419)
     && /html\.yk-boot:not\(\.yk-boot-done\) body>\*:not\(#app\),html\.yk-boot:not\(\.yk-boot-done\) #app>\*:not\(\.appbar\)\{visibility:hidden!important\}/.test(c419)
     && !/display:none/.test(c419) && html.indexOf('<script id="v419-boot">')<html.indexOf('<body'),
     'v419 규칙 — 머리에서 yk-boot(JS 켜짐일 때만) · 머리줄 밖 visibility 감춤(display 아님 — 자리 · 크기 계산 그대로) · DOMContentLoaded 뒤 · 8초 안전장치 · 조회 · 기록 없음');
}
// 107) v421 — 사용 흐름 측정 사건(GA4): flow_start · flow_stage · flow_field · tab_view — 범주형 이름만(금액 · 소득 · 지역 코드 · 단지 이름 없음)
{
  const s421 = ((html.match(/<script id="v421-funnel">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const calls = s421.match(/track\([^;]*\)/g) || [];
  ok(/once\('start','flow_start'\)/.test(s421) && /'flow_stage',\{stage:\+v\}/.test(s421) && /field:'region'/.test(s421) && /field:'debt'/.test(s421) && /track\('tab_view',\{tab:v\}\)/.test(s421)
     && !/S\.(cash|income|debtMonthly|sgg|sido|pick)\s*[,}]/.test(calls.join(' ')) && !/\.name\b|lawd|amount/.test(calls.join(' ')) && !/fetch\(|localStorage/.test(s421)
     && html.indexOf('<script id="v421-funnel">')<html.indexOf('<style id="v401-dark">'),
     'v421 규칙 — 흐름 사건 4종 · 칸 이름만 보냄(값 · 지역 · 단지 이름 없음) · 조회 · 저장 없음', calls.join(' | ').slice(0,300));
}
// 108) v422 — 애드센스 「가치가 별로 없는 콘텐츠」 대응: 사례 계산 글 4편(숫자 = 계산 엔진 결과) · 글 목록 · sitemap · 첫 화면 접힌 「계산 방법 · 자주 묻는 질문」
//      V422.expect = [글, 사례, 항목, 형식, 글에 적힌 문구]. 정책 수치(POLICY)가 바뀌면 브라우저 잠금이 엔진으로 다시 계산해 어긋난 문구를 알려 준다 → 글을 다시 생성(tools/v422/gen.py — 사용법은 그 파일 머리)해야 한다.
const V422 = {"cases":{"n1":{"S":{"cash":30000,"income":12000,"sgg":"11200","houseStatus":"first"},"D":null},"n0":{"S":{"cash":30000,"income":12000,"sgg":"11200","houseStatus":"none"},"D":null},"n1c2":{"S":{"cash":20000,"income":12000,"sgg":"11200","houseStatus":"first"},"D":null},"n1c4":{"S":{"cash":40000,"income":12000,"sgg":"11200","houseStatus":"first"},"D":null},"n1c5":{"S":{"cash":50000,"income":12000,"sgg":"11200","houseStatus":"first"},"D":null},"n1i7":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":null},"n1i9":{"S":{"cash":30000,"income":9000,"sgg":"11200","houseStatus":"first"},"D":null},"n1i15":{"S":{"cash":30000,"income":15000,"sgg":"11200","houseStatus":"first"},"D":null},"fse1":{"S":{"cash":10000,"income":5000,"sgg":"11200","houseStatus":"first"},"D":null},"fse0":{"S":{"cash":10000,"income":5000,"sgg":"11200","houseStatus":"none"},"D":null},"fgy1":{"S":{"cash":10000,"income":5000,"sgg":"41281","houseStatus":"first"},"D":null},"fgy0":{"S":{"cash":10000,"income":5000,"sgg":"41281","houseStatus":"none"},"D":null},"fdj1":{"S":{"cash":10000,"income":5000,"sgg":"30170","houseStatus":"first"},"D":null},"fdj0":{"S":{"cash":10000,"income":5000,"sgg":"30170","houseStatus":"none"},"D":null},"fse1m":{"S":{"cash":10000,"income":5000,"sgg":"11200","houseStatus":"first","mciCovered":true},"D":null},"fgy1m":{"S":{"cash":10000,"income":5000,"sgg":"41281","houseStatus":"first","mciCovered":true},"D":null},"fdj0m":{"S":{"cash":10000,"income":5000,"sgg":"30170","houseStatus":"none","mciCovered":true},"D":null},"r63":{"S":{"cash":60000,"income":3000,"sgg":"11200","houseStatus":"none"},"D":null},"r43":{"S":{"cash":40000,"income":3000,"sgg":"11200","houseStatus":"none"},"D":null},"r83":{"S":{"cash":80000,"income":3000,"sgg":"11200","houseStatus":"none"},"D":null},"r6i5":{"S":{"cash":60000,"income":5000,"sgg":"11200","houseStatus":"none"},"D":null},"r6i7":{"S":{"cash":60000,"income":7000,"sgg":"11200","houseStatus":"none"},"D":null},"r6i9":{"S":{"cash":60000,"income":9000,"sgg":"11200","houseStatus":"none"},"D":null},"r6i12":{"S":{"cash":60000,"income":12000,"sgg":"11200","houseStatus":"none"},"D":null},"r6x":{"S":{"cash":60000,"income":null,"sgg":"11200","houseStatus":"none"},"D":null},"t34":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":3.4,"years":30,"rateType":"variable","fixedYears":0}},"t44":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":4.4,"years":30,"rateType":"variable","fixedYears":0}},"t54":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":5.4,"years":30,"rateType":"variable","fixedYears":0}},"t64":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":6.4,"years":30,"rateType":"variable","fixedYears":0}},"tl44":{"S":{"cash":30000,"income":12000,"sgg":"11200","houseStatus":"none"},"D":{"rate":4.4,"years":30,"rateType":"variable","fixedYears":0}},"tl64":{"S":{"cash":30000,"income":12000,"sgg":"11200","houseStatus":"none"},"D":{"rate":6.4,"years":30,"rateType":"variable","fixedYears":0}},"tmix5":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":5.4,"years":30,"rateType":"mixed","fixedYears":5}},"tper5":{"S":{"cash":30000,"income":7000,"sgg":"11200","houseStatus":"first"},"D":{"rate":5.4,"years":30,"rateType":"periodic","fixedYears":5}}},"expect":[["newlywed-first-home","n1","price","R","7억 4,882만원"],["newlywed-first-home","n1","loan","R","4억 6,917만원"],["newlywed-first-home","n1","ltv","R","5억 2,417만원"],["newlywed-first-home","n1","dsr","R","5억 2,505만원"],["newlywed-first-home","n1","cut","R","5,500만원"],["newlywed-first-home","n1","tax","R","1,641만원"],["newlywed-first-home","n1","broker","R","329만원"],["newlywed-first-home","n1","monthly","M","264만원"],["newlywed-first-home","n1","price","T","7억 4,800만원"],["newlywed-first-home","n1","loan","T","4억 6,900만원"],["newlywed-first-home","n0","price","T","3억 9,700만원"],["newlywed-first-home","n0","loan","T","1억 300만원"],["newlywed-first-home","n1c2","price","T","4억 5,700만원"],["newlywed-first-home","n1c2","loan","T","2억 6,500만원"],["newlywed-first-home","n1c2","monthly","M","150만원"],["newlywed-first-home","n1c4","price","T","8억 4,100만원"],["newlywed-first-home","n1c4","loan","T","4억 7,000만원"],["newlywed-first-home","n1c4","monthly","M","264만원"],["newlywed-first-home","n1c5","price","T","9억 3,300만원"],["newlywed-first-home","n1c5","loan","T","4억 7,000만원"],["newlywed-first-home","n1c5","monthly","M","264만원"],["newlywed-first-home","n1c4","tax","T","2,410만원"],["newlywed-first-home","n1c5","tax","T","3,080만원"],["newlywed-first-home","n1i7","price","T","5억 4,200만원"],["newlywed-first-home","n1i7","loan","T","2억 5,100만원"],["newlywed-first-home","n1i7","monthly","M","142만원"],["newlywed-first-home","n1i9","price","T","6억 2,700만원"],["newlywed-first-home","n1i9","loan","T","3억 3,800만원"],["newlywed-first-home","n1i9","monthly","M","191만원"],["newlywed-first-home","n1i15","price","T","7억 4,800만원"],["newlywed-first-home","n1i15","loan","T","4억 6,900만원"],["newlywed-first-home","n1i15","monthly","M","264만원"],["first-job-budget","fse1","price","T","1억 4,000만원"],["first-job-budget","fse1","loan","T","4,300만원"],["first-job-budget","fse0","price","T","9,770만원"],["first-job-budget","fse0","loan","T","0원"],["first-job-budget","fgy1","price","T","1억 6,200만원"],["first-job-budget","fgy1","loan","T","6,550만원"],["first-job-budget","fgy0","price","T","1억 6,200만원"],["first-job-budget","fgy0","loan","T","6,550만원"],["first-job-budget","fdj1","price","T","3억 3,100만원"],["first-job-budget","fdj1","loan","T","2억 3,600만원"],["first-job-budget","fdj0","price","T","2억 2,600만원"],["first-job-budget","fdj0","loan","T","1억 3,000만원"],["first-job-budget","fse1","ltv","T","9,800만원"],["first-job-budget","fse0","ltv","T","3,900만원"],["first-job-budget","fdj0","dsr","T","2억 7,300만원"],["first-job-budget","fse1m","price","T","3억 1,300만원"],["first-job-budget","fse1m","loan","T","2억 1,800만원"],["first-job-budget","fgy1m","price","T","3억 1,300만원"],["first-job-budget","fgy1m","loan","T","2억 1,800만원"],["first-job-budget","fdj0m","price","T","3억 1,400만원"],["first-job-budget","fdj0m","loan","T","2억 2,000만원"],["first-job-budget","fse1","monthly","M","25만원"],["first-job-budget","fgy1","monthly","M","37만원"],["first-job-budget","fdj0","monthly","M","74만원"],["first-job-budget","fse1m","monthly","M","123만원"],["cash-rich-low-income","r63","loan","R","7,626만원"],["cash-rich-low-income","r63","price","R","6억 6,238만원"],["cash-rich-low-income","r63","ltv","R","2억 6,495만원"],["cash-rich-low-income","r63","dsr","R","1억 3,126만원"],["cash-rich-low-income","r43","price","T","4억 6,800만원"],["cash-rich-low-income","r43","loan","T","7,620만원"],["cash-rich-low-income","r43","tax","T","510만원"],["cash-rich-low-income","r63","price","T","6억 6,200만원"],["cash-rich-low-income","r63","loan","T","7,620만원"],["cash-rich-low-income","r63","tax","T","1,030만원"],["cash-rich-low-income","r83","price","T","8억 4,700만원"],["cash-rich-low-income","r83","loan","T","7,620만원"],["cash-rich-low-income","r83","tax","T","2,460만원"],["cash-rich-low-income","r83","ltv","T","3억 3,800만원"],["cash-rich-low-income","r63","monthly","M","43만원"],["cash-rich-low-income","r6i5","price","T","7억 4,300만원"],["cash-rich-low-income","r6i5","loan","T","1억 6,300만원"],["cash-rich-low-income","r6i5","monthly","M","92만원"],["cash-rich-low-income","r6i7","price","T","8억 2,400만원"],["cash-rich-low-income","r6i7","loan","T","2억 5,100만원"],["cash-rich-low-income","r6i7","monthly","M","142만원"],["cash-rich-low-income","r6i9","price","T","8억 5,800만원"],["cash-rich-low-income","r6i9","loan","T","2억 8,800만원"],["cash-rich-low-income","r6i9","monthly","M","162만원"],["cash-rich-low-income","r6i12","price","T","8억 5,800만원"],["cash-rich-low-income","r6i12","loan","T","2억 8,800만원"],["cash-rich-low-income","r6i12","monthly","M","162만원"],["cash-rich-low-income","r6x","price","T","8억 5,800만원"],["cash-rich-low-income","r6x","loan","T","2억 8,800만원"],["rate-change-budget","t34","price","T","6억 700만원"],["rate-change-budget","t34","loan","T","3억 1,800만원"],["rate-change-budget","t34","monthly","M","142만원"],["rate-change-budget","t44","price","T","5억 7,200만원"],["rate-change-budget","t44","loan","T","2억 8,200만원"],["rate-change-budget","t44","monthly","M","142만원"],["rate-change-budget","t54","price","T","5억 4,200만원"],["rate-change-budget","t54","loan","T","2억 5,100만원"],["rate-change-budget","t54","monthly","M","142만원"],["rate-change-budget","t64","price","T","5억 1,600만원"],["rate-change-budget","t64","loan","T","2억 2,400만원"],["rate-change-budget","t64","monthly","M","141만원"],["rate-change-budget","tl44","price","T","3억 9,700만원"],["rate-change-budget","tl44","loan","T","1억 300만원"],["rate-change-budget","tl44","monthly","M","52만원"],["rate-change-budget","n0","price","T","3억 9,700만원"],["rate-change-budget","n0","loan","T","1억 300만원"],["rate-change-budget","n0","monthly","M","59만원"],["rate-change-budget","tl64","price","T","3억 9,700만원"],["rate-change-budget","tl64","loan","T","1억 300만원"],["rate-change-budget","tl64","monthly","M","65만원"],["rate-change-budget","tmix5","price","T","5억 5,900만원"],["rate-change-budget","tmix5","loan","T","2억 6,900만원"],["rate-change-budget","tmix5","monthly","M","152만원"],["rate-change-budget","tper5","price","T","6억원"],["rate-change-budget","tper5","loan","T","3억 1,000만원"],["rate-change-budget","tper5","monthly","M","175만원"]]};
const V422_PAGES = {'newlywed-first-home':'신혼부부 생애최초, 현금 3억·합산 소득 1억 2천이면 얼마짜리 집을 살 수 있을까','first-job-budget':'사회초년생 현금 1억·연 소득 5천 — 서울·경기·대전에서 살 수 있는 집값','cash-rich-low-income':'현금은 많은데 소득이 적을 때 — 소득 기준이 대출을 정하는 구간','rate-change-budget':'금리가 1%p 오르면 살 수 있는 집값은 얼마나 줄까'};
{
  const asof = (html.match(/const POLICY_ASOF\s*=\s*'(\d{4})\.(\d{2})\.(\d{2})'/) || []).slice(1).map(Number);
  const asofKo = asof.length ? `${asof[0]}년 ${asof[1]}월 ${asof[2]}일` : '?';
  const art = read('articles.html'), sm = read('sitemap.xml');
  const bad = [];
  for (const [slug, h1] of Object.entries(V422_PAGES)) {
    if (!exists(slug + '.html')) { bad.push(slug + ' 없음'); continue; }
    const t = read(slug + '.html');
    if (((t.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim() !== h1) bad.push(slug + ' h1');
    if (!t.includes(`<p class="meta">작성 2026.12.01 · 정책 기준일 ${asofKo}</p>`)) bad.push(slug + ' 정책 기준일(' + asofKo + ')');
    if (!art.includes(`<a href="/${slug}"><strong>${h1}</strong></a>`)) bad.push(slug + ' 글 목록');
    if (!sm.includes(`<loc>https://www.myhome-price.com/${slug}</loc><lastmod>2026-12-01</lastmod>`)) bad.push(slug + ' sitemap');
    if (!/<p class="src">출처:/.test(t)) bad.push(slug + ' 출처');
  }
  const missing = V422.expect.filter(([pg,,,,txt]) => !read(pg + '.html').includes(txt));
  // v426 — 수도권 밖 생애최초 비율(POLICY firstTime.other) 출처 확인(금융위 2025.6.27) → 대전 서구 생애최초 칸을 엔진 값으로 채움(아래 111번이 비율 문구를 POLICY와 대조)
  const fj = read('first-job-budget.html');
  ok(!bad.length && !missing.length && V422.expect.length >= 113 && !fj.includes('이 글에서 뺌') && !fj.includes('이 글에서 뺐습니다') && V422.expect.some(e => e[1] === 'fdj1') && /<section id="cases"><h2>사례로 보는 계산<\/h2>/.test(art),
     'v422 사례 글 4편 — 제목 = 글 목록 · sitemap · 정책 기준일 = POLICY_ASOF · 출처 · 글 속 숫자 ' + V422.expect.length + '개 · 대전 서구 생애최초 칸 채움', JSON.stringify({bad, missing: missing.slice(0,5)}));
  const w = html.slice(html.indexOf('<section id="welcome232"'), html.indexOf('</section>', html.indexOf('<section id="welcome232"')));
  const d = (w.match(/<details class="faq422" id="faq422">[\s\S]*?<\/details>/) || [''])[0];
  const c = ((html.match(/<style id="v422-faq">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const j = ((html.match(/<script id="v422-faq">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sizes = [...c.matchAll(/font-size:(\d+)px/g)].map(m => +m[1]);
  ok(d && !/<details[^>]*\bopen\b/.test(d) && Object.keys(V422_PAGES).every(k => d.includes(`href="/${k}"`)) && !/\d\s*%|\d{1,3}(,\d{3})*만원|\d억/.test((d.match(/<p>[\s\S]*?<\/p>/g) || []).join(''))
     && sizes.length && sizes.every(x => [13,14,16].includes(x)) && /track\('faq_open',\{\}\)/.test(j) && !/fetch\(|localStorage|S\./.test(j)
     && html.indexOf('<style id="v422-faq">') < html.indexOf('<style id="v401-dark">') && html.indexOf('<script id="v422-faq">') < html.indexOf('<style id="v401-dark">'),
     'v422 첫 화면 — 「계산 방법 · 자주 묻는 질문」 접힌 채 · 사례 글 4편 링크 · 금액 숫자 없음(정책이 바뀌어도 안 낡음) · 글자 13·14·16 · 펼침 사건 값 없음 · 다크 덩어리보다 앞');
}
// 109) v423 — 사례 글 2편 더(갈아타기 순서 · 배우자 신용대출). 숫자는 tools/v423(엔진 결과). 정책 수치가 바뀌면 브라우저 잠금이 알려 줌 → tools/v423/gen.py 머리 순서대로 다시 생성.
const V423 = {"cases":{"s5b":{"S":{"cash":40000,"income":9000,"sgg":"11200","houseStatus":"multi","ownCount":1,"disposePlan":false},"D":null},"s5a":{"S":{"cash":40000,"income":9000,"sgg":"11200","houseStatus":"multi","ownCount":1,"disposePlan":true},"D":null},"s5n9":{"S":{"cash":90000,"income":9000,"sgg":"11200","houseStatus":"none"},"D":null},"s5n7":{"S":{"cash":70000,"income":9000,"sgg":"11200","houseStatus":"none"},"D":null},"s5n11":{"S":{"cash":110000,"income":9000,"sgg":"11200","houseStatus":"none"},"D":null},"s5gb":{"S":{"cash":40000,"income":9000,"sgg":"41281","houseStatus":"multi","ownCount":1,"disposePlan":false},"D":null},"s5ga":{"S":{"cash":40000,"income":9000,"sgg":"41281","houseStatus":"multi","ownCount":1,"disposePlan":true},"D":null},"c6a":{"S":{"cash":30000,"income":6000,"sgg":"11200","houseStatus":"first"},"D":null},"c6f":{"S":{"cash":30000,"income":4000,"sgg":"11200","houseStatus":"first","debtMonthly":104},"D":null},"c6b":{"S":{"cash":30000,"income":10000,"sgg":"11200","houseStatus":"first","debtMonthly":104},"D":null},"c6c":{"S":{"cash":25000,"income":10000,"sgg":"11200","houseStatus":"first"},"D":null},"c6d":{"S":{"cash":30000,"income":10000,"sgg":"11200","houseStatus":"first","debtMonthly":20},"D":null},"c6e":{"S":{"cash":30000,"income":10000,"sgg":"11200","houseStatus":"first"},"D":null}},"expect":[["switch-home-timing","s5b","price","T","3억 6,600만원"],["switch-home-timing","s5b","loan","T","0원"],["switch-home-timing","s5b","tax","T","3,080만원"],["switch-home-timing","s5a","price","T","5억 5,900만원"],["switch-home-timing","s5a","loan","T","1억 6,800만원"],["switch-home-timing","s5a","tax","T","610만원"],["switch-home-timing","s5n9","price","T","11억 9,200만원"],["switch-home-timing","s5n9","loan","T","3억 3,800만원"],["switch-home-timing","s5n9","tax","T","3,930만원"],["switch-home-timing","s5a","ltv","T","2억 2,300만원"],["switch-home-timing","s5a","dsr","T","3억 9,300만원"],["switch-home-timing","s5a","monthly","M","95만원"],["switch-home-timing","s5n7","price","T","9억 9,900만원"],["switch-home-timing","s5n7","loan","T","3억 3,800만원"],["switch-home-timing","s5n7","monthly","M","191만원"],["switch-home-timing","s5n9","monthly","M","191만원"],["switch-home-timing","s5n11","price","T","13억 8,300만원"],["switch-home-timing","s5n11","loan","T","3억 3,800만원"],["switch-home-timing","s5n11","monthly","M","191만원"],["switch-home-timing","s5gb","price","T","3억 9,300만원"],["switch-home-timing","s5gb","loan","T","0원"],["switch-home-timing","s5gb","tax","T","430만원"],["switch-home-timing","s5ga","price","T","7억 2,700만원"],["switch-home-timing","s5ga","loan","T","3억 4,500만원"],["switch-home-timing","s5ga","tax","T","1,470만원"],["couple-credit-case","c6a","price","T","4억 9,900만원"],["couple-credit-case","c6a","loan","T","2억 700만원"],["couple-credit-case","c6f","price","T","2억 9,400만원"],["couple-credit-case","c6f","loan","T","0원"],["couple-credit-case","c6b","price","T","5억 3,700만원"],["couple-credit-case","c6b","loan","T","2억 4,600만원"],["couple-credit-case","c6c","price","T","6억 1,400만원"],["couple-credit-case","c6c","loan","T","3억 7,400만원"],["couple-credit-case","c6b","dsr","T","3억 100만원"],["couple-credit-case","c6c","dsr","T","4억 3,700만원"],["couple-credit-case","c6b","dsr","R","3억 103만원"],["couple-credit-case","c6b","loan","R","2억 4,603만원"],["couple-credit-case","c6b","ltv","R","3억 7,597만원"],["couple-credit-case","c6d","price","T","6억 4,300만원"],["couple-credit-case","c6d","loan","T","3억 5,600만원"],["couple-credit-case","c6e","price","T","6억 6,800만원"],["couple-credit-case","c6e","loan","T","3억 8,200만원"],["couple-credit-case","c6b","monthly","M","139만원"],["couple-credit-case","c6c","monthly","M","211만원"]]};
const V423_PAGES = {'switch-home-timing':'1주택자 갈아타기 — 먼저 팔까, 사고 나서 팔까','couple-credit-case':'맞벌이인데 배우자에게 신용대출이 있다면 — 합산·단독·먼저 갚기 비교'};
{
  const asof = (html.match(/const POLICY_ASOF\s*=\s*'(\d{4})\.(\d{2})\.(\d{2})'/) || []).slice(1).map(Number);
  const asofKo = asof.length ? `${asof[0]}년 ${asof[1]}월 ${asof[2]}일` : '?';
  const art = read('articles.html'), sm = read('sitemap.xml'), bad = [];
  for (const [slug, h1] of Object.entries(V423_PAGES)) {
    if (!exists(slug + '.html')) { bad.push(slug + ' 없음'); continue; }
    const t = read(slug + '.html');
    if (((t.match(/<h1[^>]*>([\s\S]*?)<\/h1>/) || [])[1] || '').replace(/<[^>]+>/g, '').trim() !== h1) bad.push(slug + ' h1');
    if (!t.includes(`<p class="meta">작성 2026.12.01 · 정책 기준일 ${asofKo}</p>`)) bad.push(slug + ' 정책 기준일');
    if (!art.includes(`<a href="/${slug}"><strong>${h1}</strong></a>`)) bad.push(slug + ' 글 목록');
    if (!sm.includes(`<loc>https://www.myhome-price.com/${slug}</loc><lastmod>2026-12-01</lastmod>`)) bad.push(slug + ' sitemap');
    if (!/<p class="src">출처:/.test(t)) bad.push(slug + ' 출처');
    if (!html.includes(`href="/${slug}"`)) bad.push(slug + ' 첫 화면 자주 묻는 질문 링크');
  }
  if (!read('switch-home.html').includes('href="/switch-home-timing"')) bad.push('switch-home → 사례');
  if (!read('couple-income.html').includes('href="/couple-credit-case"')) bad.push('couple-income → 사례');
  const missing = V423.expect.filter(([pg,,,,txt]) => !read(pg + '.html').includes(txt));
  const cc = read('couple-credit-case.html');
  ok(!bad.length && !missing.length && V423.expect.length >= 40 && cc.includes('월 104만원, 연 1,248만원') && /DEBT_BULLET/.test(html),
     'v423 사례 글 2편 — 제목 = 글 목록 · sitemap · 정책 기준일 · 출처 · 해설 글과 서로 링크 · 글 속 숫자 ' + V423.expect.length + '개', JSON.stringify({bad, missing: missing.slice(0,5)}));
}
// 110) v424 — 월간 실거래 글(2026년 10월 서울): 글의 건수 = tools/monthly/data 원자료를 여기서 다시 센 값 · 실패 구는 실패 · 같은 날 한꺼번에 계약된 단지는 순위에서 뺌 · 평가 표현 없음
{
  const slug = 'seoul-apt-deals-202610', bad = [];
  const D = JSON.parse(read('tools/monthly/data/seoul-202610.json')), t = read(slug + '.html');
  const won = n => { const e = Math.floor(n / 10000), r = n % 10000; return e && r ? `${e}억 ${r.toLocaleString('en-US')}만원` : e ? `${e}억원` : `${r.toLocaleString('en-US')}만원`; };
  const deals = [];
  for (const g of D.gu) if (g.ok) for (const it of g.items) if (it.y === 2026 && it.m === 10 && it.name && it.amountMan > 0) deals.push({ ...it, gu: g.name });
  const band = a => a <= 150000 ? 0 : a <= 250000 ? 1 : 2;
  const cnt = [0, 0, 0]; deals.forEach(d => cnt[band(d.amountMan)]++);
  if (!t.includes(`모두 ${deals.length.toLocaleString('en-US')}건`)) bad.push('합계');
  ['15억원 이하', '15억원 초과 ~ 25억원 이하', '25억원 초과'].forEach((lab, i) => { if (!t.includes(`<tr><td>${lab}</td><td class="num" data-label="건수">${cnt[i].toLocaleString('en-US')}건</td>`)) bad.push(lab); });
  const grp = {}; deals.forEach(d => { const k = d.gu + '|' + d.dong + '|' + d.name; (grp[k] = grp[k] || []).push(d); });
  const bulk = Object.entries(grp).filter(([, ds]) => ds.length >= 10 && new Set(ds.map(x => x.d)).size === 1);
  for (const [k, ds] of bulk) { const nm = k.split('|')[2]; const i = t.indexOf('<section id="sameday">'); const sec = i < 0 ? '' : t.slice(i, t.indexOf('</section>', i));
    if (!sec.includes(nm) || !sec.includes(`${ds.length}건`) || !sec.includes(`10월 ${ds[0].d}일`)) bad.push('같은 날 ' + nm);
    const b1 = t.slice(t.indexOf('<section id="band1">'), t.indexOf('<section id="sameday">')); if (b1.includes('>' + nm + '<')) bad.push('순위에 섞임 ' + nm); }
  for (const g of D.gu) { const n = deals.filter(d => d.gu === g.name).length;
    if (g.ok ? !t.includes(`<tr><td>${g.name}${g.truncated ? ' <span class="meta">일부</span>' : ''}</td><td class="num" data-label="건수">${n.toLocaleString('en-US')}건</td>`) : !t.includes(`<tr><td>${g.name}</td><td class="num" data-label="건수">조회 실패</td>`)) bad.push('구 ' + g.name); }
  // 1위 단지(가격대마다, 같은 날 묶음 제외)
  [0, 1, 2].forEach(i => { const rows = Object.entries(grp).map(([k, ds]) => [k, ds.filter(d => band(d.amountMan) === i)]).filter(([k, ds]) => ds.length >= 2 && !bulk.some(b => b[0] === k)).sort((a, b) => b[1].length - a[1].length);
    if (rows[0]) { const sec = t.slice(t.indexOf(`<section id="band${i + 1}">`), t.indexOf('</section>', t.indexOf(`<section id="band${i + 1}">`)));
      const first = (sec.match(/<tbody>\n<tr><td>([^<]+)<br>/) || [])[1]; if (first !== rows[0][0].split('|')[2] && rows.filter(r => r[1].length === rows[0][1].length).every(r => r[0].split('|')[2] !== first)) bad.push('1위 ' + i + ' ' + first);
      if (!sec.includes(`${rows[0][1].length}건`)) bad.push('1위 건수 ' + i); } });
  const art = read('articles.html'), sm = read('sitemap.xml');
  const h1 = '2026년 10월 서울 아파트 실거래 — 가격대별 거래 많은 단지';
  if (!art.includes(`<a href="/${slug}"><strong>${h1}</strong></a>`)) bad.push('글 목록');
  if (!sm.includes(`<loc>https://www.myhome-price.com/${slug}</loc>`)) bad.push('sitemap');
  if (/추천|핫|인기|유망|저평가/.test(t.slice(t.indexOf('<main>'), t.indexOf('</main>')))) bad.push('평가 표현');
  if (!/<p class="meta">조회 2026\.12\.01 · 국토교통부 실거래가 자료<\/p>/.test(t)) bad.push('조회일');
  ok(!bad.length && deals.length > 1000 && D.gu.length === 25, `v424 월간 실거래 글 — 건수 ${deals.length.toLocaleString('en-US')}건 · 가격대 ${cnt.join('/')} · 25개 구 · 같은 날 묶음 ${bulk.length}곳 따로 = 원자료를 다시 센 값 · 평가 표현 없음`, bad.join(', '));
  const gen = read('tools/monthly/gen.py'), col = read('tools/monthly/collect.mjs');
  ok(/lawd=\$\{lawd\}&ymd=\$\{ymd\}/.test(col) && !/amount|income|cash/.test(col.replace(/amountMan/g, '')) && /truncated/.test(col) && /조회 실패/.test(gen) && /BULK/.test(gen),
     'v424 월간 실거래 도구 — 조회에 구 코드 · 연월만 · 1,000건 넘으면 일부 표시 · 실패는 「조회 실패」 · 같은 날 묶음 따로');
}
// 111) v426 — 인계(NEXT-v425) A: 생애최초 수도권 밖 80% 출처 · 표 채움
{
  const bad = [];
  const ft = html.match(/firstTime:\s*\{metro:\s*([\d.]+),\s*other:\s*([\d.]+)\}/);
  const pc = x => String(Math.round(Number(x) * 100));
  const fm = ft ? pc(ft[1]) : '?', fo = ft ? pc(ft[2]) : '?';
  const pol = html.slice(html.indexOf('const POLICY'), html.indexOf('ENGINE END'));
  if (!/v426 — `firstTime\.other 0\.8` 출처[\s\S]{0,400}수도권 중심의 가계부채 관리 강화 방안」\(2025\.6\.27[\s\S]{0,300}확인일 2026\.12\.01/.test(pol)) bad.push('POLICY 출처 주석');
  const ll = read('loan-limit.html'), fj = read('first-job-budget.html');
  if (!ll.includes(`<tr><td>생애최초 구입</td><td class="num">${fm}%</td><td class="num">수도권 ${fm}% · 지방 ${fo}%</td></tr>`)) bad.push('loan-limit 표');
  if (/이 표에서 뺐습니다/.test(ll) || !/생애최초 주택구입시 LTV/.test(ll)) bad.push('loan-limit 출처');
  if (!fj.includes(`수도권 밖 집값 기준 비율은 ${fo}%`) || !/수도권 밖 생애최초 \d+% — 금융위원회 보도자료 「수도권 중심의 가계부채 관리 강화 방안」\(2025\.6\.27/.test(fj)) bad.push('first-job-budget 문구 · 출처');
  ok(!bad.length && fm === '70' && fo === '80', `v426 생애최초 수도권 밖 ${fo}% — POLICY 출처 주석 · loan-limit 표 · first-job-budget 문구 = POLICY 값`, bad.join(', '));
}
// 112) v426 — 인계 A2~A4: 개인정보처리방침 GA 설명 = 실제 사건 · 2027.1.1 DSR 소득 산정 변경 사실 한 줄 · 해설 글 정책 기준일 줄
{
  const bad = [];
  const pv = read('privacy.html');
  // v421 flow_field가 보내는 칸 이름 5개가 방침에 「칸 이름」으로 적혀 있어야 함(코드에서 칸을 늘리면 여기서 걸림)
  const fields = [...html.matchAll(/flow_field',\{field:'([a-z]+)'\}/g)].map(m => m[1]);
  const KO = {region:'지역', house:'주택 보유', cash:'현금', income:'소득', debt:'기존 대출'};
  if (fields.length !== 5 || fields.some(f => !KO[f] || !pv.includes(KO[f]))) bad.push('칸 이름 ' + fields.join('/'));
  if (pv.includes('단계 번호와 참·거짓 값</b>만') || !/<b>칸 이름<\/b>만/.test(pv) || !/<b>범주형 값<\/b>뿐/.test(pv) || !/금액 · 소득 · 지역 · 단지 이름은 포함되지 않습니다/.test(pv)) bad.push('방침 문구');
  if (/track\('share_link_open',\s*\{\s*house:/.test(html) && !/주택 보유 구분\(생애최초 · 무주택 · 1주택 이상\)/.test(pv)) bad.push('공유 링크 주택 보유');
  if (!/탭/.test(pv) || !/자주 묻는 질문/.test(pv)) bad.push('탭 · 자주 묻는 질문');
  if (!pv.includes('최종 개정 2026년 12월 1일')) bad.push('최종 개정일');
  // 소득 칸 둘째 줄 — 엔진 밖 덩어리 · 다크보다 앞 · 조회 · 저장 없음
  const s426 = ((html.match(/<script id="v426-income">[\s\S]*?<\/script>/) || [])[0] || '');
  const c426 = ((html.match(/<style id="v426-income">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  if (!/2027년 1월부터 소득이 20% 넘게 늘었으면 최근 2년\(30% 넘게는 3년\) 평균 소득으로 DSR을 계산합니다/.test(s426) || !/getElementById\('income-help'\)/.test(s426)
      || /fetch\(|localStorage|track\(/.test(s426) || !/#income-help \.inc426\{display:block/.test(c426) || /\.5px|font-size/.test(c426)
      || !(html.indexOf('<script id="v426-income">') > html.indexOf('ENGINE END') && html.indexOf('<script id="v426-income">') < html.indexOf('<style id="v401-dark">'))) bad.push('소득 칸 안내');
  if (!html.includes('id="${key}-help"')) bad.push('income-help 칸');
  const dt = read('dsr-income-table.html');
  if (!/2027년 1월 1일부터는 소득 상승률이 20%를 넘으면 최근 2개년, 30%를 넘으면 최근 3개년 평균 소득으로 DSR을 계산합니다\(금융위원회 「부동산 시장 안정을 위한 금융 종합대책 ②」, 2026\.8\.13\)/.test(dt)) bad.push('dsr-income-table 한 줄');
  // 해설 글 정책 기준일 = POLICY_ASOF
  const a = (html.match(/const POLICY_ASOF\s*=\s*'(\d{4})\.(\d{2})\.(\d{2})'/) || []).slice(1).map(Number);
  const ko = a.length ? `정책 기준일 ${a[0]}년 ${a[1]}월 ${a[2]}일` : '?';
  const nine = ['about','couple-income','existing-debt','guide','loan-limit','rate-type','regulated-area','room-deduction','switch-home'];
  for (const pg of nine) { const t = read(pg + '.html'); if (!new RegExp(`<p class="(meta|caption)">${ko}</p>`).test(t)) bad.push(pg + ' 기준일'); }
  if (!/이용 안내 업데이트: 2026\.12\.01/.test(read('guide.html'))) bad.push('guide 바닥');
  ok(!bad.length, `v426 문구 — 개인정보처리방침 GA(칸 이름 ${fields.length}개 · 범주형 값 · 개정 2026.12.1) · 소득 칸 2027 DSR 소득 산정 한 줄 · dsr-income-table · 해설 ${nine.length}편 「${ko}」`, bad.join(', '));
}
// 113) v426 — 실거래 지도 「도돌이표」: 목록이 바뀌어 다시 그릴 때 이미 그린 지도면 화면 유지 · 칸 크기가 바뀌면 지도 크기 다시 잼
{
  const mo = /mapSig\(\) !== lastMapSig\) paintMap\(placed\.length > 0\);/.test(html) && !/mapSig\(\) !== lastMapSig\) paintMap\(\);/.test(html)
    && /const keepFloor = keepView \? \{ floor, pendingFloor \} : null;[^\n]*\n[\s\S]{0,900}?\n\s*clearOverlays\(!!keep\);\n\s*if \(keepFloor\) \{ floor = keepFloor\.floor; pendingFloor = keepFloor\.pendingFloor; \}/.test(html);   // v437 — 사이에 「지킬 시트」 판정 줄이 들어감(clearOverlays(!!keep)) · 단계 보관 · 되돌림은 그대로
  const ms = ((html.match(/<script id="v426-mapsize">[\s\S]*?<\/script>/) || [])[0] || '');
  const ro = /new ResizeObserver\(/.test(ms) && /getElementById\('dealMap'\)/.test(ms) && /autoResize\(\)/.test(ms) && /if\(!w\|\|!h\) return;/.test(ms) && !/fetch\(|localStorage|track\(/.test(ms)
    && html.indexOf('<script id="v426-mapsize">') > html.indexOf('ENGINE END') && html.indexOf('<script id="v426-mapsize">') < html.indexOf('<style id="v401-dark">');
  ok(mo && ro, 'v426 실거래 지도 — 목록 변경으로 다시 그릴 때 paintMap(placed.length > 0)(화면 유지) · 화면 유지해 다시 그릴 때 내려가던 단계(floor) 유지 · v426-mapsize ResizeObserver → autoResize(크기 0이면 안 함 · 조회 없음)', JSON.stringify({mo, ro}));
}
// 114) v427 — 비교 가격 흐름 차트 다크 색: 생성기 예외(EXTRAS)로 index.html 다크 덩어리에만 · 안내 페이지 다크 덩어리에는 없음
{
  const dk = h => ((h.match(/<style id="v401-dark">[\s\S]*?<\/style>/) || [])[0] || '');
  const di = dk(html);
  const need = ['.ct-view .tr-bridge[style*="#192332" i]{stroke:#C9D1DD!important}', '.ct-view li[style*="--series-color:#192332" i]{--series-color:#C9D1DD!important}', '.ct-view li[style*="--series-color:#1F5BFF" i] .ct-read-value b{color:#7FA0FF!important}', '.ct-view .ct-line[style*="#1F5BFF" i]'];
  const miss = need.filter(x => !di.includes(x));
  const leak = ['about.html', 'guide.html', 'loan-limit.html', 'first-job-budget.html'].filter(f => dk(read(f)).includes('ct-view'));
  const colors = /var COLORS = \['#1F5BFF', '#192332', '#5972AD'\];/.test(html);
  ok(!miss.length && !leak.length && colors, 'v427 비교 가격 흐름 다크 색 — 2번 #192332 → #C9D1DD · 1번 선 #3366FF · 1·3번 금액 밝힘(index.html 다크 덩어리에만 · 밝은 색 COLORS 그대로)', JSON.stringify({ miss, leak, colors }));
}
// 115) v428 — PC 입력 화면 가운데 한 칸: 960px 이상에서만 · 줄 번호 규칙(:has(#entryBack232))까지 덮음 · 색 없음
{
  const b428 = ((html.match(/<style id="v428-entry-center">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const good = /^<style id="v428-entry-center">\s*@media\(min-width:960px\)\{/.test(b428)
    && /\[data-v208-tab="entry"\] \.funnel\{grid-template-columns:minmax\(0,520px\);justify-content:center;column-gap:0\}/.test(b428)
    && /\.funnel:has\(#entryBack232\) \.v232-intro\{grid-column:1;grid-row:auto;position:static/.test(b428)
    && /\.funnel:has\(#entryBack232\) #crows\{grid-column:1;grid-row:auto\}/.test(b428) && /\.funnel:has\(#entryBack232\) #dock\{grid-column:1;grid-row:auto\}/.test(b428)
    && !/#[0-9a-fA-F]{3,8}\b|rgb|color|conditions/.test(b428)
    && html.indexOf('<style id="v428-entry-center">') < html.indexOf('<style id="v401-dark">');
  ok(good, 'v428 PC 입력 화면 가운데 한 칸(최대 520px) — 960px 이상만 · :has(#entryBack232) 줄 번호까지 덮음 · 색 · 내 조건 탭 안 건드림');
}
// 116) v429 — PC 결과 화면 「더 알아보기」를 왼쪽 칸으로: 1025px 이상 · .mv429일 때만 · 색 없음 · 고정(sticky) 안 씀
{
  const c429 = ((html.match(/<style id="v429-result-more">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const j429 = ((html.match(/<script id="v429-result-more">[\s\S]*?<\/script>/) || [])[0] || '');
  const good = /@media \(min-width:1025px\)\{\s*html:not\(#yk429\):not\(#yk429b\) body\.yk208 #app#app #viewAnswer\.mv429>#viewNext>#more341\{grid-column:1!important;grid-row:2 \/ span 4!important;align-self:start!important;margin-top:var\(--mo429,0px\)!important\}/.test(c429)
    && !/sticky|#[0-9a-fA-F]{3,8}\b|rgb|color/.test(c429)
    && /rightH>leftH\+120/.test(j429) && /window\.innerWidth>=1025/.test(j429) && /classList\.toggle\('mv429', on\)/.test(j429) && !/fetch\(|localStorage|track\(/.test(j429)
    && html.indexOf('<script id="v429-result-more">') < html.indexOf('<style id="v401-dark">') && html.indexOf('<script id="v429-result-more">') > html.indexOf('ENGINE END');
  ok(good, 'v429 PC 결과 화면 — 오른쪽 칸이 120px 넘게 길 때만 「더 알아보기」를 왼쪽 칸 저장/공유 아래로(1025px 이상 · 색 · 고정 없음 · 조회 없음)');
}
// 117) v430 — 「서울 25개 구 보기」 예상 집값 ±5% 거래 단지 표: 받은 거래만 읽음(조회 · 금액 로그 없음) · 면적 탭 3개 · 구마다 3곳 · 실패 구는 0곳으로 세지 않음 · 「추천」 없음 · 이미지는 밝게
{
  const j430 = ((html.match(/<script id="v430-reach-table">[\s\S]*?<\/script>/) || [])[0] || '');
  const c430 = ((html.match(/<style id="v430-reach-table">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const code430 = j430.replace(/\/\*[\s\S]*?\*\//g, '');
  const tracks = [...code430.matchAll(/tr\('([a-z_]+)', \{([^}]*)\}/g)].map(m => m[1] + ':' + m[2]);
  const good = /var LO = 0\.95, HI = 1\.05, PER_GU = 3;/.test(code430)
    && /a <= 60;/.test(code430) && /a > 60 && a <= 85;/.test(code430) && /a > 85;/.test(code430)
    && /r\.st\.state === 'failed'\)\{ out\.failed\.push\(nm\); return; \}/.test(code430) && /거래가 없다는 뜻이 아니에요/.test(code430)
    && /if\(!m\.ok\) return;/.test(code430)
    && !/fetch\(|XMLHttpRequest|localStorage|sessionStorage|추천|유망|저평가|싸다|살 만/.test(code430)
    && tracks.length === 2 && tracks.every(t => /^reach_table_(save:\s*tab:cur, took: sec < 2 \? 'under2s'|tab:\s*tab:cur\s*)/.test(t)) && !/amount|budget|price/i.test(tracks.join(''))
    && /doc\.documentElement\.classList\.add\('yk-light'\)/.test(code430) && /is-img430/.test(code430)
    && /data-tb430="' \+ x\.k \+ '" aria-pressed=/.test(code430) && /data-html2canvas-ignore="true">' \+ CLS\.map/.test(code430)
    && /국토교통부 실거래 기준\(해제 거래 제외\) · 최근 거래가이며 지금 나와 있는 매물 가격이 아니에요/.test(code430)
    && /isInAppBrowser\(navigator\.userAgent\)\) return preview\(\);/.test(code430) && /matchMedia\('\(pointer:coarse\)'\)\.matches\) return preview\(\);/.test(code430)
    && /document\.addEventListener\('reach328:paint', paint\);/.test(code430)
    && /setTimeout\(function\(\)\{ try\{ document\.dispatchEvent\(new Event\('reach328:paint'\)\); \}catch\(e\)\{\} \}, 0\);/.test(html)
    && /window\.__reach328 = \{ data:function\(\)\{ var rows = build\(\); return \{ status:R\.status, visible:visible\(\), months:R\.months, rows:rows, phrase:budgetPhrase\(rows\), nMonths:nMonths\(\) \}; \} \};/.test(html)
    && c430.length > 0 && !/font-size:(?!(?:13|14|16|17|19|26|30)px)[^;}]+|\d\.5px/.test(c430)
    && html.indexOf('<script id="v430-reach-table">') > html.indexOf('ENGINE END') && html.indexOf('<script id="v430-reach-table">') < html.indexOf('<style id="v401-dark">');
  ok(good, 'v430 25개 구 보기 단지 표 — 예상 집값 95%~105% · 면적 탭 60이하/60~85/85초과 · 구마다 3곳 · 실패 구 따로 적음 · 조회 · 금액 로그 · 「추천」 없음 · 이미지 밝게 · 인앱/터치는 미리보기');
}
// 118) v431 — 단지 표 다듬기: 저장 그림 복제본은 iPhone 글자 자동 확대 끔 · 금액 범위 둘째 줄 · 단 묶음 flow-root(두 단 첫 줄 맞춤) · PC 960px 이상 두 단
{
  const j431 = ((html.match(/<script id="v430-reach-table">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const c431 = ((html.match(/<style id="v430-reach-table">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const good = /onclone:function\(doc\)\{ doc\.documentElement\.classList\.add\('yk-light'\);\s*doc\.documentElement\.style\.setProperty\('-webkit-text-size-adjust', '100%'\); doc\.documentElement\.style\.setProperty\('text-size-adjust', '100%'\);/.test(j431)
    && /'<span class="tb430-range">범위 ' \+ won\(Math\.round\(T\.budget \* LO\)\)/.test(j431) && !/' \(' \+ won\(/.test(j431)
    && /\.tb430-range\{display:block\}/.test(c431) && /\.tb430-cols\{display:flow-root\}/.test(c431)
    && /@media \(min-width:960px\)\{\s*html body\.yk208 #app #reach328 \.tb430:not\(\.is-img430\) \.tb430-cols\{column-count:2;column-gap:40px\}\s*html body\.yk208 #app #reach328 \.tb430:not\(\.is-img430\) \.tb430-gu\{break-inside:avoid;margin:0 0 20px\}/.test(c431)
    && !/#[0-9a-fA-F]{3,8}\b[^}]*\}\s*$/.test(c431.slice(c431.indexOf('.tb430-range')));
  ok(good, 'v431 단지 표 — 저장 그림 iPhone 글자 자동 확대 끔 · 금액 범위 둘째 줄 · 두 단 첫 줄 맞춤(flow-root) · PC 960px 이상 두 단(색 없음)');
}
// 119) v432 — 단지 표 처음 탭: 고르기 전에는 곳 수가 가장 많은 탭(같으면 60~85㎡) · 고른 뒤에는 그 탭 유지 — 60~85㎡ 고정 기본값 없음
{
  const j = ((html.match(/<script id="v430-reach-table">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const good = /var cur = null, picked = false, BUSY = false;/.test(j)
    && /function autoTab\(T, now, chose\)\{\s*var best = \['m', 's', 'l'\]\.reduce\(function\(a, k\)\{ return count\(T\.byCls\[k\]\) > count\(T\.byCls\[a\]\) \? k : a; \}, 'm'\);/.test(j)
    && /cur = autoTab\(T, cur, picked\);/.test(j) && /cur = t\.dataset\.tb430; picked = true; tr\('reach_table_tab'/.test(j)
    && !/T\.byCls\.m\.length \? 'm'/.test(j) && /window\.__reach430 = \{ paint:paint, tableData:tableData, autoTab:autoTab \};/.test(j);
  ok(good, 'v432 단지 표 처음 탭 — 고르기 전 곳 수 최다(동률 60~85㎡) · 고른 탭 유지 · 고른 탭이 비면 최다 탭');
}
// 120) v433 — 넓은 화면에서도 계산 전(탭 hidden)에는 탭을 숨김: v399 PC 탭 규칙의 display:flex!important보다 센 [hidden] 규칙
{
  const c433 = ((html.match(/<style id="v433-pc-nav-hidden">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '').trim();
  const good = /^<style id="v433-pc-nav-hidden">\s*html:not\(#yk433\):not\(#yk433b\) body\.yk208 #v208Nav#v208Nav\[hidden\]\{display:none!important\}\s*<\/style>$/.test(c433)
    && html.indexOf('<style id="v433-pc-nav-hidden">') > html.indexOf('<style id="v399-pc-nav">') && html.indexOf('<style id="v433-pc-nav-hidden">') < html.indexOf('<style id="v401-dark">')
    && /nav\.hidden=!has;/.test(html);
  ok(good, 'v433 넓은 화면 계산 전 탭 숨김 — [hidden] 규칙(아이디 4 + 속성)이 v399 display:flex!important보다 셈 · v399 뒤 · 다크 앞');
}
// 121) v434 — 지도 구 · 동 알약: 범위 안 거래가 있으면 말풍선이 MAP_MAX(60)에 잘렸어도 「누르면 확대」(그곳 거래를 먼저 올려 다시 그린 뒤 확대) ·
//   동네 시세 시트 곳 수 = 범위 안 단지 수(inCount) · 목록 「지도에서 보기」도 잘린 단지면 「위치를 못 찾음」이라 하지 않고 먼저 올려 다시 찾음
{
  const a = html.indexOf('async function paintMap()'), b = html.indexOf('const LEVEL_BOX', a);
  const pm = a > 0 && b > a ? html.slice(a, b) : '';
  const bad = [];
  if (!/let focusArea = null, pendingGroup = null, focusRetry = null;/.test(html)) bad.push('상태');
  if (!/if \(!keepView\) focusArea = null;[\s\S]{0,400}if \(focusHit\) all = all\.filter\(focusHit\)\.concat\(all\.filter\(\(d\) => !focusHit\(d\)\)\);\s*const MAP_MAX = 60;/.test(pm)) bad.push('먼저 올림(MAP_MAX 앞 · 처음 범위면 비움)');
  if (!/먼저 \$\{deals\.length\}곳만 지도에 표시해요/.test(pm)) bad.push('잘림 안내');
  if (!/if \(pendingGroup\) \{[\s\S]{0,500}zoomTo\(hit && hit\.group\.items\.length \? hit\.group : \{ items: \[\], center: pg\.center \}\);/.test(pm)) bad.push('다시 그린 뒤 확대');
  const og = (html.match(/function openGroup\(group, nextFloor\) \{[\s\S]*?\n  \}/) || [''])[0];
  if (!og || !/paintMap\(true\);/.test(og) || /fetch\(|apt-price|fetchOne/.test(og)) bad.push('openGroup(화면 유지 · 조회 없음)');
  if (!/\(onDeal\(\) && \(group\.items\.length \|\| group\.inCount\) \? '누르면 확대' : '누르면 상세'\)/.test(html)) bad.push('알약 이름(확대)');
  if (!/if \(layer === 'deal' && \(group\.items\.length \|\| group\.inCount\)\) openGroup\(group, group\.level === 'gu' \? 'dong' : 'deal'\);/.test(html)) bad.push('알약 누름');
  if (!/const inN = group\.inCount \|\| group\.items\.length;[\s\S]{0,200}거래된 단지 \$\{inN\}곳/.test(html) || /거래된 단지 \$\{group\.items\.length\}곳/.test(html)) bad.push('시트 곳 수');
  if (!/const inRange = mapDeals\(\)\.find\(\(x\) => dealSameKey\(x\) === key\);\s*const d = focusRetry === key \? null : inRange;/.test(html)) bad.push('지도에서 보기');   // v435 — 범위 안 판정(inRange)을 이유 문구에도 쓰도록 한 줄로 나눔(뜻 그대로)
  ok(!bad.length, 'v434 지도 알약 — 범위 안 거래가 있으면 말풍선이 60곳에 잘린 구 · 동도 「누르면 확대」(그곳 먼저 올려 화면 유지한 채 다시 그림 · 조회 없음) · 동네 시세 시트 곳 수 = 범위 안 단지 · 「지도에서 보기」 잘린 단지 다시 찾음', bad.join(', '));
}
// 122) v435 — 25개 구 단지 표 → 단지 줄을 누르면 그 구 실거래 지도에서 그 단지(둘러보기 v345 + showKey) · 지도에 없으면 실제 이유 · 저장 그림 모양 그대로
{
  const bad = [];
  const c435 = ((html.match(/<style id="v435-table-open">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const s435 = ((html.match(/<script id="v435-table-open">[\s\S]*?<\/script>/) || [])[0] || '');
  const at = html.indexOf('<script id="v435-table-open">');
  if (!(at > html.indexOf('<script id="v430-reach-table">') && at > html.indexOf('ENGINE END') && at < html.indexOf('<style id="v401-dark">'))) bad.push('자리(v430 뒤 · 엔진 밖 · 다크 앞)');
  if (!/\.tb435-go\{display:inline;margin:0;padding:0;border:0;background:none;color:inherit;font:inherit;/.test(c435) || !/\.tb435-go::after\{content:'';position:absolute;inset:0\}/.test(c435) || !/\.tb435-go:active\{filter:none;transform:none\}/.test(c435)) bad.push('단추 모양(물려받음 · 줄 전체 · :active filter 끔)');
  if (/#[0-9A-Fa-f]{3,6}/.test(c435.replace(/#2458FF/g, '')) || /\.5px/.test(c435)) bad.push('새 색 · 0.5px');
  if (!/data-html2canvas-ignore', 'true'\);[\s\S]{0,80}단지를 누르면 그 구 실거래 지도에서 그 거래를 보여 줘요\./.test(s435)) bad.push('안내 줄(그림 제외)');   // v439 — 시트가 누른 거래로 열려 「범위 차이」 문장을 뺌
  if (!/window\.__yk357\.show\('mine'\)/.test(s435) || !/B\.enter\(code\)/.test(s435) || !/window\.__ykMap\.showKey\(key[,)]/.test(s435)) bad.push('길(내 지역 · 둘러보기 · showKey)');
  if (/fetch\(|apt-price|apt-reach|fetchOne|fetchDeals\(/.test(s435)) bad.push('직접 조회');
  if (!/tr\('reach_table_open', \{ tab:on \? on\.dataset\.tb430 : '' \}\)/.test(s435) || /tr\('reach_table_open'[^)]*(amount|code|name|price)/.test(s435)) bad.push('사용 로그(탭만)');
  if (!/showKey: \(k(, pick)?\) => \{[\s\S]{0,700}if \(mode === 'map'\) paintMap\(placed\.length > 0\); else setMode\('map'\);/.test(html)) bad.push('showKey(이미 지도면 바로 다시 그림)');   // v439 — showKey(k, pick)로 고른 거래를 받음(뜻 그대로)
  if (!/이 단지는 지금 고른 필터에 맞지 않아 지도에 없어요\./.test(html) || !/밖이라 지도에 없어요\./.test(html) || !/if \(pendingFocus\) \{ const k = pendingFocus; pendingFocus = null; focusKey\(k\); \}   \/\* v435/.test(html)) bad.push('지도에 없는 이유');
  ok(!bad.length, 'v435 25개 구 단지 표 — 단지 줄 누르면 그 구 실거래 지도에서 그 단지(둘러보기 · showKey · 직접 조회 없음 · 로그는 탭만) · 단추는 글자 그대로 물려받음(그림 모양 그대로) · 지도에 없으면 필터/범위/주소 이유', bad.join(', '));
}
// 123) v436 — 입력 화면 진행 막대 다크: 생성기 예외로 트랙은 바탕보다 밝게(#23282F) · 채움 #3366FF — index.html 다크 덩어리에만 · 밝은 색 그대로
{
  const dk = h => ((h.match(/<style id="v401-dark">[\s\S]*?<\/style>/) || [])[0] || '');
  const di = dk(html), tool = read('tools/dark.mjs');
  const bad = [];
  if (!di.includes('#entryProgress233 .ep233-track{background:#23282F!important}') || !di.includes('#entryProgress233 .ep233-track i{background:#3366FF!important}')) bad.push('다크 덩어리');
  if (!/\['#entryProgress233 \.ep233-track', 'background:#23282F!important', 'entryProgress233'\]/.test(tool)) bad.push('생성기 예외');
  if (['about.html', 'guide.html', 'loan-limit.html'].some(f => dk(read(f)).includes('entryProgress233'))) bad.push('안내 페이지로 샘');
  if (!/html body\.yk208 #app \.ep233-track\{height:3px;margin-top:8px;background:#E1E5EB\}/.test(html) || !/html body\.yk208 #app \.ep233-track i\{display:block;height:100%;background:#2458FF;/.test(html)) bad.push('밝은 색');
  ok(!bad.length, 'v436 입력 진행 막대 다크 — 트랙 #23282F(바탕보다 밝게) · 채움 #3366FF · index.html 다크 덩어리에만 · 밝은 색 #E1E5EB · #2458FF 그대로', bad.join(', '));
}
// 124) v437 — 지도를 화면 유지로 다시 그릴 때(주변 지역 · 목록 변화) 열린 단지 시트를 지킴: 같은 거래면 새 말풍선에 다시 잇고, 빠졌거나 바뀌었으면 닫음 · 처음 범위로 맞추는 그림 · 동네 시세 시트는 지금처럼 닫음
{
  const a = html.indexOf('async function paintMap()'), b = html.indexOf('const LEVEL_BOX', a), pm = a > 0 && b > a ? html.slice(a, b) : '';
  const bad = [];
  if (!/function clearOverlays\(keepSheet\) \{[\s\S]{0,700}if \(!keepSheet\) closeSheet\(false\);/.test(html)) bad.push('clearOverlays');
  if (!/const openDeal = detail && !detail\.hidden && sheetBody && !sheetBody\.querySelector\('\.yk-area-fit'\) \?/.test(pm) || !/const keep = keepView && openDeal \?/.test(pm) || !/clearOverlays\(!!keep\);/.test(pm)) bad.push('지킬 시트 판정(화면 유지 · 단지 시트만)');
  if (!/if \(keep && keptSheet === keep\) \{[\s\S]{0,400}\['amountMan', 'areaM2', 'y', 'm', 'd'\]\.every[\s\S]{0,600}if \(same( \|\| pinnedOk)?\) \{ activeLabel = p\.button; p\.button\.classList\.add\('is-active'\);[^}]*\} else closeSheet\(false\);/.test(pm)) bad.push('다시 잇기 · 닫기');   // v439 — 고른 거래로 연 시트(pinnedOk)도 다시 이음(같은 거래 · 닫기 규칙 그대로)
  if (!/if \(keep && keptSheet === keep\) \{ keptSheet = null; closeSheet\(false\); \}/.test(pm)) bad.push('그릴 거래 없음');
  if (/track\('deal_detail_open'/.test(pm)) bad.push('다시 이을 때 로그');
  ok(!bad.length, 'v437 지도 다시 그릴 때 단지 시트 지킴 — 화면 유지 그림에서만 · 같은 거래면 새 말풍선에 다시 잇기(로그 없음) · 빠졌거나 바뀌면 닫기 · 그릴 거래 없으면 닫기', bad.join(', '));
}
// 125) v439 — 25개 구 단지 표에서 누른 「그 거래」(금액 · 면적 · 거래일)로 지도 시트를 엶 · 못 찾으면 가장 최근 거래 + 사실 한 줄 · 고른 거래로 연 시트도 화면 유지 그림에서 지킴
{
  const s435 = ((html.match(/<script id="v435-table-open">[\s\S]*?<\/script>/) || [])[0] || '');
  const bad = [];
  if (!/b\.dataset\.amt = L\.amountMan; b\.dataset\.area = L\.areaM2; b\.dataset\.ymd = \[L\.y, L\.m, L\.d\]\.join\('-'\);/.test(s435) || !/window\.__ykMap\.showKey\(key, \{ amountMan:Number\(b\.dataset\.amt\), areaM2:Number\(b\.dataset\.area\), y:ymd\[0\], m:ymd\[1\], d:ymd\[2\] \}\)/.test(s435)) bad.push('표 → 고른 거래');
  if (!/showKey: \(k, pick\) => \{ if \(!k\) return; pendingFocus = k; focusPick = pick \? Object\.assign\(\{ key: k \}, pick\) : null;/.test(html)) bad.push('showKey(pick)');
  if (!/function sameDeal\(a, b\) \{ return !!\(a && b\) && Number\(a\.amountMan\) === Number\(b\.amountMan\) && Math\.abs\(Number\(a\.areaM2\) - Number\(b\.areaM2\)\) < 0\.05 && \['y', 'm', 'd'\]\.every/.test(html)) bad.push('같은 거래 판정');
  if (!/const pick = focusPick && focusPick\.key === key \? focusPick : null; focusPick = null;\s*const chosen = pick \? mapPool\(\)\.find\(\(x\) => dealSameKey\(x\) === key && sameDeal\(x, pick\)\) : null;/.test(html) || !/showDetail\(chosen \|\| p\.deal, p\.button\);/.test(html)) bad.push('focusKey 고른 거래');
  if (!/if \(pick && !chosen && miss\) \{ miss\.textContent = '누른 거래를 이 구 최근 거래에서 찾지 못해 이 단지의 가장 최근 거래를 보여 줘요\.';/.test(html)) bad.push('못 찾음 한 줄');
  if (!/const pinnedOk = !!\(p && keep\.pinned && mapPool\(\)\.some\(\(x\) => dealSameKey\(x\) === keep\.key && sameDeal\(x, keep\.deal\)\)\);/.test(html) || !/sheetDeal = null; sheetPinned = false;   \/\* v439 \*\//.test(html)) bad.push('시트 지키기(고른 거래)');
  ok(!bad.length, 'v439 표에서 누른 그 거래로 시트 — 표 줄 거래(금액 · 면적 · 거래일)를 showKey로 넘김 · 같은 거래 찾아 시트 · 못 찾으면 가장 최근 거래 + 사실 한 줄 · 고른 거래 시트도 다시 그릴 때 지킴', bad.join(', '));
}
// 126) v440 — 「내 조건」 파란 카드: 보이는 비교함 줄이 하나도 없으면(v416이 「그대로」를 숨김 · 비교함 빔) 목록 칸(구분선 · 여백)도 숨김 · 다크 앞 · 새 색 없음
{
  const blk = (html.match(/<style id="v440-cp-empty">[\s\S]*?<\/style>/) || [''])[0], body = blk.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!/html:not\(#yk416\):not\(#yk416b\) body\.yk208 #app#app #condPreview \.cp-cmp:not\(:has\(>li:not\(\.cp-same416\)\)\)\{display:none!important\}/.test(body)) bad.push('규칙');
  if (/#[0-9A-Fa-f]{3,6}\b|rgba?\(/.test(body.replace(/#yk416b?|#app/g, ''))) bad.push('색');
  const at = html.indexOf('<style id="v440-cp-empty">');
  if (!(at > html.indexOf('<script id="v416-tidy">') && at < html.indexOf('<style id="v401-dark">'))) bad.push('자리(v416 뒤 · 다크 앞)');
  if (!/d\.classList\.toggle\('cp-same416', !!same\);/.test(html)) bad.push('v416 숨김 그대로');
  ok(!bad.length, 'v440 내 조건 카드 — 보이는 비교함 줄이 없으면 목록 칸(구분선 · 여백)도 숨김 · v416 뒤 · 다크 앞 · 새 색 없음', bad.join(', '));
}
// 127) v441 — 다른 구를 둘러보는 중이면 지도 칸 맨 위 한 줄(「○○구 둘러보는 중 · △△구로 돌아가기」) · 돌아가기는 둘러보기 머리 단추를 그대로 누름 · 조회 · 기록 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v441-browse-line">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v441-browse-line">[\s\S]*?<\/script>/) || [])[0] || '');
  const bad = [];
  const at = html.indexOf('<script id="v441-browse-line">');
  if (!(at > html.indexOf("bar.id = 'browse345'") && at < html.indexOf('<style id="v401-dark">'))) bad.push('자리(v345 뒤 · 다크 앞)');
  if (!/panel\.insertBefore\(line, panel\.firstChild\);/.test(sc) || !/var on = !bar\.hidden && !!window\.YK_BROWSE && !!head && !!back;/.test(sc)) bad.push('지도 칸 맨 위 · 둘러볼 때만');
  if (!/btn\.addEventListener\('click', function\(\)\{ var x = bar\.querySelector\('\.b345-back'\); if\(x\) x\.click\(\); \}\);/.test(sc)) bad.push('돌아가기 = 머리 단추');
  if (/fetch\(|apt-price|apt-reach|track\(|localStorage/.test(sc)) bad.push('조회 · 기록');
  if (!/\.b441-line\{display:flex;[^}]*background:#EEF3FF;color:#192332\}/.test(st) || !/\.b441-line button\{flex:none;min-height:44px;/.test(st) || /\.5px/.test(st)) bad.push('모양(머리와 같은 색 · 누름 44px)');
  ok(!bad.length, 'v441 둘러보기 한 줄 — 지도 칸 맨 위 · 둘러볼 때만 · 돌아가기는 머리 단추 그대로 · 조회 · 기록 없음 · 다크 앞', bad.join(', '));
}
// 128) v442 — POLICY 점검(2026.12.06): 일시적 2주택 취득세 처분기한 = 두 집 모두 조정대상지역이면 2년 · 아니면 3년(지방세법 시행령 제28조의5 · 대통령령 제36736호) · 화면 문구가 새 집 지역에 맞춰 말함 · 갈아타기 글 2편 · 서민 상한 8억 · 85㎡ 출처
{
  const vm = await import('node:vm');
  const bad = [];
  const p = html.indexOf('const POLICY'), st = html.indexOf('>', html.lastIndexOf('<script', p)) + 1, en = html.indexOf('ENGINE END');
  const a = html.indexOf('function houseEchoText('), b = html.indexOf('/* 지금 고른 pick', a);
  const c = vm.createContext({});
  vm.runInContext(html.slice(st, en) + '*/;var S={houseStatus:"multi",ownCount:1,disposePlan:true,sgg:null};' + (a > 0 && b > a ? html.slice(a, b) : 'function houseEchoText(){return ""}') + ';globalThis.__={POLICY,S,houseEchoText,zoneFromSgg};', c);
  const { POLICY, S, houseEchoText, zoneFromSgg } = c.__;
  if (!(POLICY.dispose && POLICY.dispose.years === 3 && POLICY.dispose.yearsBothReg === 2)) bad.push('POLICY.dispose 3년 · 두 집 조정 2년');
  if (POLICY.seomin.priceCap !== 800000000) bad.push('서민 상한 8억');
  const pol = html.slice(p, html.indexOf('\n};', p));
  if (/미확인/.test(pol)) bad.push('POLICY 안 「미확인」 남음');
  if (!/대통령령 제36736호\(2026\.9\.30 공포 · 10\.1 시행\)/.test(pol) || !/확인일 : 2026\.12\.06/.test(pol)) bad.push('dispose 출처 · 확인일');
  if (!/농어촌특별세법 제4조 제11호/.test(pol)) bad.push('85㎡ 출처');
  const say = sgg => { S.sgg = sgg; return houseEchoText(); };
  const zs = ['11440','28200','30170'].map(zoneFromSgg).join(',');
  if (zs !== 'reg,metro,other') bad.push('예시 구 지역 ' + zs);
  const t1 = say('11440'), t2 = say('28200'), t3 = say('30170'), t4 = say(null);
  if (!t1.startsWith('종전 집도 규제지역이면 2년, 아니면 3년 안에 팔면')) bad.push('규제지역 새 집: ' + t1);
  if (!t2.startsWith('종전 집을 3년 안에 팔면') || !t3.startsWith('종전 집을 3년 안에 팔면')) bad.push('비규제 새 집: ' + t2 + ' / ' + t3);
  if (!t4.startsWith('종전 집을 3년(새 집과 종전 집이 모두 규제지역이면 2년) 안에 팔면')) bad.push('지역 전: ' + t4);
  if (![t1,t2,t3,t4].every(x => x.endsWith('못 팔면 차액을 다시 내요.'))) bad.push('추징 문장');
  const sh = read('switch-home.html'), tm = read('switch-home-timing.html');
  if (!sh.includes('대출은 6개월, 취득세는 2년 또는 3년입니다.') || !sh.includes('기존 집도 조정대상지역이면 2년<br>아니면 3년') || !sh.includes('대통령령 제36736호(2026.9.30 공포 · 10.1 시행) 부칙 제2조 · 확인일 2026.12.6.')
      || !sh.includes('2026년 8월 26일까지 새 집 매매계약을 맺고 계약금을 낸 사실이 서류로 확인되는 경우는 3년입니다.') || /3년 안에 팖|기존 집을 3년 안에 팔면|취득세의 처분 기한은 <strong>3년<\/strong>/.test(sh)) bad.push('switch-home');
  if (!tm.includes('종전 집과 새 집이 모두 조정대상지역이면 2년, 아니면 3년 안에 종전 집 처분') || /\(3년 안에 종전 집 처분\)/.test(tm)) bad.push('switch-home-timing');
  ok(!bad.length, 'v442 처분기한 — POLICY 3년 · 두 집 조정 2년(시행령 제28조의5 · 2026.10.1) · 화면 문구 새 집 지역별 · 갈아타기 글 2편 · 서민 상한 8억 · POLICY 미확인 0', bad.join(' | '));
}
// 129) v443 — 실거래 지도 화면 가득(오너 결정 2026-12-06 · 시안 승인): PC = 왼쪽 목록(430 · 1열) + 오른쪽 지도 고정(머리줄 아래 ~ 화면 끝 · 아래 탭이 떠 있는 폭이면 그 위) · 지도 보기에서 「목록 | 지도」 숨김
//      휴대폰 = 지도 보기에서 「실거래」 제목 · 전환 줄 빼고 지도를 화면 끝까지 · 「목록으로 보기 · 단지 N곳 ›」(목록 탭을 그대로 누름) · 「대출 규칙이 달라…」 표는 「거래 분포 자세히」 안으로
//      ⚠ fixed가 #viewDeals 기준으로 잡히지 않게 실거래 화면 나타남 효과를 투명도만(transform 없음) · 「서울 25개 구」 보기 · 다른 탭이면 끔 · 조회 · 기록 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v443-map-screen">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v443-map-screen">[\s\S]*?<\/script>/) || [])[0] || '');
  const bad = [];
  const P = 'html:not(#y443):not(#y443b) body.yk208';
  if (!(html.indexOf('<script id="v443-map-screen">') > html.indexOf('<script id="v441-browse-line">') && html.indexOf('<script id="v443-map-screen">') < html.indexOf('<style id="v401-dark">'))) bad.push('자리(v441 뒤 · 다크 앞)');
  const kf = (st.match(/@keyframes v443-fade\{[^}]*\}[^}]*\}/) || [''])[0];
  if (!kf || /transform|translate/.test(kf) || !st.includes(P + ' #app#app #viewDeals.rview:not([hidden]){animation-name:v443-fade}')) bad.push('나타남 효과 투명도만');
  const pc = (st.match(/@media\(min-width:960px\)\{([\s\S]*?)\n\}/) || ['', ''])[1];
  if (!/\.v443-map #app#app #dealMapPanel\{position:fixed!important;[^}]*top:var\(--v443-top,64px\)!important;left:var\(--v443-left,594px\)!important;right:0!important;bottom:var\(--v443-bottom,0px\)!important/.test(pc)) bad.push('PC 지도 고정');
  if (!/\.v443-map #app#app #viewDeals\{width:430px!important/.test(pc) || !/\.v443-map #app#app #viewDeals #dealList\{grid-template-columns:minmax\(0,1fr\)!important\}/.test(pc) || !/\.v443-map #app#app #viewDeals #dealViewBar\{display:none!important\}/.test(pc)) bad.push('PC 왼쪽 칸 · 1열 · 전환 숨김');
  const mo = (st.match(/@media\(max-width:959px\)\{([\s\S]*?)\n\}/) || ['', ''])[1];
  if (!/\.v443-map #app#app #viewDeals>\.v283-page-head\{display:none!important\}/.test(mo) || !/\.v443-map #app#app #viewDeals \.deal-viewrow\{display:none!important\}/.test(mo)) bad.push('휴대폰 제목 · 전환 줄');
  if (!/\.v443-map #app#app #dealMapPanel\{position:relative!important;[^}]*width:100vw!important;margin-left:calc\(50% - 50vw\)!important;height:max\(360px,calc\(100svh - var\(--v443-mt,300px\)\)\)!important\}/.test(mo)) bad.push('휴대폰 지도 화면 끝까지');
  if (!/\.v443-pill\{position:absolute;[^}]*min-height:44px;[^}]*font-size:16px;/.test(mo)) bad.push('목록 단추(누름 44 · 글자 16)');
  if (!st.includes(P + '.v443-map #app#app #viewDeals #dealCard:not(.v208-distribution-open) #dealDistribution .rt366{display:none!important}')) bad.push('기준 표 → 자세히 안');
  if (!/var on = !view\.hidden && !panel\.hidden && panel\.getClientRects\(\)\.length > 0;/.test(sc)) bad.push('켜는 조건(25개 구 · 다른 탭 끔)');
  if (!/var tab = document\.getElementById\('dealListTab'\); if\(tab\) tab\.click\(\);/.test(sc) || !/status \? status\.textContent\.trim\(\) : ''/.test(sc) || !/단지\\s\*\(\[\\d,\]\+\)\\s\*곳/.test(sc)) bad.push('목록 단추 = 목록 탭 · 글자는 지도 상태 문장');
  if (!/\['dealMapRange','dealMapLegend'\]/.test(sc) || !/var to = wide\.matches \? dock : foot;/.test(sc)) bad.push('범위 · 범례 칸 · 안내는 PC 칸 / 휴대폰 지도 아래');
  if (!/\.v443-map #app#app #viewDeals\{padding-bottom:var\(--v443-room,0px\)!important\}/.test(mo) || !/var room = Math\.max\(0, Math\.ceil\(mt - headBottom\(\) - 8 - \(document\.documentElement\.scrollHeight - cur - h\)\)\);/.test(sc)
      || !/mapNode\.addEventListener\('click', function\(e\)\{[\s\S]*?closest\('\.yk-map-label'\)[\s\S]*?\}, true\);/.test(sc)) bad.push('휴대폰 지도 올림 여유 · 단지 누르면 올림(잡는 단계)');
  if (/#dealMapPanel\{[^}]*border-(left|right|top|bottom):\d/.test(st)) bad.push('지도 카드 선(v394 선 없음)');
  if (/fetch\(|apt-price|apt-reach|track\(|localStorage|sessionStorage/.test(sc)) bad.push('조회 · 기록');
  if (/\.5px|font-size:15px|border-radius:16px/.test(st)) bad.push('스케일 밖');
  ok(!bad.length, 'v443 실거래 지도 화면 가득 — PC 왼쪽 목록 + 오른쪽 지도 고정 · 휴대폰 지도 화면 끝까지 · 목록 단추 · 기준 표는 자세히 안 · 나타남 투명도만 · 25개 구 끔 · 조회 · 기록 없음 · 다크 앞', bad.join(', '));
}
// 130) v444 — 글 목록 그림 카드(오너 결정 2026-12-07 · 첫 화면은 그대로 · v315 유지): 카드마다 그림 칸(주제 아이콘 + 제목 속 핵심 말 · aria-hidden) · PC 세 칸 · 휴대폰 왼쪽 아이콘 칸 48
//      핵심 말의 숫자는 그 카드 제목 · 요약에 있는 것만(새 수치 금지) · 아이콘 변수는 페이지 안에 정의 · 글 제목 · 주소 · 순서 그대로 · 다크 앞 · 스케일 안
{
  const art = read('articles.html');
  const st = ((art.match(/<style id="v444-cards">[\s\S]*?<\/style>/) || [])[0] || '');
  const stc = st.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !(art.indexOf('<style id="v444-cards">') > art.indexOf('<style id="v391-article">') && art.indexOf('<style id="v444-cards">') < art.indexOf('<style id="v401-dark">'))) bad.push('자리(v391 뒤 · 다크 앞)');
  const main = (art.match(/<main>[\s\S]*?<\/main>/) || [''])[0];
  const lis = [...main.matchAll(/<li>([\s\S]*?)<\/li>/g)].map(m => m[1]);
  const defined = new Set([...art.matchAll(/--ic-([a-z0-9-]+):url\(/g)].map(m => m[1]));
  const norm = s => s.replace(/<[^>]+>/g, '').replace(/[\s+]/g, '');
  let cards = 0;
  for (const li of lis) {
    const m = li.match(/^<span class="c444-thumb" style="--c444:var\(--ic-([a-z0-9-]+)\)" aria-hidden="true"><i><\/i><b>([^<]+)<\/b><\/span><a href="(\/[a-z0-9-]+)"><strong>([^<]+)<\/strong><\/a><p>([\s\S]*?)<\/p>$/);
    if (!m) { bad.push('카드 모양 ' + li.slice(0, 60)); continue; }
    cards++;
    const [, ic, key, href, title, sum] = m;
    if (!defined.has(ic)) bad.push('아이콘 정의 없음 ' + ic);
    const nums = key.match(/\d[\d,]*\s*(?:억\s*\d+\s*천|억|천|만원|%p|%|개\s*구|곳|년\s*\d+\s*월)?/g) || [];
    for (const n of nums) if (!norm(title + sum).includes(norm(n))) bad.push(`${href} 핵심 말 「${n}」이 제목 · 요약에 없음`);
  }
  if (cards !== 20 || cards !== lis.length) bad.push(`카드 ${cards}/${lis.length}`);
  const pc = (stc.match(/@media\(min-width:960px\)\{([\s\S]*?)\n\}/) || ['', ''])[1];
  if (!/\.list\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)!important/.test(pc) || !/\.list li\+li\{margin-top:0!important\}/.test(pc) || !/\.list li\{display:flex!important;flex-direction:column!important;align-items:stretch!important/.test(pc) || !/\.c444-thumb\{display:flex;[^}]*height:92px/.test(pc)) bad.push('PC 세 칸 · 띠 · 어긋남 고침');
  if (!/body main \.list li\{display:grid!important;grid-template-columns:48px minmax\(0,1fr\)!important/.test(stc) || !/\.c444-thumb>i\{grid-column:1;grid-row:1\/span 2;align-self:center;width:48px;height:48px/.test(stc) || !/\.list li>p\{grid-column:1\/-1;grid-row:3\}/.test(stc)) bad.push('휴대폰 아이콘 칸 48 · 요약 전체 폭');
  if (/\.5px|font-size:(?!var\()/.test(stc.replace(/font-size:var\(--t[0-8]\)/g, ''))) bad.push('글자 크기는 스케일 변수만 · .5px 없음');
  if (/<script/.test(st)) bad.push('스크립트 없음');
  ok(!bad.length, 'v444 글 목록 그림 카드 — 카드 20장 모두 그림 칸(아이콘 정의 · aria-hidden) · 핵심 말 숫자는 제목 · 요약에 있는 것만 · PC 세 칸(둘째 칸 8px 어긋남 고침) · 휴대폰 아이콘 칸 48 · 스케일 안 · 다크 앞', bad.join(', '));
}
// 131) v445 — 비교 탭 빈 화면 살리기(오너 결정 2026-12-08): 비교함이 3곳보다 적으면 비교 탭 아래에 「내 예산에 맞는 실거래」 최대 3줄(홈 대표 거래와 같은 __ykHeroRows)
//      줄마다 단지 · 금액 · 위치 · 예상 집값과의 차이 알약 · 「비교함에 담기」(기존 cmpBtnHtml · 기존 담기 흐름) · 3곳이 차면 숨김 · 새 조회 · 기록 없음 · cmpRender를 감싸서 잇기
//      + 다크 생성기 함정 잠금: 모든 페이지에서 <script> 안에 「<style」 글자가 없을 것(v443 주석의 <style id=…> 글자 때문에 tools/dark.mjs가 뒤 덩어리를 삼켜 v445 다크가 빠졌던 일)
{
  const st = ((html.match(/<style id="v445-cmp-picks">[\s\S]*?<\/style>/) || [])[0] || '');
  const stc = st.replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v445-cmp-picks">[\s\S]*?<\/script>/) || [])[0] || '');
  const scc = sc.replace(/\/\*[\s\S]*?\*\//g, '');
  const dark = ((html.match(/<style id="v401-dark">[\s\S]*?<\/style>/) || [])[0] || '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<script id="v445-cmp-picks">') > html.indexOf('<style id="v445-cmp-picks">') && html.indexOf('<script id="v445-cmp-picks">') < html.indexOf('<style id="v401-dark">'))) bad.push('자리(다크 앞)');
  const scn = scc.replace(/\s+/g, '');
  if (!/varprev=cmpRender;cmpRender=function\(\)\{varr=prev\.apply\(this,arguments\);try\{paint\(\);\}catch\(e\)\{\}returnr;\};/.test(scn)) bad.push('cmpRender 감싸기');
  if (!/if\(cmpLoad\(\)\.length>=CMP_MAX\)return;/.test(scn)) bad.push('3곳이면 숨김');
  if (!/window\.__ykHeroRows\(DEAL\.lastPrice\)/.test(scc)) bad.push('홈 대표 거래와 같은 줄');
  if (!/cmpBtnHtml\(x\)/.test(scc) || !/dealBudgetGapHtml\(/.test(scc)) bad.push('기존 담기 단추 · 차이 알약');
  if (!/<h3>내 예산에 맞는 실거래<\/h3>/.test(scc) || !/setAttribute\('aria-label',\s*'내 예산에 맞는 실거래'\)/.test(scc)) bad.push('제목 · 이름표');
  if (!/addEventListener\('deals:ready'/.test(scc)) bad.push('실거래 도착 뒤 다시 그림');
  if (/fetch\(|apt-price|apt-reach|track\(|localStorage|sessionStorage|추천|좋은|괜찮/.test(scc)) bad.push('조회 · 기록 · 평가 말');
  if (!/\.c445-gap\{[^}]*font-size:0!important/.test(stc) || !/\.c445-gap \.budget-delta\{[^}]*font-size:var\(--t7,13px\)!important/.test(stc)) bad.push('알약만 보이기(앞말 sr-only)');
  if (!/@media\(min-width:960px\)\{[\s\S]*?\.cmp445 li\{grid-template-columns:minmax\(0,1fr\) auto 200px;[\s\S]*?\.cmp445 \.cmp-save\{grid-column:3;/.test(stc)) bad.push('PC 단추 오른쪽 200 칸');
  if (/\.5px|border-radius:(?!20px|var\(--r-s,10px\))[^;}]+/.test(stc) || /font-size:(?!0!important|var\(--t[4-7],1\dpx\))/.test(stc)) bad.push('스케일 밖');
  if ((dark.match(/:not\(#c445\):not\(#c445b\) body\.yk208 #app#app \.cmp445[^{]*\{/g) || []).length < 8) bad.push('다크 짝(v401-dark)');
  for (const f of fs.readdirSync(ROOT).filter(f => f.endsWith('.html'))) {
    const h = read(f);
    for (const m of h.matchAll(/<script([^>]*)>([\s\S]*?)<\/script>/g)) if (/<style[\s>]/.test(m[2])) bad.push(`${f} 스크립트${m[1] || ''} 안 「<style」 글자(다크 생성기 함정)`);
  }
  ok(!bad.length, 'v445 비교 탭 「내 예산에 맞는 실거래」 — 비교함 3곳 미만이면 홈과 같은 실거래 3줄 · 기존 담기 단추 · 차이 알약 · PC 단추 200 칸 · 조회 · 기록 없음 · 다크 짝 · 스크립트 안 <style 글자 없음(전 페이지)', bad.join(', '));
}
// 132) v446 — 입력 진행 막대 마디(v445 다음 후보 2 「0%일 때 빈 줄처럼 보임」): 같은 막대에 마스크로 4px(--sp-1) 틈 · 마디 수 = aria-valuemax(5 · 대출 없이 3)
//      색 · 높이 · 채움 너비(count/total)는 그대로(v436 잠금이 지킴) · 조회 · 기록 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v446-progress-steps">[\s\S]*?<\/style>/) || [])[0] || '');
  const sc = ((html.match(/<script id="v446-progress-steps">[\s\S]*?<\/script>/) || [])[0] || '');
  const sx = st.replace(/\/\*[\s\S]*?\*\//g, ''), cx = sc.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v446-progress-steps">') < html.indexOf('<script id="v446-progress-steps">') && html.indexOf('<script id="v446-progress-steps">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(다크 앞)');
  if (!/#entryProgress233 \.ep233-track\{--ep446-n:5;-webkit-mask:linear-gradient\(90deg,#000 calc\(100% - var\(--sp-1\)\),transparent 0\) 0 0\/calc\(\(100% \+ var\(--sp-1\)\) \/ var\(--ep446-n\)\) 100% repeat-x;mask:/.test(sx)) bad.push('마스크 틈(--sp-1 · 마디 수 변수)');
  if (/background|height|width|color|#[0-9a-f]{3,6}(?!0)/i.test(sx.replace(/#000/g, '').replace(/-webkit-mask:[^;]*;|mask:[^;]*;/g, ''))) bad.push('색 · 높이 · 너비는 건드리지 않음');
  if (/\d+\.5px/.test(sx)) bad.push('0.5px 단위');
  if (!/getAttribute\('aria-valuemax'\)/.test(cx) || !/setProperty\('--ep446-n'/.test(cx) || !/attributeFilter:\['aria-valuemax'\]/.test(cx)) bad.push('마디 수 = aria-valuemax');
  if (/fetch\(|apiFetch|XMLHttpRequest|gtag\(|\btr\(|localStorage/.test(cx)) bad.push('조회 · 기록 없음');
  if (/<style[\s>]/.test(sc)) bad.push('스크립트 안 「<style」 글자');
  ok(!bad.length, 'v446 입력 진행 막대 마디 — 필수 칸 수(5 · 대출 없이 3)만큼 4px 틈으로 나눔 · 마디 수는 aria-valuemax · 색 · 높이 · 채움 그대로 · 조회 · 기록 없음 · 다크 앞', bad.join(', '));
}
// 133) v447 — PC 첫 화면 머리줄 메뉴(v445 다음 후보 2): 첫 화면(welcome232-on) · 1025 이상에서만 머리줄 오른쪽에 안내 페이지와 같은 세 링크(확장자 없는 주소)
//      그 밖(입력 화면 · 결과 뒤 · 1024 이하)은 숨김 · v399 PC 탭과 같은 글자 14 600 #465262 · 높이 44 · 스케일 안 · 스크립트 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v447-site-nav">[\s\S]*?<\/style>/) || [])[0] || '');
  const sx = st.replace(/\/\*[\s\S]*?\*\//g, '');
  const bar = ((html.match(/<div class="appbar" role="banner">[\s\S]*?<\/div>/) || [])[0] || '');
  const bad = [];
  if (!/<button class="wordmark" id="homeBtn"[^>]*>영끌계산기<\/button>\s*<nav class="v447-site-nav" id="siteNav447" aria-label="사이트 안내"><a href="\/guide">계산 방법<\/a><a href="\/articles">글 목록<\/a><a href="\/about">소개·문의<\/a><\/nav>/.test(bar)) bad.push('머리줄 마크업(로고 뒤 · 세 링크 · 확장자 없음)');
  if ((html.match(/id="siteNav447"/g) || []).length !== 1) bad.push('마크업 하나');
  if (!st || !(html.indexOf('<style id="v447-site-nav">') > html.indexOf('<style id="v446-progress-steps">') && html.indexOf('<style id="v447-site-nav">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v446 뒤 · 다크 앞)');
  if (!/html body\.yk208 #app#app \.appbar \.v447-site-nav\{display:none\}\s*@media \(min-width:1025px\)\{\s*html body\.yk208\.welcome232-on #app#app \.appbar \.v447-site-nav\{display:flex;/.test(sx)) bad.push('첫 화면 · 1025 이상에서만');
  if (sx.split('\n').filter(l => l.includes('.v447-site-nav') && !l.includes('.v447-site-nav{display:none}')).some(l => !l.includes('body.yk208.welcome232-on '))) bad.push('보이는 규칙은 모두 welcome232-on 아래');
  if (!/a\{display:inline-flex;align-items:center;height:44px;padding:0 var\(--sp-4\);border-radius:var\(--r-m\);color:#465262;font-size:var\(--t6\);font-weight:600;line-height:1\.4;/.test(sx)) bad.push('v399 탭과 같은 말(14 · 600 · #465262 · 44 · --r-m)');
  if (/\d+\.5px|font-size:\d/.test(sx)) bad.push('스케일 밖 글자 · 0.5px');
  if (/<script id="v447/.test(html)) bad.push('스크립트 없음');
  if (/href="[^"]*\.html"/.test(bar)) bad.push('.html 링크');
  ok(!bad.length, 'v447 PC 첫 화면 머리줄 메뉴 — 첫 화면 · 1025 이상에서만 계산 방법 · 글 목록 · 소개·문의(확장자 없는 주소 · 안내 페이지와 같은 이름) · v399 탭과 같은 글자 · 입력 · 결과 · 휴대폰 숨김 · 다크 앞', bad.join(', '));
}
// 134) v448 — 결과 화면 등장 연출(오너 선택 2026-12-09): 새 결과일 때만 홈 탭에서 숫자 떠오름 · 카드 차례 · 막대 채움 — 카운트업은 하지 않음(rollUpWon animate=false 결정 유지)
//      움직이는 것은 opacity · transform · clip-path뿐 · 움직임 줄이기면 끔 · 누르면 끝 상태 · 1초 안 · showResult 감싸기 · 조회 · 기록 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v448-result-reveal">[\s\S]*?<\/style>/) || [])[0] || '');
  const sc = ((html.match(/<script id="v448-result-reveal">[\s\S]*?<\/script>/) || [])[0] || '');
  const sx = st.replace(/\/\*[\s\S]*?\*\//g, ''), cx = sc.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v448-result-reveal">') > html.indexOf('<style id="v447-site-nav">') && html.indexOf('<script id="v448-result-reveal">') > html.indexOf('<style id="v448-result-reveal">') && html.indexOf('<script id="v448-result-reveal">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v447 뒤 · 다크 앞)');
  if (!/function rollUpWon\(el, target, animate\)\{\s*animate = false; \/\/ Show financial totals immediately; avoid transient inconsistent amounts\./.test(html)) bad.push('카운트업 끔(rollUpWon) 유지');
  if (/money-part|money-unit/.test(sx)) bad.push('억 · 만원을 따로 움직이지 않음(한 덩어리)');
  if (/textContent\s*=|innerHTML\s*=|nodeValue\s*=|richWon|formatWon|toLocaleString/.test(cx)) bad.push('숫자 글자를 쓰지 않음(카운트업 없음)');
  const kf = (sx.match(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g) || []).join('');
  const props = [...kf.matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]).filter(p => !['from', 'to'].includes(p));
  if ((kf.match(/@keyframes/g) || []).length !== 3 || props.some(p => !['opacity', 'transform', 'clip-path'].includes(p))) bad.push('움직이는 속성은 opacity · transform · clip-path뿐');
  if (!/@media \(prefers-reduced-motion:reduce\)\{[^}]*animation:none!important\}/.test(sx) || !/matchMedia\('\(prefers-reduced-motion: reduce\)'\)/.test(cx)) bad.push('움직임 줄이기면 끔');
  if (!/for\(const ev of \['pointerdown','keydown'\]\)document\.addEventListener\(ev,\(\)=>\{if\(timer\)stop\(\);\},true\);/.test(cx)) bad.push('누르면 끝 상태');
  if (!/timer=setTimeout\(stop,1000\)/.test(cx) || [...sx.matchAll(/(\d+)ms/g)].some(m => +m[1] > 600)) bad.push('1초 안');
  if (!/const orig=window\.showResult;\s*window\.showResult=function\(\)\{[\s\S]*?const r=orig\.apply\(this,arguments\);[\s\S]*?return r;\s*\};/.test(cx)) bad.push('showResult 감싸기');
  if (!/if\(!was\|\|priceText\(\)!==before\)play\(\);/.test(cx) || !/!shown\(\)\)return;/.test(cx)) bad.push('새 결과 · 홈 탭에서만');
  if (/fetch\(|apiFetch|XMLHttpRequest|gtag\(|\btr\(|track\(|localStorage/.test(cx)) bad.push('조회 · 기록 없음');
  if (/<style[\s>]/.test(sc)) bad.push('스크립트 안 「<style」 글자');
  ok(!bad.length, 'v448 결과 화면 등장 연출 — 새 결과 · 홈 탭에서만 숫자 떠오름 · 카드 차례 · 막대 채움 · 카운트업 없음(최종 금액만 보임) · opacity · transform · clip-path뿐 · 움직임 줄이기 끔 · 누르면 끝 · 1초 안 · 다크 앞', bad.join(', '));
}
// 135) v449 — 차트 톤 개편(오너 2026-12-13 「차트는 좀 더 진하거나 화려하게 · 애니메이션」 · 참고 화면 「이런 느낌」 · 시안 승인 「나머지 부분들도 적용해봐 전체적으로」)
//      거래가 흐름: 바닥 월 거래 건수 막대 · 최고/최저 · 고른 달 말풍선(원래 함수 감싸기만) · 자금/지출 막대 20px 그러데이션 · 분포 막대 공용 그러데이션 · 비교 추이 선 4
//      움직이는 것은 opacity · transform · clip-path뿐 · 움직임 줄이기 끔 · 누르면 끝 · 카운트업 없음 · 조회 · 기록 없음 · 다크 앞 · 막대 그러데이션에 범례 점 색
{
  const st = ((html.match(/<style id="v449-chart-tone">[\s\S]*?<\/style>/) || [])[0] || '');
  const sc = ((html.match(/<script id="v449-chart-tone">[\s\S]*?<\/script>/) || [])[0] || '');
  const sx = st.replace(/\/\*[\s\S]*?\*\//g, ''), cx = sc.replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v449-chart-tone">') > html.indexOf('<script id="v448-result-reveal">') && html.indexOf('<script id="v449-chart-tone">') > html.indexOf('<style id="v449-chart-tone">') && html.indexOf('<script id="v449-chart-tone">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v448 뒤 · 다크 앞)');
  if (!/function rollUpWon\(el, target, animate\)\{\s*animate = false; \/\/ Show financial totals immediately; avoid transient inconsistent amounts\./.test(html)) bad.push('카운트업 끔(rollUpWon) 유지');
  for (const f of ['trendChartHtml', 'trendBodyHtml', 'trendSelect', 'trendPaint']) {
    if (!new RegExp('const orig\\w*=window\\.' + f + ';\\s*window\\.' + f + '=function\\([^)]*\\)\\{[\\s\\S]*?orig\\w*\\.apply\\(this,arguments\\)').test(cx)) bad.push(f + ' 감싸기');
    if (!new RegExp('\\nfunction ' + f + '\\(').test(html)) bad.push(f + ' 원래 함수 그대로');
  }
  if (!/<linearGradient id="v449-bar"/.test(cx) || !/<linearGradient id="v449-area"/.test(cx) || !/fill:url\(#v449-bar\)/.test(sx) || !/fill:url\(#v449-area\)/.test(sx)) bad.push('공용 그러데이션 그림');
  if (!/tr-vol449/.test(cx) || !/'최고 '/.test(cx) || !/'최저 '/.test(cx) || !/class="tr-tip449"/.test(cx) || !/월 거래 건수/.test(cx)) bad.push('거래 건수 막대 · 최고/최저 · 말풍선 · 범례');
  if (!/trendWon\(r\.median\)/.test(cx) || !/trendYm\(r\.ymd\)/.test(cx) || !/'조회 실패'/.test(cx) || !/'거래 없음'/.test(cx)) bad.push('말풍선 = 위 큰 글자와 같은 값(조회 실패 · 거래 없음 그대로)');
  if (!/\.f-bar\{height:20px!important/.test(sx) || !/\.f-bar i\{height:20px!important;border-radius:var\(--r-pill\)/.test(sx)) bad.push('자금 · 지출 막대 20px 둥근 조각');
  if (!/\.ct-view \.ct-line\{stroke-width:4;/.test(sx) || !/\.dealbox \.tr-line\{stroke:#2458FF;stroke-width:4;/.test(sx)) bad.push('선 굵기 4');
  const kf = (sx.match(/@keyframes[^{]*\{(?:[^{}]*\{[^}]*\})*[^}]*\}/g) || []).join('');
  const props = [...kf.matchAll(/([a-z-]+)\s*:/g)].map(m => m[1]).filter(p => !['from', 'to'].includes(p));
  if ((kf.match(/@keyframes/g) || []).length !== 3 || props.some(p => !['opacity', 'transform', 'clip-path'].includes(p))) bad.push('움직이는 속성은 opacity · transform · clip-path뿐');
  if (!/@media \(prefers-reduced-motion:reduce\)\{[^}]*animation:none!important\}/.test(sx) || !/matchMedia\('\(prefers-reduced-motion: reduce\)'\)/.test(cx) || !/if\(reduce\(\)\|\|!el\)return;/.test(cx)) bad.push('움직임 줄이기면 끔');
  if (!/for\(const ev of \['pointerdown','keydown'\]\)document\.addEventListener\(ev,endAll,true\);/.test(cx)) bad.push('누르면 끝 상태');
  if ([...sx.matchAll(/(\d+)ms/g)].some(m => +m[1] > 700) || [...cx.matchAll(/play\([^)]*,(\d+)\)/g)].some(m => +m[1] > 1200)) bad.push('1.2초 안');
  if (/fetch\(|apiFetch|XMLHttpRequest|gtag\(|track\(|localStorage|formatWon|rollUpWon/.test(cx)) bad.push('조회 · 기록 · 다른 금액 글자 없음');
  if (/<style[\s>]/.test(sc)) bad.push('스크립트 안 「<style」 글자');
  if (/font-size:(?!var\(--t)/.test(sx)) bad.push('글자 크기는 스케일 변수');
  if (!/\.f-bar \.c\{background:linear-gradient\([^)]*#2458FF/.test(sx) || !/\.f-bar \.l\{background:linear-gradient\([^)]*#93AEFF/.test(sx) || !/\.f-bar \.p\{background:linear-gradient\([^)]*#E5486A/.test(sx) || !/\.f-bar \.x\{background:linear-gradient\([^)]*#F6B3C2/.test(sx)) bad.push('막대 그러데이션 안에 범례 점 색(v404 · v415)');
  ok(!bad.length, 'v449 차트 톤 개편 — 거래가 흐름 말풍선 · 월 거래 건수 막대 · 최고/최저(원래 함수 감싸기) · 자금/지출 막대 20px 그러데이션 · 분포 막대 공용 그러데이션 · 선 4 · opacity · transform · clip-path뿐 · 움직임 줄이기 끔 · 누르면 끝 · 카운트업 없음 · 다크 앞', bad.join(', '));
}
// 136) v450 — 정갈한 화면(오너 시안 선택 2026-12-13 「이대로 v450 만들기 (권장)」 · 「정갈하면서 깔끔한 느낌 · 이모티콘을 빼란 소린 아냐」):
//      금액 칩 면 → 글자만 · 회색 면 단추 → 흰 바탕 + 1px 선 · 담김 2px 테 → 1px 옅은 선 · 비교 탭 제목 초점 테두리 없음 · ※ 안내 #5F6B7D
//      아이콘 · 문구 · 글자 크기 · 배치는 그대로(스타일만 · 숨김 없음) · 다크 앞
{
  const st = ((html.match(/<style id="v450-clean">[\s\S]*?<\/style>/) || [])[0] || '');
  const sx = st.replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !(html.indexOf('<style id="v450-clean">') > html.indexOf('<script id="v449-chart-tone">') && html.indexOf('<style id="v450-clean">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v449 뒤 · 다크 앞)');
  if (/<script id="v450/.test(html)) bad.push('스크립트 없음(스타일만)');
  if (!/:is\(\.budget-delta,\.cmp-pill,li strong\.is-within\)\{background:none!important;padding-left:0!important;padding-right:0!important;box-shadow:none!important\}/.test(sx)) bad.push('금액 칩 면 → 글자만');
  if (!/:is\(#reachGo408,\.cmp-btn,\.cmp-naver,\.dd-region\)\{background:#fff!important;border:1px solid #D6DFEC!important;box-shadow:none!important\}/.test(sx)) bad.push('회색 면 단추 → 흰 바탕 + 1px 선');
  if (!/\.cmp-btn\[aria-pressed="true"\]:not\(#y450k\)\{background:#F4F7FF!important;border-color:#C9D6FF!important;box-shadow:none!important\}/.test(sx)) bad.push('담김 1px 옅은 선');
  if (!/#cmpTitle:focus\{outline:none!important\}/.test(sx)) bad.push('비교 탭 제목 초점 테두리 없음');
  if (!/#cmpSheet \.cmp-note\{color:#5F6B7D!important\}/.test(sx)) bad.push('※ 안내 #5F6B7D');
  if (/font-size|display:none|visibility|content:|width:|height:/.test(sx)) bad.push('글자 크기 · 숨김 · 크기 · 글자 바꾸지 않음');
  ok(!bad.length, 'v450 정갈한 화면 — 금액 칩 글자만 · 회색 단추 흰 바탕 + 1px 선 · 담김 1px 옅은 선 · 비교 탭 제목 초점 테두리 없음 · ※ 안내 #5F6B7D · 스타일만(아이콘 · 문구 · 크기 그대로) · 다크 앞', bad.join(', '));
}
// 137) v451 — 겹침 · 잘림 정리(오너 아이폰 캡처 2026-12-14 · 「응」): ① 휴대폰 폭 아래 탭 불투명 흰색(반투명 .78 + 꺼진 흐림 → 뒤 글자가 비침)
//      ② 휴대폰 실거래 지도 칸 높이 = 화면 - 머리줄(--v451-hb) · 지도 보기로 들어오면 지도 칸을 머리줄 아래로 · 「비교표 보기」 줄은 지도 오른쪽 위에 띄움
//      ③ 코드가 옮긴 계산하기 초점(.v451-quiet)은 초점 테두리 없음 — Tab으로 온 초점은 그대로 · 다크 앞 · 조회/기록 없음
{
  const st = ((html.match(/<style id="v451-overlap">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v451-overlap">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v451-overlap">') > html.indexOf('<style id="v450-clean">') && html.indexOf('<script id="v451-overlap">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v450 뒤 · 다크 앞)');
  if (!/@media \(max-width:1024px\)\{[^{}]*#v208Nav#v208Nav\{background:#FFFFFF!important\}/.test(st)) bad.push('① 아래 탭 불투명');
  if (!/#dealMapPanel\{height:max\(360px,calc\(100svh - var\(--v451-hb,64px\) - 8px\)\)!important\}/.test(st)) bad.push('② 지도 칸 높이 = 화면 - 머리줄');
  if (!/#dealMapPanel>\.cmp-map-toolbar\{position:absolute!important/.test(st)) bad.push('② 비교표 보기 지도 위');
  if (!/#ctaBtn\.v451-quiet:focus-visible\{outline:none!important\}/.test(st)) bad.push('③ 코드 초점 테두리 없음');
  if (!/e\.key === 'Tab'/.test(sc) || !/classList\.remove\('v451-quiet'\)/.test(sc)) bad.push('③ Tab 초점은 그대로');
  if (!/#savedHomes233 li strong\.is-over\{background:none!important;padding-left:0!important;padding-right:0!important\}/.test(st)) bad.push('④ 담아 둔 집 높음 칩 글자만');
  if (/fetch\(|apt-price|gtag|tr\(/.test(sc)) bad.push('조회 · 기록 없음');
  ok(!bad.length, 'v451 겹침 정리 — 아래 탭 불투명 · 휴대폰 지도 칸 = 화면 - 머리줄(들어오면 올림) · 비교표 보기 지도 위 · 코드 초점 계산하기 테두리 없음(Tab은 그대로) · 담아 둔 집 높음 칩 글자만 · 다크 앞', bad.join(', '));
}
// 138) v452 — 소개 페이지 보강(애드센스 「가치가 별로 없는 콘텐츠」 재반려 대응 · 오너 「응 계속해서 해줘」 2026-12-19):
//      「숫자를 확인하는 방법」(#verify) · 「업데이트 기록」(#changelog). 글 목록에 있는 글은 모두 업데이트 기록에 있어야 한다(새 글을 만들면 기록에도 한 줄).
//      기록의 링크는 실제 파일로 열리고 확장자 없는 주소 · 날짜는 YYYY.MM.DD이고 새것이 위.
{
  const ab = read('about.html'), art = read('articles.html');
  const bad = [];
  const ver = (ab.match(/<section id="verify"><h2>숫자를 확인하는 방법<\/h2>[\s\S]*?<\/section>/) || [''])[0];
  const log = (ab.match(/<section id="changelog"><h2>업데이트 기록<\/h2>[\s\S]*?<\/section>/) || [''])[0];
  if (!ver || !/출처를 찾지 못한 값은 넣지 않습니다/.test(ver) || !/자동 검사가 글 속 숫자를 다시 계산/.test(ver)) bad.push('숫자를 확인하는 방법');
  if (!log) bad.push('업데이트 기록 없음');
  if (!(ab.indexOf('<section id="verify">') < ab.indexOf('<section id="changelog">') && ab.indexOf('<section id="changelog">') < ab.indexOf('<section id="contact">'))) bad.push('순서(원칙·자료 → 확인 방법 → 기록 → 문의)');
  const links = [...log.matchAll(/href="([^"]+)"/g)].map(m => m[1]);
  for (const h of links) { if (!/^\/[a-z0-9-]+$/.test(h) || !exists(h.slice(1) + '.html')) bad.push('링크 ' + h); }
  const listed = [...new Set([...art.matchAll(/<a href="\/([a-z0-9-]+)"><strong>/g)].map(m => m[1]))];
  const miss = listed.filter(g => g !== 'about' && !links.includes('/' + g));
  if (listed.length < 20 || miss.length) bad.push('글 목록에 있는데 기록에 없음 ' + miss.join(','));
  const dates = [...log.matchAll(/<td>(\d{4})\.(\d{2})\.(\d{2})<\/td>/g)].map(m => +(m[1] + m[2] + m[3]));
  if (dates.length < 5 || dates.some((d, i) => i && d > dates[i - 1])) bad.push('날짜 순서');
  if (!/업데이트 2026\.12\.19 · 운영 noahchoi/.test(ab) || !read('sitemap.xml').includes('<loc>https://www.myhome-price.com/about</loc><lastmod>2026-12-19</lastmod>')) bad.push('바닥 업데이트일 · sitemap lastmod');
  ok(!bad.length, `v452 소개 페이지 — 숫자를 확인하는 방법 · 업데이트 기록(글 목록 ${listed.length}편 모두 · 링크 ${links.length}개 실제 파일 · 새것이 위) · 바닥 · sitemap 날짜`, bad.join(', '));
}
// 139) v453 — 결과 홈 「자금」 현금 줄 → 「내 조건」 현금 칸(오너 2026-12-19 「계속」 · 편의성 권장안): p.f-cash를 같은 class 단추로 · 꺾쇠는 v415 대출 줄과 같은 그림 ·
//      누르면 yk208Navigate('conditions') + #main-cash 초점(누름 안에서) · 새 문구/색 없음 · 조회/기록 없음 · 다크 앞
{
  const st = ((html.match(/<style id="v453-cash-edit">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v453-cash-edit">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v453-cash-edit">') > html.indexOf('<script id="v451-overlap">') && html.indexOf('<script id="v453-cash-edit">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v451 뒤 · 다크 앞)');
  if (!/button\.f-cash \.f-v::after\{content:""!important;[^}]*border-right:2px solid #5F6B7D;border-bottom:2px solid #5F6B7D;transform:rotate\(-45deg\)\}/.test(st)) bad.push('꺾쇠 = 대출 줄 그림');
  if (!/b\.className = p\.className/.test(sc) || !/p\.replaceWith\(b\)/.test(sc)) bad.push('같은 class 단추로 바꿈');
  if (!/yk208Navigate\('conditions'\)/.test(sc) || !/getElementById\('main-cash'\)/.test(sc) || !/\.focus\(/.test(sc)) bad.push('내 조건 현금 칸 초점');
  if (/fetch\(|apt-price|gtag|localStorage|\btr\(/.test(sc)) bad.push('조회 · 기록 없음');
  ok(!bad.length, 'v453 홈 현금 줄 → 내 조건 현금 칸(같은 class 단추 · 대출 줄과 같은 꺾쇠 · 초점) · 조회/기록 없음 · 다크 앞', bad.join(', '));
}
// 140) v454 — 읽기 다듬기(오너 2026-12-19 「좀 더 읽을만한, 사용할만한, 디자인적으로 훌륭한 걸」 → 시안 → 12.20 「계속」): ① 「사면」 줄 머리 + 세 숫자 칸(글자 그대로 · 요소로만 감쌈)
//      ② 11 · 12px → 13px · 단지 보조 줄 14px · 회색 두 가지(#465262 · #5F6B7D) ③ 비교표 모두 「미확인」인 줄 숨김 · 다크 앞 · 조회/기록 없음
{
  const st = ((html.match(/<style id="v454-read">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const sc = ((html.match(/<script id="v454-read">[\s\S]*?<\/script>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const bad = [];
  if (!st || !sc || !(html.indexOf('<style id="v454-read">') > html.indexOf('<script id="v453-cash-edit">') && html.indexOf('<script id="v454-read">') < html.indexOf('<style id="v401-dark">'))) bad.push('덩어리 자리(v453 뒤 · 다크 앞)');
  const greys = [...new Set((st.match(/color:#[0-9A-F]{6}/gi) || []).map(x => x.slice(7).toUpperCase()))];
  if (greys.filter(g => !['465262','5F6B7D','192332','2458FF','C2410C'].includes(g)).length) bad.push('글자 색은 회색 두 가지 + 먹색 · 파랑 · 주황만: ' + greys.join(','));
  if (/font-size:(1[0-2]|[0-9])px/.test(st) || !/font-size:var\(--t7\)/.test(st) || !/font-size:var\(--t6\)/.test(st)) bad.push('글자 크기는 스케일 · 13px 미만 없음');
  if (!/v208Nav button:not\(\[aria-current="page"\]\) span/.test(st)) bad.push('아래 탭 고른 칸 파랑 그대로');
  if (!/p\.textContent!==before\)\{ p\.textContent=before; return; \}/.test(sc) || !/dataset\.fit416=p\.innerHTML/.test(sc)) bad.push('① 글자 그대로(다르면 되돌림) · v416 재처리 막음');
  if (!/textContent\.trim\(\)==='미확인'/.test(sc) || !/#cmpBody tr\.v454-empty\{display:none!important\}/.test(st)) bad.push('③ 모두 미확인인 줄 숨김');
  if (/fetch\(|apt-price|gtag|localStorage|\btr\(/.test(sc)) bad.push('조회 · 기록 없음');
  ok(!bad.length, 'v454 읽기 다듬기 — 사면 줄 세 숫자 칸(글자 그대로) · 13px 미만 없음 · 단지 보조 줄 14px · 회색 두 가지 · 비교표 모두 미확인 줄 숨김 · 다크 앞', bad.join(', '));
}
// 94) v405 — 목록 줄 비율을 금액 옆 괄호로(오너 「30억이면 (%)가 낫지 않아? 위아래다」) · 좁은 화면 한 줄 맞춤 · 결과 아래(이미지 저장 ~ 더 알아보기) D2 · 공유 미리보기 그림 새로
{
  const c405a = ((html.match(/<style id="v405-flow-inline">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const c405b = ((html.match(/<style id="v405-result-bottom">[\s\S]*?<\/style>/) || [])[0] || '').replace(/\/\*[\s\S]*?\*\//g, '');
  const og = fs.readFileSync(path.join(ROOT,'og-image.png'));
  const ogW = og.readUInt32BE(16), ogH = og.readUInt32BE(20), ogPng = og.slice(1,4).toString()==='PNG';
  const ics=['book','doc','globe','shield','refresh'].every(k=>new RegExp('--ic-'+k+':url\\("data:image/svg\\+xml,').test(c405b));
  ok(/\.f-v em\{display:inline!important/.test(c405a) && /em::before\{content:'\('\}/.test(c405a) && /em::after\{content:'\)'\}/.test(c405a) && /em:empty\{display:none!important\}/.test(c405a)
     && /@media \(max-width:359px\)/.test(c405a) && ics && /#more341>h2::before\{[^}]*var\(--ic-book\)/.test(c405b) && /#restartBtn::after\{display:none!important\}/.test(c405b)
     && ogPng && ogW===1200 && ogH===630 && og.length<200000 && !/\.5px/.test(c405a+c405b) && html.indexOf('<style id="v405-result-bottom">')<html.indexOf('<style id="v401-dark">'),
     'v405 규칙 — 비율 괄호(빈 비율은 숨김) · 좁은 화면 한 줄 · 더 알아보기 아이콘 5개 · 공유 그림 1200×630 PNG 200KB 미만 · 다크 덩어리보다 앞', JSON.stringify({ogW,ogH,size:og.length}));
}
// YK_PLAYWRIGHT_PATH, YK_CHROMIUM_PATH 필수. YK_CHROMIUM_PACKAGE/ YK_AXE_PATH/ YK_QA_DIR 선택.
if(process.env.YK_PLAYWRIGHT_PATH && process.env.YK_CHROMIUM_PATH){
  const {pathToFileURL}=await import('node:url');
  const {chromium}=await import(pathToFileURL(process.env.YK_PLAYWRIGHT_PATH));
  const args=process.env.YK_CHROMIUM_PACKAGE ? (await import(pathToFileURL(process.env.YK_CHROMIUM_PACKAGE))).default.args : ['--no-sandbox','--disable-dev-shm-usage'];
  const browser=await chromium.launch({executablePath:process.env.YK_CHROMIUM_PATH,args,headless:true});
  try{
    const page=await browser.newPage({viewport:{width:390,height:844}});let mode='error';const errors=[];
    page.on('pageerror',e=>errors.push(e.message));
    /* v338 — 검증용 가짜 네이버 지도(실제 SDK 아님). 지도 탭 코드가 쓰는 기능만 흉내 냅니다. */
    let h2cReq351=0;   /* v351 — 그림 도구(html2canvas) 요청 수 */
    let naverReq350=0;   /* v350 — 네이버 지도 SDK 요청 수 */
    let fakeMap338=false; const FAKE_NAVER_338="/* 검증용 가짜 네이버 지도 — 실제 SDK 가 아닙니다. 지도 탭 코드가 쓰는 기능만 흉내 냅니다(로컬·검사 전용).\n   좌표→화면 변환은 줌에 비례하는 단순 선형. 마커의 content 요소를 지도 상자 안에 절대 위치로 붙입니다. */\n(function(){\n  if (window.naver && window.naver.maps && window.naver.maps.__fake) return;\n  function LatLng(lat, lng){ this._lat = lat; this._lng = lng; }\n  LatLng.prototype.lat = function(){ return this._lat; }; LatLng.prototype.lng = function(){ return this._lng; };\n  function Point(x, y){ this.x = x; this.y = y; }\n  var listeners = new Map();\n  var Event = { addListener:function(t, n, f){ var k = listeners.get(t) || []; k.push([n, f]); listeners.set(t, k); return { t:t, n:n, f:f }; },\n    removeListener:function(){}, trigger:function(t, n, a){ (listeners.get(t) || []).forEach(function(x){ if(x[0] === n) x[1](a); }); } };\n  function FMap(node, o){\n    this.node = node; this.zoom = (o && o.zoom) || 12; this.center = (o && o.center) || new LatLng(37.55, 127.0); this.markers = [];\n    node.style.position = node.style.position || 'relative'; if(!node.style.minHeight) node.style.minHeight = '320px';\n    var self = this; window.__fakeMap = this;\n    setTimeout(function(){ self._idle(); }, 30);\n  }\n  FMap.prototype._scale = function(){ return 256 * Math.pow(2, this.zoom) / 360; };\n  FMap.prototype._xy = function(ll){ var s = this._scale(), r = this.node.getBoundingClientRect();\n    return { x:(ll.lng() - this.center.lng()) * s + r.width / 2, y:-(ll.lat() - this.center.lat()) * s * 1.26 + r.height / 2 }; };\n  FMap.prototype._place = function(){ var self = this; this.markers.forEach(function(m){ if(!m.el) return; var p = self._xy(m.position);\n    m.el.style.position = 'absolute'; m.el.style.left = p.x + 'px'; m.el.style.top = p.y + 'px'; m.el.style.transform = 'translate(-50%,-50%)'; }); };\n  FMap.prototype._idle = function(){ this._place(); Event.trigger(this, 'zoom_changed'); Event.trigger(this, 'bounds_changed'); Event.trigger(this, 'idle'); };\n  FMap.prototype.getZoom = function(){ return this.zoom; };\n  FMap.prototype.setZoom = function(z){ this.zoom = z; var s = this; setTimeout(function(){ s._idle(); }, 10); };\n  FMap.prototype.getCenter = function(){ return this.center; };\n  FMap.prototype.setCenter = function(c){ this.center = c; var s = this; setTimeout(function(){ s._idle(); }, 10); };\n  FMap.prototype.panTo = function(c){ this.setCenter(c); };\n  FMap.prototype.refresh = function(){ this._place(); };\n  FMap.prototype.setOptions = function(){}; FMap.prototype.setSize = function(){}; FMap.prototype.autoResize = function(){};\n  FMap.prototype.getSize = function(){ var r = this.node.getBoundingClientRect(); return { width:r.width, height:r.height }; };\n  FMap.prototype.fitBounds = function(pts){ var a = Array.isArray(pts) ? pts : [pts.getSW(), pts.getNE()];\n    var la = a.map(function(p){ return p.lat(); }), ln = a.map(function(p){ return p.lng(); });\n    var span = Math.max(Math.max.apply(null, ln) - Math.min.apply(null, ln), (Math.max.apply(null, la) - Math.min.apply(null, la)) * 1.26, 0.002);\n    var r = this.node.getBoundingClientRect(); this.zoom = Math.max(8, Math.min(18, Math.floor(Math.log2((r.width - 120) * 360 / (256 * span)))));\n    this.setCenter(new LatLng((Math.max.apply(null, la) + Math.min.apply(null, la)) / 2, (Math.max.apply(null, ln) + Math.min.apply(null, ln)) / 2)); };\n  FMap.prototype.getBounds = function(){ var s = this._scale(), r = this.node.getBoundingClientRect(), dx = r.width / 2 / s, dy = r.height / 2 / s / 1.26, c = this.center;\n    var sw = new LatLng(c.lat() - dy, c.lng() - dx), ne = new LatLng(c.lat() + dy, c.lng() + dx); return { getSW:function(){ return sw; }, getNE:function(){ return ne; } }; };\n  FMap.prototype.getProjection = function(){ var self = this; return {\n    fromCoordToOffset:function(ll){ var p = self._xy(ll); return new Point(p.x, p.y); },\n    fromOffsetToCoord:function(pt){ var s = self._scale(), r = self.node.getBoundingClientRect(); return new LatLng(self.center.lat() - (pt.y - r.height / 2) / s / 1.26, self.center.lng() + (pt.x - r.width / 2) / s); } }; };\n  function Marker(o){ this.position = o.position; this.map = null; this.el = o.icon && o.icon.content; this.zIndex = o.zIndex; if(this.el && this.zIndex != null) this.el.style.zIndex = String(this.zIndex);\n    var self = this; if(this.el) this.el.addEventListener('click', function(e){ Event.trigger(self, 'click', e); }); this.setMap(o.map); }\n  Marker.prototype.setMap = function(m){ if(this.map){ var i = this.map.markers.indexOf(this); if(i >= 0) this.map.markers.splice(i, 1); if(this.el && this.el.parentNode) this.el.parentNode.removeChild(this.el); }\n    this.map = m; if(m){ m.markers.push(this); if(this.el){ m.node.appendChild(this.el); m._place(); } } };\n  Marker.prototype.getPosition = function(){ return this.position; }; Marker.prototype.setPosition = function(p){ this.position = p; if(this.map) this.map._place(); };\n  Marker.prototype.setZIndex = function(z){ this.zIndex = z; if(this.el) this.el.style.zIndex = String(z); }; Marker.prototype.getElement = function(){ return this.el; };\n  /* 주소 → 좌표: 구 중심 근처에 주소 글자로 정한 자리(늘 같은 자리) */\n  var GU = { '종로구':[37.594,126.977],'중구':[37.560,126.996],'용산구':[37.531,126.981],'성동구':[37.551,127.041],'광진구':[37.546,127.086],'동대문구':[37.582,127.055],'중랑구':[37.598,127.093],'성북구':[37.606,127.018],'강북구':[37.643,127.011],'도봉구':[37.669,127.032],'노원구':[37.652,127.075],'은평구':[37.619,126.927],'서대문구':[37.578,126.939],'마포구':[37.560,126.908],'양천구':[37.524,126.855],'강서구':[37.561,126.823],'구로구':[37.494,126.856],'금천구':[37.460,126.901],'영등포구':[37.522,126.910],'동작구':[37.499,126.951],'관악구':[37.467,126.945],'서초구':[37.473,127.031],'강남구':[37.496,127.063],'송파구':[37.505,127.115],'강동구':[37.550,127.147] };\n  function hash(s){ var h = 0; for(var i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h; }\n  var Service = { Status:{ OK:200, ERROR:500 }, geocode:function(q, cb){ var query = String(q.query || ''), g = null;\n      Object.keys(GU).forEach(function(k){ if(query.indexOf(k) >= 0) g = GU[k]; });\n      setTimeout(function(){ if(!g) return cb(200, { v2:{ addresses:[] } });\n        var exact = /\\d/.test(query) || /동\\d/.test(query), h = hash(query);\n        var lat = g[0] + (exact ? ((h % 1000) / 1000 - 0.5) * 0.03 : 0), lng = g[1] + (exact ? (((h >> 10) % 1000) / 1000 - 0.5) * 0.04 : 0);\n        cb(200, { v2:{ addresses:[{ x:String(lng), y:String(lat), roadAddress:query, jibunAddress:query }] } }); }, 5); } };\n  window.naver = window.naver || {};\n  window.naver.maps = { __fake:true, jsContentLoaded:true, Map:FMap, LatLng:LatLng, Point:Point, Marker:Marker, Event:Event, Service:Service,\n    Position:{ CENTER:1, BOTTOM:2, TOP_LEFT:3, TOP_RIGHT:4, BOTTOM_LEFT:5, BOTTOM_RIGHT:6 }, MapTypeId:{ NORMAL:'normal' }, ZoomControlStyle:{}, LatLngBounds:function(sw, ne){ this.getSW = function(){ return sw; }; this.getNE = function(){ return ne; }; } };\n  try{ var cb = new URLSearchParams((document.currentScript && document.currentScript.src.split('?')[1]) || '').get('callback'); if(cb && typeof window[cb] === 'function') setTimeout(window[cb], 0); }catch(e){}\n})();\n";
    const REACH328_CODES=[...html.slice(html.indexOf('var REACH_TILES')).matchAll(/\['(11\d{3})',/g)].slice(0,25).map(m=>[m[1]]);
    const reach328Calls=[],reach328Bulk=[];let reach328Fail='',reach328On=false,reach328Missing=false,reach328Budget=15000; // v328 — 서울 25개 구 조회 모의
    await page.route('**/*',async route=>{
      const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')naverReq350++;if(/html2canvas/.test(u.pathname))h2cReq351++;if(fakeMap338&&u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
      if(u.pathname.startsWith('/api/')){
        const reach328Item=lawd=>({name:'검증아파트',dong:'검증동',jibun:'1',areaM2:84,amountMan:lawd==='11320'?reach328Budget:lawd==='11305'?Math.round(reach328Budget*0.85)-1:990000,buildYear:2010,floor:10,y:2026,m:10,d:20});
        if(reach328On&&u.pathname==='/api/apt-reach'){const ymd=Number(u.searchParams.get('ymd'));reach328Bulk.push(ymd);
          if(reach328Missing)return route.fulfill({status:404,body:''});
          const gu={};for(const [lawd] of REACH328_CODES){const x=reach328Item(lawd);gu[lawd]=lawd===reach328Fail?{ok:false,reason:'gateway-22'}:{ok:true,total:1,d:[[x.amountMan,x.areaM2,x.d,x.name,x.dong,x.floor,x.buildYear]]};}
          return route.fulfill({json:{ok:true,ymd,failed:reach328Fail?1:0,gu}});}
        if(reach328On&&u.pathname==='/api/apt-price'){const lawd=u.searchParams.get('lawd');reach328Calls.push(lawd);
          if(lawd===reach328Fail)return route.fulfill({json:{ok:false,reason:'gateway-22',items:[]}});
          return route.fulfill({json:{ok:true,items:[reach328Item(lawd)],total:1}});}
        const good=mode==='success'||(mode==='partial'&&u.searchParams.get('ymd')?.endsWith('10'));
        const items=good?[{name:'검증아파트',dong:'검증동',jibun:'1',areaM2:84,amountMan:23000,buildYear:2010,floor:10,y:2026,m:10,d:20}]:[];
        return route.fulfill({json:{ok:mode!=='error'&&!(mode==='partial'&&!good),items,total:items.length}});
      }
      const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));
      if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});
      return route.fulfill({path:file});
    });
    await page.goto('http://yeongkkeul.test/');await page.evaluate(()=>document.fonts.ready);
    const seed=async()=>{
      await page.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await page.waitForFunction(()=>DEAL.status!=='loading');await page.waitForTimeout(80);
    };
    for(const width of [320,390,1264]){
      await page.setViewportSize({width,height:844});
      for(const state of ['error','empty','success','partial']){
        mode=state;await page.evaluate(()=>DEAL.cache.clear());await seed();
        const layout=await page.evaluate(()=>{
          const rect=id=>{const r=document.getElementById(id).getBoundingClientRect();return {x:r.x,y:r.y,right:r.right,bottom:r.bottom,width:r.width}};
          return {overflow:document.documentElement.scrollWidth>innerWidth+1,funding:rect('fundingOverview'),pay:rect('payTile'),market:rect('easyMarket'),next:rect('viewNext')};
        });
        ok(!layout.overflow,`v321 ${width}px ${state} 가로 넘침 없음`);
        // v326 — 모바일 순서: 예산 → 실거래 → 월 상환액(오너 2026-11-09). 실거래 카드가 숨김(hidden)인 상태는 높이 0이라 위치 비교에서 뺀다.
        const mk=layout.market.width>0;
        // v346 — 모바일: 예산 바로 아래 서울 25개 구 카드(보일 때), 그 아래 실거래 비교. PC: 25개 구는 v345처럼 예산·실거래 아래 한 줄 전체.
        const rc=await page.evaluate(()=>{const e=document.getElementById('reach328');const r=e.getBoundingClientRect();return {w:r.width,y:r.y,bottom:r.bottom};});
        // v354 — 25개 구 카드는 홈에서 빠지고 실거래 탭 머리 아래로(v346 홈 자리 검사를 바꿈).
        ok(rc.w===0 && await page.evaluate(()=>{const r=document.getElementById('reach328'),d=document.getElementById('viewDeals');const g=document.getElementById('seg357');return r.parentElement===d && r.previousElementSibling===g && g.previousElementSibling===d.querySelector(':scope>.v283-page-head');}), `v354·v357 ${width}px ${state} 25개 구 카드는 홈에 없음 · 실거래 탭 머리 · 전환 버튼 아래`, JSON.stringify(rc));
        ok(width<960 ? (mk ? layout.funding.bottom<=layout.pay.y && layout.pay.bottom<=layout.market.y : layout.funding.bottom<=layout.pay.y) : layout.pay.x>layout.funding.x && layout.market.y>=layout.pay.bottom,`v326·v358 ${width}px ${state} 카드 배치 — 휴대폰: 예산 → 월 상환액 → 실거래(v358 흐름 순서 · 데스크톱은 그대로)`);
        if(state==='partial')ok(await page.locator('#marketQueryStatus').isVisible(),'v321 결과에 부분 조회 안내 표시');
        if(process.env.YK_QA_DIR){fs.mkdirSync(process.env.YK_QA_DIR,{recursive:true});await page.screenshot({path:path.join(process.env.YK_QA_DIR,`${width}-${state}.png`),fullPage:true});}
      }
    }
    await page.setViewportSize({width:390,height:844});mode='error';await seed();
    await page.locator('.result-notes321 summary').click();
    ok(await page.locator('#footNote').isVisible(),'v321 계산 기준 접기 열기');
    await page.locator('.result-notes321 summary').press('Enter');
    ok(!(await page.locator('#footNote').isVisible()),'v321 계산 기준 키보드 접기');
    // 실제 새로고침: 처분 예정 상태와 계산 결과가 일치.
    await page.evaluate(()=>{S.houseStatus='multi';S.ownCount=1;S.disposePlan=true;S.lockedPrice=null;showResult(false);});
    const before=await page.evaluate(()=>({price:LASTVIEW.price,loan:LASTVIEW.c.mortgageLoan}));
    await page.reload();await page.waitForFunction(()=>S.onResult && LASTVIEW);
    const after=await page.evaluate(()=>({price:LASTVIEW.price,loan:LASTVIEW.c.mortgageLoan,own:S.ownCount,dispose:S.disposePlan}));
    ok(before.price===after.price && before.loan===after.loan && after.own===1 && after.dispose,'v321 브라우저 새로고침 후 조건·금액 동일');
    await page.evaluate(()=>{S.broker={on:false,v:20};S.legal={on:false,v:700};S.move={on:true,v:900};S.ownCount=2;});
    await page.locator('#restartBtn').click();
    ok(await page.evaluate(()=>S.cash===null && S.ownCount===1 && S.broker.on && S.legal.v===65 && !S.move.on),'v321 재계산 버튼으로 비용·보유 조건 초기화');
    // 부분 실패 → 목록에서 재시도 → 정상 결과와 안내 해제.
    mode='partial';await page.evaluate(()=>DEAL.cache.clear());await seed();
    await page.locator('#marketOpen').click();
    ok(await page.locator('#dealQueryStatus .tr-retry').isVisible(),'v321 목록 부분 조회 재시도 버튼 표시');
    mode='success';await page.locator('#dealQueryStatus .tr-retry').click();
    await page.waitForFunction(()=>DEAL.status==='ready' && !DEAL.items.queryIssues.length);
    ok(!(await page.locator('#dealQueryStatus').isVisible()),'v321 재시도 성공 후 경고 해제');
    // v328 — 서울 25개 구: 누르기 전에는 조회하지 않음 · 실패한 구는 건수에서 빠지고 「조회 실패」 · 다시 불러오면 채워짐.
    {
      mode='success';await page.setViewportSize({width:390,height:844});await page.evaluate(()=>DEAL.cache.clear());await seed();reach328On=true;
      await page.evaluate(()=>window.yk208Navigate('home'));
      const nb354=await page.evaluate(()=>{const m=document.querySelector('#easyMarket .m358');return m?Math.round(parseFloat(getComputedStyle(m,'::before').width)):Math.round(document.querySelector('#easyMarket .section-symbol').getBoundingClientRect().width);});   /* v406 — 칸 머리 아이콘이 v404부터 ::before 입체 아이콘 36(옛 선 아이콘 26은 감춤) → 그 크기와 비교 */   /* v354 — 25개 구 카드가 실거래 탭으로 옮김: 옮기기 전 옆 카드(실거래 비교, 제목은 낭독용으로 남음) 아이콘과 같은 크기 */
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      const priceCalls=()=>reach328Calls.length;
      ok(await page.locator('#reach328').isVisible() && await page.locator('#reach328Go').isVisible() && !(await page.locator('#reach328Body').isVisible()), 'v328 조회 전 — 버튼만 표시');
      reach328Budget=await page.evaluate(()=>dealBudgetFor('11320'));
      ok(await page.evaluate(()=>{renderReport(LASTVIEW);const b=document.getElementById('rReach328');return !!b && b.hidden && !b.innerHTML;}), 'v332 조회 전 — 저장 이미지에 격자 없음(이전과 같은 이미지)');
      const v337a=await page.evaluate((nb354)=>{const g=document.getElementById('reach328Go'),m=document.getElementById('marketOpen');const c=e=>getComputedStyle(e).backgroundColor;return {go:c(g),market:m&&m.offsetParent?c(m):null,sym:(()=>{const e=document.querySelector('#reach328Title .section-symbol');return !!e && (getComputedStyle(e).backgroundImage.startsWith('url(') || !!e.querySelector('svg'));})(),symW:Math.round(document.querySelector('#reach328Title .section-symbol').getBoundingClientRect().width),nbW:nb354};},nb354); /* v340 — 고정 30px 대신 옆 카드 아이콘과 비교 */
      ok(v337a.go==='rgb(230, 235, 243)' /* v414 — 흰 카드 안 흰 단추(대비 1.00) → 회색 면(파랑 아님 — v337 뜻 그대로) */ && v337a.go!==v337a.market && v337a.sym && v337a.symW>0 && v337a.symW===v337a.nbW, 'v337 조회 버튼은 회색 면 단추(v414 · 파란 큰 버튼과 겹치지 않음) · 카드 머리에 홈 카드와 같은 크기의 아이콘(v354 실거래 탭에서)', JSON.stringify(v337a));
      // v344 — 누르기 전: 구 이름만 있는 회색 격자(읽기 도구에는 숨김) · 진짜 격자와 같은 칸 배치 · 이 격자를 눌러도 조회는 버튼과 같음.
      const v344a=await page.evaluate(()=>{const p=document.getElementById('reach344Preview');const t=p?[...p.querySelectorAll('.reach328-tile')]:[];
        return {vis:!!p&&!p.hidden&&p.getBoundingClientRect().height>0,aria:p&&p.getAttribute('aria-hidden'),n:t.length,names:t.map(x=>x.textContent).join(),want:REACH_TILES.map(x=>x[1]).join(),pos:t.map(x=>x.style.gridColumn+'/'+x.style.gridRow).join(),wantPos:REACH_TILES.map(x=>x[2]+'/'+x[3]).join(),before:p&&p.compareDocumentPosition(document.getElementById('reach328Go'))===4};});
      ok(v344a.vis && v344a.aria==='true' && v344a.n===25 && v344a.names===v344a.want && v344a.pos===v344a.wantPos && v344a.before, 'v344 조회 전 — 구 이름만 있는 격자 25칸(진짜 격자와 같은 배치) · 버튼 위', JSON.stringify(v344a).slice(0,240));
      reach328Calls.length=0; reach328Bulk.length=0; reach328Fail='11350';
      if(await page.locator('#reach344Preview').count()) await page.locator('#reach344Preview').click(); else await page.locator('#reach328Go').click();   /* v344 격자를 눌러 조회(없으면 버튼 — 옛 판에서도 검사가 멈추지 않게) */
      await page.waitForFunction(()=>document.getElementById('reach328Go').hidden);
      ok(reach328Bulk.length===3 && priceCalls()===0, 'v329 묶음 조회 3번(달마다 1번) · 구별 조회 0번', reach328Bulk.length+' / '+priceCalls());
      const r1=await page.evaluate(()=>({tiles:document.querySelectorAll('#reach328Map .reach328-tile').length,fail:document.querySelector('#reach328Map [data-reach="11350"]').className,issue:document.getElementById('reach328Issue').innerText,lead:document.getElementById('reach328Lead').innerText,sum:[...document.querySelectorAll('#reach328Map .reach328-tile:not(.is-fail) b')].reduce((s,b)=>s+Number(b.textContent),0)}));
      ok(r1.tiles===25 && /is-fail/.test(r1.fail) && /1개 구는 조회하지 못해/.test(r1.issue) && /조회된 24개 구/.test(r1.lead), 'v328 실패한 구 — 「조회 실패」 칸 · 문장은 조회된 구 수로', JSON.stringify(r1));
      ok(r1.lead.includes('모두 '+r1.sum.toLocaleString('ko-KR')+'건') || (r1.sum===0 && /거래가 없어요/.test(r1.lead)), 'v328 문장의 합계 = 칸 숫자 합', JSON.stringify(r1));
      const r1b=await page.evaluate(()=>({a:document.querySelector('#reach328Map [data-reach="11320"] b').textContent,b:document.querySelector('#reach328Map [data-reach="11305"] b').textContent,c:document.querySelector('#reach328Map [data-reach="11680"] b').textContent,key:document.getElementById('reach328Key').innerText,pick:document.getElementById('reach328Pick').innerText}));
      ok(r1b.a==='3' && r1b.b==='0' && r1b.c==='0' && r1.sum===3 && /85%~100%/.test(r1b.key) && /85%~100% 3건/.test(r1b.pick) && /이하 3건 · 전체 3건/.test(r1b.pick), 'v331 칸 숫자 = 예상 집값의 85%~100% 건수(예상 집값과 같은 값은 포함 · 85%보다 1만원 낮으면 0)', JSON.stringify(r1b));
      const v344b=await page.evaluate(()=>{const p=document.getElementById('reach344Preview')||{hidden:false,getBoundingClientRect:()=>({height:1})};const lis=[...document.querySelectorAll('#reach328Pick .reach328-deals li')];const sel=document.querySelector('#reach328Map [aria-pressed="true"]').dataset.reach;
        return {hid:p.hidden&&p.getBoundingClientRect().height===0,sel,n:lis.length,gaps:lis.map(l=>(l.querySelector('.reach344-gap')||{}).textContent||'').join('|'),want:lis.map(l=>{const d=document.createElement('div');d.innerHTML=dealBudgetGapHtml(Number(l.dataset.man),null,sel);return d.textContent;}).join('|'),
          row:lis.length>1&&Math.round(lis[0].getBoundingClientRect().top)===Math.round(lis[1].getBoundingClientRect().top),scroll:getComputedStyle(document.querySelector('#reach328Pick .reach328-deals')).overflowX};});
      ok(v344b.hid && v344b.n===3 && v344b.gaps===v344b.want && /예상 집값과 같음/.test(v344b.gaps) && v344b.row && v344b.scroll==='auto', 'v344 조회 뒤 — 미리보기 숨김 · 고른 구 거래는 옆으로 넘기는 카드 · 카드마다 실거래 목록과 같은 「예상 집값보다 …」', JSON.stringify(v344b));
      // v345 — 카드 정리(설명 한 줄 · 고른 구 패널 감춤 · 순위/지도 이미지 저장/집계 기준 한 줄) + 구를 누르면 그 구 둘러보기(내 조건 그대로 · 그 구만 조회).
      const v345a=await page.evaluate(()=>{const r=document.getElementById('reach345Row');const it=r?[...r.children].filter(e=>e.getClientRects().length):[];
        return {lead:document.getElementById('reach328Lead').innerText,pick:getComputedStyle(document.getElementById('reach328Pick')).display,
          kids:it.map(e=>e.id||e.tagName).join(),tops:[...new Set(it.map(e=>Math.round(e.getBoundingClientRect().top)))].length,note:!!(r&&r.querySelector('details #reach328Note')),key:document.getElementById('reach328Key').innerText};});
      ok(/거래가 있는 구 \d+곳 · 모두 [\d,]+건 · 최근 3개월/.test(v345a.lead) && !/가운데/.test(v345a.lead) && v345a.pick==='none' && v345a.kids==='reach328More,reach328Save,DETAILS' && v345a.tops===1 && v345a.note && /\(.+~.+\)/.test(v345a.key), 'v345 카드 — 설명 한 줄 · 고른 구 패널 감춤 · 순위/지도 이미지 저장/집계 기준 한 줄(390px) · 금액 범위는 기준 줄로', JSON.stringify(v345a));
      const v345sg=await page.evaluate(()=>S.sgg); reach328Calls.length=0;
      await page.locator('#reach328Map [data-reach="11320"]').click();
      await page.waitForFunction(()=>window.YK_BROWSE==='11320' && !document.getElementById('viewDeals').hidden && DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      const v345b=await page.evaluate(()=>({sgg:S.sgg,lawds:[...new Set((DEAL.items||[]).map(x=>x.lawd))].join(),bar:(document.getElementById('browse345')||{}).innerText||'',barVis:!!document.getElementById('browse345')&&!document.getElementById('browse345').hidden,head:document.querySelector('#dealDistribution')?document.querySelector('#dealDistribution').innerText.slice(0,40):''}));
      ok(v345b.sgg===v345sg && v345b.lawds==='11320' && v345b.barVis && /도봉구 둘러보는 중/.test(v345b.bar) && /85%~100% 3건/.test(v345b.bar) && reach328Calls.length>0 && reach328Calls.every(c=>c==='11320'), 'v345 구를 누르면 실거래 탭에서 그 구만(누를 때 그 구만 조회) · 매수 지역은 그대로 · 머리에 「둘러보는 중」', JSON.stringify([v345b,reach328Calls]));
      await page.waitForTimeout(300);   /* v354 내림은 v345 처리 뒤(60ms) */
      /* v388 — 부드러운 스크롤이 부하 때 300ms 안에 안 끝나 흔들림(동시 실행 때 y 23 · 카드 164) → 같은 조건이 될 때까지 최대 3초 기다림. 내려가지 않으면 그대로 실패. */
      await page.waitForFunction(()=>{const bar=document.querySelector('.appbar').getBoundingClientRect().bottom,b=document.getElementById('browse345'),c=document.getElementById('dealCard');if(!b||!c)return false;const ct=c.getBoundingClientRect().top;return scrollY>0&&ct>=bar&&ct<=bar+40&&b.getBoundingClientRect().top>=bar;},null,{timeout:3000}).catch(()=>{});
      const v354t=await page.evaluate(()=>{const bar=document.querySelector('.appbar').getBoundingClientRect().bottom,b=document.getElementById('browse345').getBoundingClientRect(),c=document.getElementById('dealCard').getBoundingClientRect();return {bar:Math.round(bar),browse:Math.round(b.top),card:Math.round(c.top),y:Math.round(scrollY)};});
      ok(v354t.y>0 && v354t.card>=v354t.bar && v354t.card<=v354t.bar+40 && v354t.browse>=v354t.bar, 'v354 구를 누르면 바뀐 실거래 카드(둘러보기 머리) 자리로 내려감 — 위에 있는 25개 구 카드에 머물지 않음', JSON.stringify(v354t));
      reach328Calls.length=0;
      if(await page.locator('#browse345 .b345-back').count()) await page.locator('#browse345 .b345-back').click();
      await page.waitForFunction(()=>!window.YK_BROWSE && DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      const v345c=await page.evaluate(()=>({lawds:[...new Set((DEAL.items||[]).map(x=>x.lawd))].join(),bar:!!document.getElementById('browse345')&&document.getElementById('browse345').hidden,deals:!document.getElementById('viewDeals').hidden}));
      ok(v345c.bar && v345c.deals && !/11320/.test(v345c.lawds) && reach328Calls.length===0, 'v345 「돌아가기」 — 내 지역 실거래로(받아 둔 것이라 다시 조회 안 함)', JSON.stringify([v345c,reach328Calls]));
      await page.evaluate(()=>window.__ykBrowse345&&window.__ykBrowse345.enter('11320')); await page.waitForFunction(()=>window.YK_BROWSE==='11320',null,{timeout:8000}).catch(()=>{});
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForFunction(()=>!window.YK_BROWSE && DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      ok(await page.evaluate(()=>!!window.__ykBrowse345 && !/11320/.test([...new Set((DEAL.items||[]).map(x=>x.lawd))].join()) && document.getElementById('browse345').hidden), 'v345 실거래 탭을 떠나면 둘러보기 끝 — 홈 실거래 비교는 내 지역 그대로');
      // v347 — 내 매수 지역 칸(●)을 누르면 둘러보기 머리 없이 평소 실거래로 · 다시 조회 안 함. 둘러보기 머리의 범위는 한 덩어리.
      const v347m=await page.evaluate(()=>{const t=document.querySelector('#reach328Map .reach328-tile.is-mine');return t?t.dataset.reach:null;});
      reach328Calls.length=0;
      if(v347m){ await page.locator('#reach328Map [data-reach="'+v347m+'"]').click(); await page.waitForFunction(()=>!document.getElementById('viewDeals').hidden && DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{}); }
      const v347a=await page.evaluate(()=>({browse:window.YK_BROWSE,bar:!document.getElementById('browse345')||document.getElementById('browse345').hidden,deals:!document.getElementById('viewDeals').hidden}));
      ok(!!v347m && v347a.browse===null && v347a.bar && v347a.deals && reach328Calls.length===0, 'v347 내 매수 지역 칸 — 둘러보기 머리 없이 평소 실거래 · 다시 조회 0번', JSON.stringify([v347m,v347a,reach328Calls]));
      await page.evaluate(()=>window.yk208Navigate('home'));
      await page.evaluate(()=>window.__ykBrowse345&&window.__ykBrowse345.enter('11320')); await page.waitForFunction(()=>window.YK_BROWSE==='11320',null,{timeout:8000}).catch(()=>{});
      const v347b=await page.evaluate(()=>[...document.querySelectorAll('#browse345 .reach328-nb')].map(e=>e.textContent));
      ok(v347b.some(t=>/^\d+%~100%$/.test(t)) && v347b.some(t=>/^\(.+ ~ .+\)$/.test(t)), 'v347 둘러보기 머리 — 「85%~100%」 · 「(금액 ~ 금액)」 한 덩어리', JSON.stringify(v347b));
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForFunction(()=>!window.YK_BROWSE,null,{timeout:8000}).catch(()=>{});
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      const rr=await page.evaluate(()=>{renderReport(LASTVIEW);const b=document.getElementById('rReach328');return {hidden:b.hidden,after:b.previousElementSibling&&b.previousElementSibling.id,cells:[...b.querySelectorAll('.rr328-t')].map(t=>t.querySelector('span').textContent+':'+t.querySelector('b').textContent+':'+t.className.replace('rr328-t ','')).join(),tiles:[...document.querySelectorAll('#reach328Map .reach328-tile')].map(t=>t.querySelector('span').textContent+':'+t.querySelector('b').textContent+':'+(t.className.match(/\b(l[0-4]|is-fail)\b/)||[''])[0]).join(),head:b.querySelector('.rr328-h').textContent,over:[...b.querySelectorAll('.rr328-t')].filter(t=>t.scrollWidth>t.clientWidth+1).length};});
      ok(!rr.hidden && rr.after==='rDeals' && rr.cells===rr.tiles && rr.cells.split(',').length===25 && /:–:is-fail/.test(rr.cells) && /85%~100% 거래 건수/.test(rr.head) && rr.over===0, 'v332 조회 뒤 — 저장 이미지 격자 25칸 = 화면 격자(숫자·색 단계·실패 칸)', JSON.stringify(rr).slice(0,300));
      const v337b=await page.evaluate(()=>({rows:document.querySelectorAll('#reach328List .reach328-row').length,label:document.getElementById('reach328More').textContent,exp:document.getElementById('reach328More').getAttribute('aria-expanded')}));
      await page.locator('#reach328More').click();
      const v337c=await page.evaluate(()=>({rows:document.querySelectorAll('#reach328List .reach328-row').length,label:document.getElementById('reach328More').textContent,exp:document.getElementById('reach328More').getAttribute('aria-expanded'),first:document.querySelector('#reach328List .reach328-row .nm').textContent}));
      ok(v337b.rows===0 && v337b.label==='25개 구 순위 보기' && v337b.exp==='false' && v337c.rows===25 && v337c.label==='순위 접기' && v337c.exp==='true' && v337c.first==='도봉구', 'v337 순위는 접혀 있고 펼치면 25개 구 전부(건수 많은 순)', JSON.stringify([v337b,v337c]));
      await page.locator('#reach328More').click();
      await page.locator('#reach328Map [data-reach="11680"]').click();
      await page.waitForFunction(()=>!!window.YK_BROWSE||!window.__ykBrowse345); await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForFunction(()=>!window.YK_BROWSE);   /* v345 — 구를 누르면 실거래 탭으로 넘어감 → 홈으로 돌아와 이어 봄 */
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      const sh=await page.evaluate(()=>{const f=dealAfford(990000,'11680');const t=document.getElementById('reach328Pick').innerText;return {t,need:formatWon(f.C*10000),gap:formatWon(f.gap*10000),pos:f.gap>0,nb:document.querySelectorAll('#reach328Lead .reach328-nb').length,nbWrap:[...document.querySelectorAll('#reach328Lead .reach328-nb')].every(e=>e.getClientRects().length===1)};});
      ok(sh.pos && sh.t.replace(/\u00a0/g,' ').includes('필요한 현금 '+sh.need) && sh.t.replace(/\u00a0/g,' ').includes('현금 '+sh.gap+' 부족') && /가장 낮은 거래 99억/.test(sh.t), 'v333 닿지 않는 구 — 가장 낮은 거래의 필요한 현금·부족액 = 거래 상세와 같은 계산(dealAfford)', sh.t.replace(/\n+/g,' | ').slice(0,260));
      const v344c=await page.evaluate(()=>{const g=document.querySelector('#reach328Pick .reach328-deals li .reach344-gap');return {t:g&&g.textContent,want:'예상 집값보다 '+formatWon((990000-dealBudgetFor('11680'))*10000)+' 높음',over:!!(g&&g.querySelector('.budget-delta.is-over'))};});
      ok(v344c.t && v344c.t.replace(/\s+/g,' ').endsWith(v344c.want) && v344c.over, 'v344 닿지 않는 구 — 가장 낮은 거래 카드에 「예상 집값보다 N 높음」', JSON.stringify(v344c));
      ok(sh.nb>=1 && sh.nbWrap, 'v333 문장의 「85%~100%」·금액 범위가 줄 중간에서 끊기지 않음', String(sh.nb));
      ok(await page.locator('#reach328Save').isVisible() && (await page.locator('#reach328Save').innerText()).trim()==='지도 이미지 저장', 'v332 조회 뒤 — 카드에 「이 지도를 이미지로 저장」');
      // v335·v336 — 「이 지도를 이미지로 저장」: 지도 전용 그림 · 만드는 동안 버튼 자리에서 보임 · 다른 화면은 베끼지 않음 · 끝나면 원래대로.
      await page.evaluate(()=>{window.__m335=null;window.__hold=null;navigator.canShare=undefined;window.html2canvas=(el,o)=>new Promise(res=>{const cs=id=>getComputedStyle(el.querySelector(id)).display;const btn=document.getElementById('reach328Save');
        window.__m335={cls:el.className,mix:cs('#rMix'),deals:cs('#rDeals'),grid:el.querySelectorAll('#rReach328 .rr328-t').length,amount:el.querySelector('#rAmount').textContent,cta:!el.querySelector('#rCta').hidden,key:!!el.querySelector('.rr328-k'),
          busyText:btn.textContent,busy:btn.disabled&&btn.getAttribute('aria-busy')==='true',
          skipApp:o.ignoreElements(document.getElementById('app')),keepCard:!o.ignoreElements(el.closest('.reportwrap')),keepStyle:[...document.body.children].filter(n=>n.tagName==='STYLE').every(n=>!o.ignoreElements(n)),inner:!o.ignoreElements(el.querySelector('#rAmount'))};
        window.__hold=()=>{const c=document.createElement('canvas');c.width=c.height=8;res(c);};});});
      await page.locator('#reach328Save').click();
      await page.waitForFunction(()=>window.__m335);
      const m335=await page.evaluate(()=>window.__m335);
      ok(/is-map335/.test(m335.cls) && m335.mix==='none' && m335.deals==='none' && m335.grid===25 && m335.cta && m335.key && /\d/.test(m335.amount), 'v335 지도 전용 그림 — 예상 집값 + 25칸 + 주소 · 자금 구성·실거래 세 곳은 빠짐', JSON.stringify(m335));
      ok(m335.busy && /만들고 있어요/.test(m335.busyText), 'v336 만드는 동안 버튼 글이 「이미지를 만들고 있어요…」 · 눌림 막힘', m335.busyText);
      ok(m335.skipApp && m335.keepCard && m335.keepStyle && m335.inner, 'v336 그림을 만들 때 계산기 본문은 베끼지 않고 카드·스타일만 베낌');
      await page.evaluate(()=>window.__hold());
      await page.waitForFunction(()=>!document.getElementById('reach328Save').disabled);
      const a336=await page.evaluate(()=>({text:document.getElementById('reach328Save').textContent,note:document.getElementById('reach328SaveNote').textContent,cls:document.getElementById('reportCard').className}));
      ok(a336.text==='지도 이미지 저장' && /내려받았어요|내보냈어요/.test(a336.note) || !!(await page.evaluate(()=>{const b=document.getElementById('exportPreview');return b&&!b.hidden;})), 'v336 끝나면 버튼이 돌아오고 결과가 버튼 아래(또는 미리보기)에 남음', JSON.stringify(a336));
      await page.evaluate(()=>{const b=document.getElementById('exportPreview');if(b&&!b.hidden)closeExportPreview();});
      ok(await page.evaluate(()=>{renderReport(LASTVIEW);const el=document.getElementById('reportCard');return !el.classList.contains('is-map335') && getComputedStyle(el.querySelector('#rMix')).display!=='none';}), 'v335 저장 뒤 카드는 원래대로(「이미지 저장」은 전체 그림 그대로)');
      await page.evaluate(()=>{window.html2canvas=()=>Promise.reject(Object.assign(new Error('x'),{name:'SecurityError'}));});
      await page.locator('#reach328Save').click();
      await page.waitForFunction(()=>/만들지 못했어요/.test(document.getElementById('reach328SaveNote').textContent));
      ok(await page.evaluate(()=>/\(SecurityError\)/.test(document.getElementById('reach328SaveNote').textContent) && !document.getElementById('reach328Save').disabled && !document.getElementById('reportCard').classList.contains('is-map335')), 'v336 실패하면 버튼 아래에 오류 이름과 함께 남고 버튼은 다시 눌림');
      await page.locator('#reach328Map [data-reach="11305"]').click();
      await page.waitForFunction(()=>!!window.YK_BROWSE||!window.__ykBrowse345); await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForFunction(()=>!window.YK_BROWSE);   /* v345 — 구를 누르면 실거래 탭으로 넘어감 → 홈으로 돌아와 이어 봄 */
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      ok(/85%~100% 0건/.test(await page.locator('#reach328Pick').innerText()) && /이 범위 거래는 없어요\. 이하 거래 중 가장 높은 가격/.test(await page.locator('#reach328Pick').innerText()), 'v331 범위 밖·이하 거래만 있는 구 — 0건 + 이하 거래 최고가');
      reach328Calls.length=0; reach328Bulk.length=0; reach328Fail='';
      await page.locator('#reach328Retry').click();
      await page.waitForFunction(()=>document.getElementById('reach328Issue').hidden);
      ok(reach328Bulk.length===3 && priceCalls()===0, 'v329 다시 불러오기 — 묶음으로 다시(구별 75번으로 넘어가지 않음)', reach328Bulk.length+' / '+priceCalls());
      const before=await page.evaluate(()=>S.sgg);
      await page.locator('#reach328Map [data-reach="11320"]').click();
      await page.waitForFunction(()=>window.YK_BROWSE==='11320',null,{timeout:8000}).catch(()=>{}); if(await page.locator('#browse345 .b345-switch').count()) await page.locator('#browse345 .b345-switch').click(); else await page.locator('#reach328 [data-reach-switch="11320"]').click();   /* v345 — 「매수 지역 바꾸기」는 둘러보기 머리로 옮김(같은 v328 처리를 부름) */
      await page.waitForFunction(()=>S.sgg==='11320');
      ok(before!=='11320' && await page.evaluate(()=>document.querySelector('#reach328Map .is-mine').dataset.reach==='11320' && !document.getElementById('reach328Body').hidden), 'v328 매수 지역 바꾸기 — 지역이 바뀌고 받은 결과는 유지');
      await page.evaluate(b=>{selectSearchedRegion(b);S.lockedPrice=null;showResult(true);},before);
      // v329 — 묶음 함수가 없으면(404) 예전처럼 구마다 조회해 같은 결과.
      reach328On=false; reach328Missing=true;
      await page.reload(); await page.evaluate(()=>document.fonts.ready); await seed();
      mode='success';await page.setViewportSize({width:390,height:844});await page.evaluate(()=>DEAL.cache.clear());await seed();reach328On=true;
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      reach328On=true; reach328Calls.length=0; reach328Bulk.length=0;
      await page.locator('#reach328Go').click();
      await page.waitForFunction(()=>document.getElementById('reach328Go').hidden);
      ok(reach328Bulk.length===3 && reach328Calls.length===75 && await page.evaluate(()=>document.querySelectorAll('#reach328Map .reach328-tile:not(.is-fail):not(.is-wait)').length===25), 'v329 묶음 함수 없음(404) → 구별 조회 75번으로 25칸 채움', reach328Bulk.length+' / '+reach328Calls.length);
      reach328Missing=false;
    }

    // v338 — 지도 탭(가짜 지도 SDK): 「단지」 보기의 구 알약 = 예상 집값 ±범위 안 거래의 중앙값 · 「동네 시세」 보기는 전체 중앙값 그대로.
    {
      reach328On=true; reach328Fail=''; reach328Missing=false; fakeMap338=true;
      await page.reload(); await page.evaluate(()=>document.fonts.ready);
      await page.evaluate(b=>{Object.assign(S,{cash:20000,income:7000,sgg:'11320',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,compareCodes:['11305','11680']});showResult(false);});
      await page.waitForFunction(()=>DEAL.status!=='loading');
      reach328Budget=await page.evaluate(()=>dealBudgetFor('11320'));
      await page.evaluate(()=>{DEAL.cache.clear();showResult(false);});
      await page.waitForFunction(()=>DEAL.status==='done'||DEAL.status==='ok'||Array.isArray(DEAL.items)&&DEAL.items.length>0);
      await page.evaluate(()=>window.yk208Navigate('map'));
      await page.waitForFunction(()=>window.__ykMap&&window.__ykMap.isReady());
      /* v443 — 휴대폰 지도 보기에서는 「목록 | 지도」 줄이 숨음(「목록으로 보기」 단추가 대신함) → 보이면 누르고, 이미 지도 보기면 그대로 */
      if(await page.locator('#dealMapTab').isVisible().catch(()=>false)) await page.locator('#dealMapTab').click(); else await page.evaluate(()=>{if(document.getElementById('dealMapPanel').hidden)document.getElementById('dealMapTab').click();});
      await page.waitForFunction(()=>document.querySelectorAll('.yk-map-group[data-level=gu]').length>=3,null,{timeout:15000});
      await page.waitForTimeout(400);
      const read=()=>page.evaluate(()=>{const all={};DEAL.items.filter(d=>Number(d.amountMan)>0&&(typeof DEAL.pass!=='function'||DEAL.pass(d))).forEach(d=>{(all[d.lawd]=all[d.lawd]||[]).push(Number(d.amountMan));});
        const med=v=>{v=v.slice().sort((a,b)=>a-b);const m=Math.floor(v.length/2);return v.length%2?v[m]:Math.round((v[m-1]+v[m])/2);};
        const out={layer:window.__ykMap.layer(),range:window.__ykMap.range(),note:document.getElementById('dealMapNote').textContent,gu:{}};
        document.querySelectorAll('.yk-map-group[data-level=gu]').forEach(b=>{const name=b.querySelector('span').textContent;out.gu[name]={median:Number(b.dataset.median),basis:b.dataset.basis,hidden:b.hidden,text:b.querySelector('strong').textContent,aria:b.getAttribute('aria-label')};});
        out.all={도봉구:med(all['11320']||[0]),강북구:med(all['11305']||[0]),강남구:med(all['11680']||[0])};out.budget=dealBudgetFor('11320');return out;});
      const d1=await read();
      ok(d1.layer==='deal' && d1.gu['도봉구'].basis==='shown' && d1.gu['도봉구'].median===d1.budget && d1.gu['강북구'].median===Math.round(d1.budget*0.85)-1 && /예상 집값 ±20% 안 거래 1건/.test(d1.gu['도봉구'].aria), 'v338 단지 보기 — 구 알약은 예상 집값 ±범위 안 거래의 중앙값', JSON.stringify(d1).slice(0,400));
      ok(d1.gu['강남구'].hidden===true && d1.all['강남구']===990000 && d1.gu['강남구'].text!=='0만', 'v338 범위 안 거래가 없는 구는 단지 보기에서 알약을 내지 않음(0으로 적지 않음)', JSON.stringify(d1.gu['강남구']));
      ok(/알약 금액은 예상 집값 ±20% 안 거래의 중앙값이에요\./.test(d1.note), 'v338 단지 보기의 알약 설명');
      /* v443 — 휴대폰 지도가 화면 끝까지라(칸이 커져) 처음 맞춤이 한 단계 더 들어가 동 단계가 될 수 있음 → 구 알약을 보는 검사라 구 단계(zoom 10)로 */
      const z338=await page.evaluate(()=>{window.__ykMap.setLayer('area');const m=window.__fakeMap;const z=m?m.zoom:null;if(m){m.zoom=10;m._idle();}return z;});await page.waitForTimeout(300);
      const d2=await read();
      await page.evaluate(z=>{const m=window.__fakeMap;if(m&&z!=null){m.zoom=z;m._idle();}},z338);await page.waitForTimeout(300);   /* 원래 맞춘 단계로 되돌림(아래 v412는 그 화면에서 봄) */
      ok(d2.layer==='area' && ['도봉구','강북구','강남구'].every(n=>d2.gu[n].basis==='all' && d2.gu[n].median===d2.all[n] && !d2.gu[n].hidden) && /면적 구분 없는 최근 거래가 중앙값/.test(d2.note), 'v338 동네 시세 보기 — 전체 거래 중앙값 그대로 · 세 구 모두 보임', JSON.stringify(d2.gu).slice(0,300));
      await page.evaluate(()=>window.__ykMap.setLayer('deal'));await page.waitForTimeout(300);
      const d3=await read();
      ok(d3.gu['도봉구'].basis==='shown' && d3.gu['도봉구'].median===d3.budget && d3.gu['강남구'].hidden===true, 'v338 단지 보기로 돌아오면 다시 범위 안 중앙값');
      // v412 — 구 알약 두 개를 같은 자리에 겹쳐 놓으면(가짜 지도의 마커 = 알약 자체 · left/top) 뒤쪽 알약이 아래로 비켜 겹치지 않음 · 제자리로 돌리면 비킴도 풀림.
      await page.evaluate(()=>window.__ykMap.setLayer('area')); await page.waitForTimeout(300);
      const p412=await page.evaluate(async()=>{const vis=()=>[...document.querySelectorAll('#dealMap .yk-map-group')].filter(b=>!b.hidden&&b.getClientRects().length);
        const v=vis(); if(v.length<2) return {n:v.length,all:document.querySelectorAll('#dealMap .yk-map-group').length,hid:[...document.querySelectorAll('#dealMap .yk-map-group')].map(b=>b.hidden+'/'+b.getClientRects().length+'/'+b.dataset.level).join(','),lv:window.__ykMap.level()};
        v[1].style.left=v[0].style.left; v[1].style.top=v[0].style.top; await new Promise(r=>setTimeout(r,350));
        const a=v[0].getBoundingClientRect(),b=v[1].getBoundingClientRect(); const apart=!(a.left<b.right&&a.right>b.left&&a.top<b.bottom&&a.bottom>b.top);
        const moved=[v[0],v[1]].map(x=>x.style.translate||''); window.__fakeMap._place(); await new Promise(r=>setTimeout(r,350));
        const after=vis().map(x=>x.style.translate||'').join('');
        window.__ykMap.setLayer('deal'); return {n:v.length,apart,moved,after};});
      ok(p412.n>=2 && p412.apart && p412.moved.some(t=>/^0px \d+px$|^0 \d+px$/.test(t)) && p412.after==='', 'v412 지도 구 알약 — 겹치면 뒤쪽을 아래로 비킴(translate) · 제자리면 비킴 없음', JSON.stringify(p412));
      ok(!errors.length, 'v338 지도 탭 JavaScript 오류 없음', errors.join(' | '));
      fakeMap338=false; reach328On=false;
      await page.reload(); await page.evaluate(()=>document.fonts.ready); mode='success'; await seed();
    }
    // v350 — 지도 SDK(운영 측정 gzip 약 100KB)는 실거래 화면이 열릴 때만: 홈에서는 요청 0번 · 하단 「지도」를 누르면 받고, 준비되면 지도로 바뀜.
    {
      fakeMap338=true; reach328On=false;
      h2cReq351=0; await page.reload(); await page.evaluate(()=>document.fonts.ready); await page.waitForTimeout(600); naverReq350=0;
      ok(h2cReq351===0 && await page.evaluate(()=>typeof window.html2canvas!=='function'), 'v351 페이지를 열 때 그림 도구(html2canvas) 요청 0번 — 저장 버튼이 보이거나 누를 때만', String(h2cReq351));
      await page.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11320',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,compareCodes:[]});showResult(false);window.yk208Navigate('home');});
      await page.waitForFunction(()=>DEAL.status!=='loading'); await page.waitForTimeout(800);
      const home350=naverReq350;
      await page.evaluate(()=>window.yk208Navigate('map'));
      const toast350=await page.evaluate(()=>/지도를 불러오고 있어요/.test(document.body.innerText));
      await page.waitForFunction(()=>window.__ykMap&&window.__ykMap.isReady(),null,{timeout:8000}).catch(()=>{});
      await page.waitForFunction(()=>!document.getElementById('dealMapPanel').hidden,null,{timeout:5000}).catch(()=>{});
      const a350=await page.evaluate(()=>({panel:!document.getElementById('dealMapPanel').hidden,ready:!!(window.__ykMap&&window.__ykMap.isReady())}));
      ok(home350===0 && naverReq350>=1 && toast350 && a350.panel && a350.ready, 'v350 홈에서는 지도 SDK 요청 0번 · 「지도」를 누르면 받고 「지도를 불러오고 있어요」 → 준비되면 지도로', JSON.stringify({home350,after:naverReq350,toast350,a350}));
      fakeMap338=false; await page.evaluate(()=>window.yk208Navigate('home'));
    }
    // v339 — 진짜 그림 도구로: 버튼이 보이고 멈추면 미리 만들어 두고, 누를 때 같은 그림(같은 캔버스)을 다시 씀 · 배율 2.5.
    {
      reach328On=true; reach328Fail=''; reach328Missing=false;
      await page.reload(); await page.evaluate(()=>document.fonts.ready);
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11320',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,compareCodes:[]});showResult(false);});
      await page.waitForFunction(()=>DEAL.status!=='loading'); await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false}));   /* v354·v357 — 25개 구 카드는 실거래 탭 「서울 25개 구」(검사는 조회 전 상태도 보므로 자동 조회 없이) */
      await page.locator('#reach328Go').click();
      await page.waitForFunction(()=>document.getElementById('reach328Go').hidden);
      ok(await page.evaluate(()=>typeof window.html2canvas!=='function' && !window.__ykH2C), 'v339 (전제) 그림 도구는 아직 안 불러옴');
      await page.evaluate(()=>document.getElementById('reach328Save').scrollIntoView({block:'center'}));
      await page.waitForFunction(()=>YK339.cache.some(c=>/is-map335/.test(c.sig)),null,{timeout:20000});
      const v339=await page.evaluate(async()=>{const e=YK339.cache.find(c=>/is-map335/.test(c.sig));const pre=await e.p;window.__pre339=pre;const card=document.getElementById('reportCard');
        renderReport(LASTVIEW);const again=await ykCardCanvas(card,'map');
        return {real:window.html2canvas===window.__ykH2C,same:pre===again,w:again.width,cardW:Math.round(card.getBoundingClientRect().width),cls:card.className,n:YK339.cache.length};});
      ok(v339.real && v339.same && v339.w===Math.round(v339.cardW*2.5) && !/is-map335/.test(v339.cls), 'v339 버튼이 보이면 미리 만들고, 누를 때 같은 캔버스를 다시 씀 · 가로 = 카드 폭 × 2.5 · 끝나면 카드 원래대로', JSON.stringify(v339));
      const v339b=await page.evaluate(async()=>{const card=document.getElementById('reportCard');const before=YK339.cache.length;
        const mk=document.createElement('i');mk.hidden=true;mk.textContent='t339';card.appendChild(mk);const c=await ykCardCanvas(card,'map');mk.remove(); /* v341 — 저장 카드는 LASTVIEW.price 를 쓰지 않아 예전 방식은 내용이 안 바뀌던 헛잠금. 카드 안 내용(innerHTML)을 실제로 바꿈 */const ps=await Promise.all(YK339.cache.map(x=>x.p)); /* v341 — 두 버튼이 같이 보이면 「전체」 미리 만들기가 끼어들어 목록 순서·구성이 바뀜: 「이전 캔버스를 다시 쓰지 않음」으로 판정 */
        return {grew:YK339.cache.length<=2, fresh:c instanceof HTMLCanvasElement&&c!==window.__pre339&&ps.length>0};});
      ok(v339b.grew && v339b.fresh, 'v339 카드 내용이 바뀌면 새로 그림(최근 두 장만 기억)', JSON.stringify(v339b));
      reach328On=false; mode='success';
      await page.reload(); await page.evaluate(()=>document.fonts.ready); await seed();
    }
    // v340 — 지도 키가 있어도 홈 카드엔 작은 지도·번호가 없고, 목록 행은 그대로 · 세 카드 모양이 같음 · 지도 탭은 그대로 열림.
    {
      reach328On=true; reach328Fail=''; reach328Missing=false; fakeMap338=true;
      await page.reload(); await page.evaluate(()=>document.fonts.ready);
      for(const width of [390,1264]){
        await page.setViewportSize({width,height:900});
        await page.evaluate(()=>{window.yk208Navigate&&window.yk208Navigate('home');DEAL.cache.clear();Object.assign(S,{cash:20000,income:7000,sgg:'11320',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,compareCodes:['11305','11680']});showResult(false);});
        await page.waitForFunction(()=>document.querySelectorAll('#heroDeals .hd-list li').length>0,null,{timeout:15000});
        await page.waitForTimeout(300);
        const v=await page.evaluate(()=>({key:!!(document.querySelector('meta[name="naver-map-keyid"]')?.content||'').trim(),map:!!document.getElementById('heroDealsMap'),no:document.querySelectorAll('#heroDeals .hd-no').length,rows:document.querySelectorAll('#heroDeals .hd-list li').length,hdHidden:getComputedStyle(document.getElementById('heroDeals')).display==='none',
          t:['#easyMarket h2','#reach328 h2','#payTile .ans-k'].map(q=>{const c=getComputedStyle(document.querySelector(q));return c.fontSize+'/'+c.fontWeight}),
          pad:['easyMarket','reach328','payTile'].map(i=>getComputedStyle(document.getElementById(i)).paddingTop),gap:getComputedStyle(document.getElementById('viewAnswer')).rowGap,over:document.documentElement.scrollWidth>innerWidth+1}));
        /* v408 — 오너가 시안 ④(대표 거래 3건 홈에 다시 보이기)를 고름(2026-11-28 「너가 권장하는 방향」) → v354 「홈에서 감춤」을 「홈에 보임」으로 옮김. 작은 지도 · 번호 없음은 그대로. */
        ok(v.key && !v.map && v.no===0 && v.rows>0 && !v.hdHidden, `v340·v354·v408 ${width}px 홈 카드: 작은 지도·번호 없음 · 대표 거래 목록 홈에 보임(v408 · 옛 v354는 감춤)`, JSON.stringify(v));
        /* v404 — 카드 제목 16 → 19(아이콘 36과 짝 · 오너 D2 승인) — 세 카드가 같은 크기라는 목적은 그대로 */
        ok(v.t.every(x=>x==='19px/700') && v.pad.every(x=>x==='16px') && v.gap==='12px' && !v.over, `v340·v354·v404 ${width}px 세 카드(홈 2 · 실거래 탭 25개 구 1) 제목 19px/700 같음 · 안쪽 16px · 카드 사이 12px`, JSON.stringify(v));
      }
      await page.evaluate(()=>window.yk208Navigate('map'));
      await page.waitForFunction(()=>window.__ykMap&&window.__ykMap.isReady(),null,{timeout:15000});
      ok(true,'v340 지도 탭은 그대로 열림');
      ok(!errors.length, 'v340 JavaScript 오류 없음', errors.join(' | '));
      fakeMap338=false; reach328On=false;
      await page.reload(); await page.evaluate(()=>document.fonts.ready); mode='success'; await seed();
    }
    // v341 — 맨 아래: 저장·공유 두 버튼 한 줄 → 카드 「더 알아보기」(줄 4개, 48px 이상) → 안내문은 접히지 않고 보임 · 옮긴 뒤에도 관련 글·접기·다시 계산이 작동.
    {
      mode='success'; await page.reload(); await page.evaluate(()=>document.fonts.ready); await seed();
      for(const width of [320,390,1264]){
        await page.setViewportSize({width,height:900}); await page.waitForTimeout(200);
        const v=await page.evaluate(()=>{const R=e=>e.getBoundingClientRect();const sec=document.getElementById('more341');const s1=document.getElementById('outSave'),s2=document.getElementById('outCopy');
          const lead=document.querySelector('#viewNext>.easy-next-card>.nx-lead');
          return {sec:!!sec&&sec.offsetHeight>0,parent:sec&&sec.parentElement.id,prev:sec&&sec.previousElementSibling&&sec.previousElementSibling.contains(s1),
            rows:sec?[...sec.querySelectorAll('.more341-list>*')].map(e=>e.id||e.className.split(' ')[0]):[],
            rowH:[...document.querySelectorAll('#more341 :is(#relatedReadLink,.external-links>summary,.result-notes321>summary,#restartBtn)')].map(e=>Math.round(R(e).height)),
            title:document.getElementById('relatedReadTitle').textContent.trim(),navShown:!document.getElementById('relatedRead').hidden,
            sameRow:Math.round(R(s1).top)===Math.round(R(s2).top)&&Math.abs(R(s1).width-R(s2).width)<2&&R(s1).height>=48,
            lead:!!lead&&!!sec&&lead.offsetHeight>0&&!lead.closest('details')&&R(lead).top>R(sec).bottom,
            fold:!!document.querySelector('#more341 .result-notes321')&&!document.querySelector('#more341 .result-notes321').open&&!document.getElementById('footNote').checkVisibility(), /* 닫힌 details 안은 offsetHeight 가 남음(크롬) */over:document.documentElement.scrollWidth>innerWidth+1};});
        ok(v.sec && v.parent==='viewNext' && v.prev && JSON.stringify(v.rows)==='["relatedRead","external-links","result-notes321","restartWrap"]' && v.rowH.length===4 && v.rowH.every(h=>h>=48), `v341 ${width}px 저장·공유 다음에 카드 「더 알아보기」 · 줄 4개 순서 · 높이 48px 이상`, JSON.stringify(v));
        ok(v.navShown && v.title.length>0 && v.sameRow && v.lead && v.fold && !v.over, `v341 ${width}px 관련 글 채워짐 · 두 버튼 한 줄 같은 폭 · 안내문 카드 밖에 보임 · 계산 기준은 접힘 · 가로 넘침 없음`, JSON.stringify(v));
      }
      await page.setViewportSize({width:390,height:844});
      if(await page.locator('#more341 .external-links>summary').count()) await page.locator('#more341 .external-links>summary').click();
      ok(await page.locator('#more341 #outNaver').count()===1 && await page.locator('#outNaver').isVisible() && await page.locator('#outHogang').isVisible(), 'v341 「외부 사이트에서 확인」을 누르면 두 링크가 보임');
      if(await page.locator('#more341 .external-links>summary').count()) await page.locator('#more341 .external-links>summary').click();
      // v372 — 「더 알아보기」 안 줄 모양 한 벌: 모든 줄 끝 표시가 같은 칸(가운데 오른쪽에서 10px ±1) · 펼친 내용이 줄 글자와 같은 왼쪽 · 두 접기 간격이 같음(±2px)
      for(const width of [320,390,1264]){
        await page.setViewportSize({width,height:900}); await page.waitForTimeout(120);
        const m372=await page.evaluate(()=>{
          const sec=document.getElementById('more341'), dets=[...sec.querySelectorAll('details')], was=dets.map(d=>d.open); dets.forEach(d=>d.open=true);
          const tb=el=>{const rg=document.createRange();rg.selectNodeContents(el);const rs=[...rg.getClientRects()].filter(x=>x.width>0);return {left:Math.min(...rs.map(x=>x.left)),top:Math.min(...rs.map(x=>x.top)),bottom:Math.max(...rs.map(x=>x.bottom))};};
          const rows=[...sec.querySelectorAll(':is(#relatedReadLink,.external-links>summary,.result-notes321>summary,#restartBtn)')];
          /* v405 — 다시 계산 줄은 왼쪽 되돌이 아이콘(32)이 생겨 오른쪽 되돌이 표시를 감춤(같은 그림 두 번) → 앞 3줄만 같은 칸 · 다시 계산은 감춤 확인 */
          const icon=rows.filter(e=>e.id!=='restartBtn').map(e=>{const a=getComputedStyle(e,'::after');return a.content==='none'||a.display==='none'?null:Math.round(parseFloat(a.right)+parseFloat(a.width)/2);});
          const rsHid=getComputedStyle(document.getElementById('restartBtn'),'::after').display==='none' && getComputedStyle(document.getElementById('restartBtn'),'::before').width==='32px';
          const arw=[...sec.querySelectorAll('.external-links>a.mini>.arw')].map(e=>{const r=e.getBoundingClientRect(),p=e.parentElement.getBoundingClientRect();return {c:Math.round(p.right-(r.left+r.width/2)),glyph:getComputedStyle(e).fontSize!=='0px',img:getComputedStyle(e).backgroundImage!=='none',aria:e.getAttribute('aria-hidden')};});
          const sumL=Math.round(tb(sec.querySelector('.external-links>summary')).left);
          const inner=[...sec.querySelectorAll('.external-links>a.mini b,.result-notes321>p')].filter(e=>e.getClientRects().length).map(e=>Math.round(tb(e).left));
          const lines=[...sec.querySelectorAll('.external-links>a.mini')].map(e=>getComputedStyle(e).borderTopWidth);
          const gap=dets.map(d=>{const sm=d.querySelector('summary'),it=[...d.children].filter(c=>c!==sm&&c.getClientRects().length);return {first:Math.round(tb(it[0]).top-tb(sm).bottom),last:Math.round(d.getBoundingClientRect().bottom-tb(it[it.length-1]).bottom)};});
          dets.forEach((d,i)=>d.open=was[i]);
          return {icon,rsHid,arw,sumL,inner,lines,gap};});
        ok(m372.icon.length===3 && m372.icon.every(c=>c!==null && Math.abs(c-10)<=1) && m372.rsHid && m372.arw.length===2 && m372.arw.every(a=>Math.abs(a.c-10)<=1 && !a.glyph && a.img && a.aria==='true')
           && m372.inner.every(x=>Math.abs(x-m372.sumL)<=1) && m372.lines.every(w=>w==='0px')
           && Math.abs(m372.gap[0].first-m372.gap[1].first)<=2 && Math.abs(m372.gap[0].last-m372.gap[1].last)<=2,
           `v372·v405 ${width}px 「더 알아보기」 줄 끝 표시 같은 칸(다시 계산은 왼쪽 아이콘으로 · ↗ 그림) · 펼친 내용 왼쪽 = 줄 글자 · 두 접기 간격 같음`, JSON.stringify(m372));
      }
      await page.setViewportSize({width:390,height:844});
      ok(!errors.length, 'v341 JavaScript 오류 없음', errors.join(' | '));
    }
    // v342 — 홈 요약과 지도 탭 머리가 같은 숫자 · 목록 머리줄 범위(「조금 넘는 집도」면 ~110%) · 안내문 두 줄이 같은 왼쪽에서 시작.
    {
      mode='success'; await page.reload(); await page.evaluate(()=>document.fonts.ready); await page.setViewportSize({width:390,height:844}); await seed();
      await page.waitForFunction(()=>DEAL.status==='ready',null,{timeout:15000}); await page.waitForTimeout(300);
      const h=await page.evaluate(()=>{const b=Math.floor(LASTVIEW.price/10000);const m=distributionModel(DEAL.items||[],b,typeof DEAL.pass==='function'?DEAL.pass:null);const el=document.getElementById('heroContext');
        const n=document.querySelector('#viewNext>.easy-next-card>.nx-lead');const r=document.createRange();r.selectNodeContents(n);const lefts=[...new Set([...r.getClientRects()].map(x=>Math.round(x.left)))];
        const st=document.getElementById('stat416');   /* v416 — 비율은 그래프 위 큰 숫자로 옮김(요약 문장에는 범위 · 기간만) → 둘을 이어 읽음 */
        return {text:(st&&!st.hidden?st.innerText.replace(/\s+/g,' ')+' · ':'')+el.innerText,data:el.dataset.v342,want:m.under+'/'+m.n,n:m.n,lines:r.getClientRects().length,lefts};});
      ok(h.n>0 && h.data===h.want && /내 예상 집값 이하/.test(h.text) && !/맞는 실거래/.test(h.text), 'v342 홈 요약은 거래 건수 기준(예상 집값 이하 비율)', JSON.stringify(h));
      ok(h.lefts.length===1, 'v342 안내문 첫 문장 — 모든 줄이 같은 왼쪽에서 시작', JSON.stringify(h));
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(400);
      await page.evaluate(()=>{if(typeof paintDeals==='function')paintDeals(DEAL.lastPrice);});
      const mtab=await page.evaluate(()=>{const st=document.getElementById('stat416');return {ins:document.querySelector('#dealDistribution .dd-insight')?.innerText||'',lead:document.getElementById('dealLead').innerText,home:(st&&!st.hidden?st.innerText.replace(/\s+/g,' ')+' · ':'')+document.getElementById('heroContext').innerText};});   /* v416 — 홈 비율은 큰 숫자(stat416) */
      const pc=t=>{const v=(t.match(/(\d+)%/)||[])[1]||(/1% 미만/.test(t)?'<1':/모든 거래/.test(t)?'all':/거래(가)? 없/.test(t)?'none':'?');return v==='100'?'all':v==='0'?'none':v;};   /* v416 — 큰 숫자 「100%」 = 「모든 거래」 · 「0%」 = 「거래 없음」 */
      ok(mtab.ins && pc(mtab.ins)===pc(mtab.home) && pc(mtab.home)!=='?', 'v342 지도 탭 머리와 홈 요약의 비율이 같음', JSON.stringify(mtab));
      ok(/^예상 집값 85~100% 단지 \d+곳/.test(mtab.lead), 'v342 목록 머리줄 「예상 집값 85~100% 단지 N곳」', mtab.lead);
      const over=await page.evaluate(()=>{const k=DEAL.over;DEAL.over=true;paintDeals(DEAL.lastPrice);const t=document.getElementById('dealLead').innerText;DEAL.over=k;paintDeals(DEAL.lastPrice);return t;});
      ok(/^예상 집값 85~110% 단지 \d+곳/.test(over), 'v342 「조금 넘는 집도」를 켜면 85~110%', over);
      ok(!errors.length, 'v342 JavaScript 오류 없음', errors.join(' | '));
      await page.evaluate(()=>window.yk208Navigate('home'));
    }
    // v343 — 첫 카드: 누르는 것만 상자 · 금액 단위 글자 크기 = 총 필요 금액 · 320px 점과 이름 한 줄 · 두 금액 같은 높이 · 대출 조절 뒤에도 감쌈.
    {
      const fund=()=>page.evaluate(()=>{const q=s=>document.querySelector(s),cs=s=>q(s)?getComputedStyle(q(s)):{};const tiles=[...document.querySelectorAll('#easyBalance .rlab>div')];
        const t=q('#easyBalance .rlab>div:last-child .t'),tr=t.getBoundingClientRect(),dot=getComputedStyle(t,'::before');
        const lab=document.createRange();lab.selectNodeContents(t.firstChild);const lr=lab.getBoundingClientRect();
        return {bg:tiles.map(d=>getComputedStyle(d).backgroundColor),bw:tiles.map(d=>getComputedStyle(d).borderTopWidth),costBg:cs('#easyCostOpen').backgroundColor,
          unit:cs("#easyCash i.u").fontSize,heroUnit:cs('#heroAmount i.u').fontSize,cash:q('#easyCash').textContent,loan:q('#easyLoan').textContent,bsCash:q('#bsCash').textContent,bsLoan:q('#bsLoan').textContent,
          wrapped:!!q('#easyCash i.u')&&!!q('#easyLoan i.u'),dir:getComputedStyle(t).flexDirection,dotTop:Math.round(tr.top+parseFloat(dot.marginTop||0)),labTop:Math.round(lr.top),labH:Math.round(lr.height),
          nTops:[...document.querySelectorAll('#easyBalance .rlab .n')].map(n=>Math.round(n.getBoundingClientRect().top))};});
      const amt=s=>s.replace(/\(.*$/,'').trim();
      for(const w of [320,390]){
        await page.setViewportSize({width:w,height:844});
        await page.evaluate(()=>{Object.assign(S,{cash:30000,income:8000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,noLoan:false,loanCut:0});showResult(false);window.yk208Navigate('home');});
        await page.waitForTimeout(300);const f=await fund();
        ok(f.bg.every(b=>b==='rgba(0, 0, 0, 0)') && f.bw.every(b=>b==='0px') && f.costBg!=='rgba(0, 0, 0, 0)', `v343 ${w}px 상자는 「포함된 부대비용」 하나만`, JSON.stringify(f));
        ok(f.wrapped && f.unit===f.heroUnit && f.cash===amt(f.bsCash) && f.loan===amt(f.bsLoan), `v343 ${w}px 금액 단위 글자 = 총 필요 금액(${f.heroUnit}) · 글자는 원래와 같음`, JSON.stringify(f));
        ok(f.dir==='row' && f.nTops.length===2 && f.nTops[0]===f.nTops[1], `v343 ${w}px 이름 줄 가로 · 두 금액 같은 높이`, JSON.stringify(f));
      }
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>{Object.assign(S,{lockedPrice:300000000,loanCut:0});showResult(false);}); await page.waitForTimeout(300);
      await page.evaluate(()=>{const r=document.getElementById('loanCutRange');r.value=String(Math.floor(+r.max/2/100)*100);r.dispatchEvent(new Event('input'));}); await page.waitForTimeout(200);
      const g=await fund();
      ok(await page.locator('#loanCutToggle').isVisible() && g.wrapped && g.loan===amt(g.bsLoan) && g.cash===amt(g.bsCash), 'v343 대출을 줄여도 금액·단위 감쌈 그대로', JSON.stringify(g));
      await page.evaluate(()=>{Object.assign(S,{lockedPrice:null,loanCut:0});showResult(false);});
      ok(!errors.length, 'v343 JavaScript 오류 없음', errors.join(' | '));
      // v348 — 홈 실거래 비교: 요약 줄이 「인근 지역 포함」을 말하면 아래 「넓혔어요」 안내는 감춤 · 요약이 없을 때(조회 일부 실패)는 그대로.
      const v348=await page.evaluate(async()=>{const note=document.getElementById('resultScopeNote'),ctx=document.getElementById('heroContext');
        const keep={st:DEAL.status,wide:DEAL.wide,cmp:DEAL.compareCodes,items:DEAL.items,html:ctx.innerHTML,v:ctx.dataset.v342,hid:note.hidden};
        const tick=()=>new Promise(r=>setTimeout(r,30));
        DEAL.status='ready';DEAL.wide=true;DEAL.compareCodes=[];DEAL.items=Object.assign([],{queryIssues:[]});
        ctx.dataset.v342='1/2';ctx.innerHTML='<span class="hc-t">거래의 <b>50%</b>가 내 예상 집값 이하 · <span class="hc-nw">인근 지역 포함</span> · <span class="hc-nw">최근 3개월</span></span>';
        note.hidden=false;await tick();const a=note.hidden;
        DEAL.items=Object.assign([],{queryIssues:[{lawd:'11200',ymd:202610}]});note.hidden=false;await tick();const b=note.hidden;
        DEAL.items=Object.assign([],{queryIssues:[]});DEAL.compareCodes=['11215'];note.hidden=false;await tick();const c=note.hidden;
        Object.assign(DEAL,{status:keep.st,wide:keep.wide,compareCodes:keep.cmp,items:keep.items});ctx.innerHTML=keep.html;if(keep.v)ctx.dataset.v342=keep.v;else delete ctx.dataset.v342;note.hidden=keep.hid;
        return {a,b,c};});
      ok(v348.a===true && v348.b===false && v348.c===false, 'v348 「넓혔어요」 안내 — 요약 줄과 겹칠 때만 홈에서 감춤(조회 일부 실패 · 비교 지역일 때는 그대로)', JSON.stringify(v348));
    }
    // v330 — 지역 시트: 서울 자치구 3곳을 같은 목록에서. 누른 뒤 칸 자리·스크롤이 그대로.
    {
      reach328On=false;
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>{restart();});
      await page.locator('#welcomeStart232').click().catch(()=>{});
      await page.getByRole('button',{name:'매수 지역'}).first().click();
      await page.getByRole('button',{name:'서울',exact:true}).first().click();
      const snap=()=>page.evaluate(()=>{const p=document.getElementById('regionPane');let sc=null;for(let n=p;n&&n!==document.body;n=n.parentElement){const o=getComputedStyle(n).overflowY;if((o==='auto'||o==='scroll')&&n.scrollHeight>n.clientHeight+1){sc=n;break}}
        const c=document.querySelector('.pick330 [data-pick="11215"]').getBoundingClientRect();
        return {sgg:S.sgg,cmp:(S.compareCodes||[]).join(),top:sc?sc.scrollTop:-1,y:Math.round(c.y),h:Math.round(c.height),btn:document.getElementById('qClose').innerText,st:document.getElementById('pick330Status').innerText,tags:[...document.querySelectorAll('.pick330 .tag330')].map(t=>t.textContent+t.parentElement.dataset.pick).join(),fold:!!document.querySelector('#regionPane .primary-region,#regionPane #cmpToggle')};});
      await page.evaluate(()=>{const p=document.getElementById('regionPane');for(let n=p;n&&n!==document.body;n=n.parentElement){if(n.scrollHeight>n.clientHeight+1&&/auto|scroll/.test(getComputedStyle(n).overflowY)){n.scrollTop=140;break}}});
      const s0=await snap();
      await page.locator('.pick330 [data-pick="11215"]').click();const s1=await snap();
      await page.locator('.pick330 [data-pick="11200"]').click();await page.locator('.pick330 [data-pick="11140"]').click();const s3=await snap();
      ok(s0.top>0 && s1.sgg==='11215' && s3.cmp==='11200,11140' && s3.btn==='3개 지역 선택 완료' && s3.tags.split(',').sort().join()==='기준11215,비교11140,비교11200', 'v330 같은 목록에서 3곳 — 기준 1 · 비교 2 · 꼬리표', JSON.stringify(s3));
      ok([s1,s3].every(s=>s.top===s0.top && s.y===s0.y && s.h===s0.h) && !s3.fold, 'v330 누른 뒤 스크롤·칸 자리 그대로 · 접히는 상자 없음', JSON.stringify([s0.top,s0.y,s1.top,s1.y,s3.top,s3.y]));
      await page.locator('.pick330 [data-pick="11170"]').click();const s4=await snap();
      ok(s4.sgg==='11215' && s4.cmp==='11200,11140' && /3곳까지/.test(s4.st), 'v330 네 번째 — 안내만 · 선택 그대로');
      await page.locator('.pick330 [data-pick="11215"]').click();const s5=await snap();
      ok(s5.sgg==='11200' && s5.cmp==='11140' && s5.btn==='2개 지역 선택 완료' && s5.top===s0.top, 'v330 기준 해제 → 먼저 고른 비교가 기준');
      if(process.env.YK_AXE_PATH){
        await page.addScriptTag({path:process.env.YK_AXE_PATH});
        await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'),null,{timeout:5000}).catch(()=>{}); // v438 — 애니메이션이 멈춘 뒤 잼
        const v=await page.evaluate(async()=> (await axe.run(document.getElementById('qSheet'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
        ok(!v.length,'v330 지역 시트 접근성(3곳 고른 상태)',JSON.stringify(v));
      }
      // v334 — 앱 안 브라우저 크기(393×700)에서 구 칸이 다섯 줄 넘게 보임(이전 1~2줄) · 안내는 목록 아래에 남음
      await page.setViewportSize({width:393,height:700});
      const v334=await page.evaluate(()=>{const p=document.getElementById('regionPane');let sc=null;for(let n=p;n&&n!==document.body;n=n.parentElement){const o=getComputedStyle(n).overflowY;if(o==='auto'||o==='scroll'){sc=n;break}}
        sc.scrollTop=0;const b=sc.getBoundingClientRect();const chips=[...p.querySelectorAll('.pick330 [data-pick]')];
        const vis=chips.filter(c=>{const r=c.getBoundingClientRect();return r.top>=b.top-1&&r.bottom<=b.bottom+1}).length;
        const grid=p.querySelector('.taggrid'),tip=p.querySelector('.pick330-tip'),zc=document.querySelector('#qSheet .zonegrid .zonecard');
        return {vis,tipBelow:!!tip&&!!(grid.compareDocumentPosition(tip)&Node.DOCUMENT_POSITION_FOLLOWING)&&/규제지역/.test(tip.textContent),zoneH:Math.round(zc.getBoundingClientRect().height),title:!!p.querySelector('.pane-title.sr-only'),sheetTop:Math.round(document.getElementById('qSheet').getBoundingClientRect().top),over:document.documentElement.scrollWidth>innerWidth+1};});
      ok(v334.vis>=15 && v334.zoneH===44 && v334.sheetTop<=16, 'v334 구 칸이 다섯 줄 이상 보임(393×700) · 위 버튼 44px · 시트가 화면 위까지', JSON.stringify(v334));
      ok(v334.tipBelow && v334.title && !v334.over, 'v334 규제지역 안내는 목록 아래에 남음 · 제목은 낭독용으로 남음');
      await page.setViewportSize({width:390,height:844});
      await page.locator('#qClose').click();
      mode='success';await seed();reach328On=true;
    }
    // v352 · v353 — 첫 화면 한 장(390×844) · 입력 2단계 · 입력하면 다음 칸으로
    {
      reach328On=false;
      await page.setViewportSize({width:390,height:844});
      await page.waitForTimeout(400);   /* 앞 검사(v330) 「선택 완료」가 240ms 뒤 여는 주택 보유 시트까지 기다렸다가 닫음(닫힘 280ms) */
      await page.evaluate(()=>{if(!document.getElementById('qSheet').hidden)closeSheet('q');restart();});
      await page.waitForFunction(()=>document.getElementById('qSheet').hidden&&document.getElementById('qBack').hidden,null,{timeout:3000}).catch(()=>{});
      // v422 — 접힌 「자주 묻는 질문」 한 줄(faq)만큼은 문서가 길어져도 된다: 첫 화면(welcome232) 자체는 844 안 · 문서 높이는 844 + 그 한 줄(여백 포함)까지.
      const w352=await page.evaluate(()=>{const w=document.getElementById('welcome232');w.hidden=false;document.body.classList.add('welcome232-on');window.scrollTo(0,0);const f=document.getElementById('faq422');const fr=f?f.getBoundingClientRect():null;
        return {h:document.documentElement.scrollHeight,btn:document.getElementById('welcomeStart232').getBoundingClientRect().bottom,wb:Math.round(w.getBoundingClientRect().bottom),faq:fr?Math.round(fr.height+parseFloat(getComputedStyle(f).marginTop)):0};});
      ok(w352.wb<=844 && w352.h<=844+w352.faq && w352.faq<=72 && w352.btn<=844, 'v352 첫 화면이 390×844 한 장 안(시작 버튼 포함 · v422 접힌 자주 묻는 질문 한 줄만 더)', JSON.stringify(w352));
      await page.locator('#welcomeStart232').click();
      const st=()=>page.evaluate(()=>({stage:window.__yk353&&window.__yk353.stage(),next:!document.getElementById('stepNext353').hidden,nextDis:document.getElementById('stepNext353').disabled,
        cta:!!document.getElementById('ctaBtn').getClientRects().length,cash:!!document.getElementById('main-cash')?.getClientRects().length,region:!!document.querySelector('#crows [data-mode="region"]')?.getClientRects().length,
        sum:document.getElementById('stepSum353')?.innerText.trim()||'',focus:document.activeElement&&document.activeElement.id,sheet:!document.getElementById('qSheet').hidden,qmode:typeof QMODE!=='undefined'?QMODE:null}));
      const a=await st();
      ok(a.stage===1 && a.next && a.nextDis && !a.cta && !a.cash && a.region, 'v353 1단계 — 지역·주택만 · 「다음」은 둘 다 고르기 전 꺼짐 · 계산하기 숨김', JSON.stringify(a));
      if(process.env.YK_AXE_PATH){
        if(!(await page.evaluate(()=>typeof axe!=='undefined'))) await page.addScriptTag({path:process.env.YK_AXE_PATH});
        await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'),null,{timeout:5000}).catch(()=>{}); // v438 — 애니메이션이 멈춘 뒤 잼
        const v=await page.evaluate(async()=> (await axe.run(document.getElementById('funnel'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
        ok(!v.length,'v353 1단계 입력 화면 접근성',JSON.stringify(v));
      }
      await page.getByRole('button',{name:'매수 지역'}).first().click();
      await page.getByRole('button',{name:'서울',exact:true}).first().click();
      await page.locator('.pick330 [data-pick="11440"]').click();
      await page.locator('#qClose').click(); await page.waitForTimeout(700);
      const b=await st();
      ok(b.stage===1 && b.sheet && b.qmode==='house', 'v353 지역 선택 완료 → 주택 보유 시트(v309 그대로)', JSON.stringify(b));
      await page.locator('#houseSeg [data-house="none"]').click(); await page.waitForTimeout(800);
      const c=await st();
      ok(c.stage===2 && !c.sheet && c.cash && c.region && c.cta && c.focus==='main-cash' && await page.evaluate(()=>!document.getElementById('stepSum353').getClientRects().length), 'v353·v369 무주택 누름 → 시트 닫힘 → 2단계 · 현금 칸 포커스 · 지역 · 주택은 「내 조건」과 같은 두 줄(요약 한 줄 대신)', JSON.stringify(c));
      await page.keyboard.type('20000'); await page.keyboard.press('Enter'); await page.waitForTimeout(200);
      const d=await st();
      ok(d.focus==='main-income' && await page.evaluate(()=>S.cash===20000), 'v353 현금 칸 「다음」 → 소득 칸 포커스', JSON.stringify(d));
      await page.keyboard.type('7000'); await page.keyboard.press('Enter'); await page.waitForTimeout(700);
      const e=await st();
      ok(e.sheet && e.qmode==='debt' && await page.evaluate(()=>S.income===7000), 'v353 소득 칸 「다음」 → 기존 대출 시트(비어 있을 때)', JSON.stringify(e));
      await page.locator('#debtNone').click(); await page.waitForTimeout(800);
      const f=await st();
      ok(!f.sheet && f.focus==='ctaBtn' && await page.evaluate(()=>!document.getElementById('ctaBtn').disabled && document.getElementById('result').hidden), 'v353 기존 대출 없음 → 계산하기 버튼으로(계산은 누를 때만)', JSON.stringify(f));
      if(process.env.YK_AXE_PATH){
        await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'),null,{timeout:5000}).catch(()=>{}); // v438 — 애니메이션이 멈춘 뒤 잼
        const v=await page.evaluate(async()=> (await axe.run(document.getElementById('funnel'),{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
        ok(!v.length,'v353 2단계 입력 화면 접근성',JSON.stringify(v));
      }
      // v369 — 2단계 숫자 칸 = 한 줄(이름 왼쪽 · 칸 오른쪽 · 금액 읽기 이름 아래 · 도움말 전체 폭) · 지역 줄과 같은 줄 구성
      for(const w of [390,320]){
        await page.setViewportSize({width:w,height:844}); await page.waitForTimeout(150);
        const i369=await page.evaluate(()=>{const R=e=>e.getBoundingClientRect();const m=document.getElementById('main-cash').closest('.inline-money'),lb=R(m.querySelector('label')),fd=R(m.querySelector('.inline-money-field')),ec=m.querySelector('.inline-echo'),hp=R(m.querySelector('.inline-help')),mr=R(m),inp=document.getElementById('main-cash');
          const rg=R(document.querySelector('#crows [data-mode="region"]'));
          return {above:lb.bottom<=fd.top+1,wide:fd.width>=mr.width-48,helpField:hp.width>=fd.width-1,echoUnder:!ec.textContent.trim()||R(ec).top>=fd.bottom-2,helpWide:hp.width>=mr.width-40,fit:inp.scrollWidth<=inp.clientWidth,fs:parseFloat(getComputedStyle(inp).fontSize),fh:Math.round(fd.height),rgW:Math.round(rg.width),mW:Math.round(mr.width)};});
        /* v395 — v369 「한 줄(이름 ─ 칸)」을 옮김: 오너 2026-11-27 시안 승인(이름 위 · 값 아래 한 가지 모양). 목적(안 잘림 · 16px 이상 · 누르기 높이 · 칸 폭 같음)은 그대로. */
        ok(i369.above && i369.wide && i369.echoUnder && i369.helpField && i369.fit && i369.fs>=16 && i369.fh>=44 && Math.abs(i369.rgW-i369.mW)<=1, `v369·v395 ${w}px 2단계 현금 칸 — 이름 위 · 칸 전체 폭 · 금액 읽기 칸 아래 · 도움말 = 칸 폭 · 「20,000」 안 잘림 · 글자 16px 이상 · 칸 높이 44 이상`, JSON.stringify(i369));
      }
      await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(150);
      reach328On=true;mode='success';await seed();
      await page.evaluate(()=>window.yk208Navigate('conditions')); await page.waitForTimeout(300);
      const k=await st();
      ok(k.stage===0 && k.cash && k.region && k.cta && !k.next, 'v353 결과를 본 뒤 「내 조건」은 한 화면 그대로', JSON.stringify(k));
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForTimeout(300);
      // v354 — 홈: 하단 탭 「실거래」 · 실거래 비교는 한 줄(요약 + 「실거래 보기」가 같은 줄) · 홈 높이 · 누르면 실거래 탭
      for(const width of [320,390,1264]){
        await page.setViewportSize({width,height:844}); await page.waitForTimeout(150);
        const h354=await page.evaluate(()=>{const m=document.getElementById('easyMarket'),c=document.getElementById('heroContext').getBoundingClientRect(),o=document.getElementById('marketOpen').getBoundingClientRect();
          return {tab:document.querySelector('[data-v208-tab="map"]').innerText.trim(),h:Math.round(m.getBoundingClientRect().height),same:o.top<c.bottom&&c.top<o.bottom,right:o.left>=c.right,below:o.top>=c.bottom-1&&o.width>=m.getBoundingClientRect().width-60,   /* v369 — 374px 이하는 버튼이 문장 아래 전체 폭 */ txt:c.height>0,doc:document.documentElement.scrollHeight,reach:!!document.getElementById('reach328').getClientRects().length,over:document.documentElement.scrollWidth>innerWidth+1};});
        ok(h354.tab==='실거래' && h354.h<=(width<360?860:780) /* v454 — 「사면」 줄을 머리 + 세 숫자 칸으로(오너 시안 승인 12.20) → 약 37px 길어짐(390 · 1264: 750 · 753 · 320: 세 번째 칸이 다음 줄이라 840). 옛 한도 820/740 */ /* v416 — 그래프 위 큰 숫자 · 그래프 57 → 112px · 대표 거래 줄을 목록 줄 모양(3줄)으로 → 약 95px 길어짐(390: 620 이하 → 713 · 320: 775). 오너 「그림 임팩트」 · 「통일성 · 줄바꿈」. 옛 한도 760/620 */ /* v408 — 실거래 카드에 대표 거래 3건 · 「사면」 한 줄 · 25개 구 단추가 들어와 높이 290 → 620(320px 760). 옛 한도 290/320 */ && (width<375 ? h354.below : (h354.same && h354.right)) && h354.txt && !h354.reach && !h354.over && (width>=960 || h354.doc<=2600) /* v408·v409 — ④ 대표 거래 3건 · 「사면」 한 줄 · 25개 구 단추로 홈이 길어짐(390: 1962 → 2337 · 320: 2117 → 2548 · 합성 자료 5건 기준). ⑤ 카드는 v409에서 뺌(오너 「홈이 너무 길다」). 옛 한도 2150 */ /* v404 — D2 목록 줄 4개(현금 · 대출 · 집값 · 부대비용)로 홈이 약 180px 길어짐(390: 1795 → 1965 · 320: 1845 → 2098) — 오너가 시안 D2로 고름. 옛 한도 1850 */, `v354·v358·v363 ${width}px 홈 — 탭 「실거래」 · 실거래 비교(「4」 + 미니 분포 + 요약 옆 버튼) · 25개 구 카드 없음`, JSON.stringify(h354));
      }
      await page.setViewportSize({width:390,height:844});
      await page.locator('#marketOpen').click(); await page.waitForTimeout(300);
      ok(await page.evaluate(()=>!document.getElementById('viewDeals').hidden && document.getElementById('viewAnswer').hidden!==false || !document.getElementById('viewDeals').hidden), 'v354 「실거래 보기」 → 실거래 탭');
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForTimeout(200);
    }
    // v355 — 터치 화면(모바일 흉내): 현금 칸 「다음」→ 소득 칸(포커스 유지) → 「다음」→ 기존 대출 시트 → 없음 → 계산하기 · 값이 있으면 「완료」
    {
      const ctx355=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      const p=await ctx355.newPage(); const err355=[]; p.on('pageerror',e=>err355.push(e.message));
      await p.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));
        if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await p.goto('http://yeongkkeul.test/'); await p.evaluate(()=>document.fonts.ready);
      const st=()=>p.evaluate(()=>({bar:!document.getElementById('kbNext355').hidden,label:document.getElementById('kbNextBtn355').textContent,dis:document.getElementById('kbNextBtn355').disabled,focus:document.activeElement.id,sheet:!document.getElementById('qSheet').hidden,qmode:typeof QMODE!=='undefined'?QMODE:null}));
      await p.locator('#welcomeStart232').tap();
      await p.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();});
      await p.locator('#stepNext353').tap(); await p.waitForTimeout(200);
      await p.locator('#main-cash').tap(); await p.waitForTimeout(150);
      const a=await st();
      await p.keyboard.type('20000'); await p.waitForTimeout(100);
      const b=await st();
      ok(a.bar && a.label==='다음' && a.dis && a.focus==='main-cash' && !b.dis, 'v355 현금 칸을 누르면 「다음」 버튼(비어 있으면 꺼짐 · 입력하면 켜짐)', JSON.stringify([a,b]));
      await p.locator('#kbNextBtn355').tap(); await p.waitForTimeout(200);
      const c=await st();
      ok(c.focus==='main-income' && c.bar && c.dis, 'v355 「다음」→ 소득 칸 포커스(같은 터치 · 키보드 유지)', JSON.stringify(c));
      await p.keyboard.type('7000'); await p.waitForTimeout(100);
      await p.locator('#kbNextBtn355').tap(); await p.waitForTimeout(700);
      const d=await st();
      ok(d.sheet && d.qmode==='debt' && !d.bar && await p.evaluate(()=>S.cash===20000&&S.income===7000), 'v355 소득 칸 「다음」→ 기존 대출 시트', JSON.stringify(d));
      await p.locator('#debtNone').tap(); await p.waitForTimeout(800);
      await p.locator('#main-income').tap(); await p.waitForTimeout(150);
      const e=await st();
      await p.locator('#kbNextBtn355').tap(); await p.waitForTimeout(300);
      const f=await st();
      ok(e.label==='완료' && f.focus==='ctaBtn' && !f.bar && await p.evaluate(()=>document.getElementById('result').hidden), 'v355 값이 다 차면 「완료」→ 계산하기 버튼(계산은 누를 때만)', JSON.stringify([e,f]));
      ok(!err355.length, 'v355 터치 화면 JavaScript 오류 없음', err355.join(' | '));
      await ctx355.close();
      // v367 — 아이폰 흉내(키보드가 올라와 화면이 짧음): 「다음」→ 소득 칸, 아이폰처럼 칸 아래 끝만 키보드 위로 올린 뒤 → 칸 묶음이 「다음」 줄에 안 가림
      for(const [w,h] of [[390,470],[320,420]]){
        const c367=await browser.newContext({viewport:{width:w,height:h},isMobile:true,hasTouch:true});
        const q=await c367.newPage();
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));
          if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.locator('#welcomeStart232').tap();
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();});
        await q.locator('#stepNext353').tap(); await q.waitForTimeout(200);
        await q.locator('#main-cash').tap(); await q.waitForTimeout(450); await q.keyboard.type('20000'); await q.waitForTimeout(100);
        await q.locator('#kbNextBtn355').tap(); await q.waitForTimeout(80);
        await q.evaluate(()=>{const i=document.activeElement.getBoundingClientRect();window.scrollBy(0,i.bottom-innerHeight+6);if(window.visualViewport)visualViewport.dispatchEvent(new Event('resize'));});
        await q.waitForTimeout(400);
        const k367=await q.evaluate(()=>{const el=document.activeElement,b=el.closest('.inline-money')||el,r=b.getBoundingClientRect(),bar=document.getElementById('kbNext355'),br=bar.getBoundingClientRect(),hd=document.querySelector('.appbar').getBoundingClientRect();return {id:el.id,bar:!bar.hidden,covered:Math.max(0,Math.round(r.bottom-br.top)),underHead:Math.max(0,Math.round(hd.bottom-r.top))};});
        ok(k367.id==='main-income' && k367.bar && k367.covered===0 && k367.underHead===0, `v367 ${w}×${h} 「다음」→ 소득 칸 묶음이 「다음」 줄 · 상단 바에 안 가림(v366 약 110px 가림)`, JSON.stringify(k367));
        await c367.close();
      }
      // v370 — 아이폰 캡처(2026-11-20): 「다음」 줄이 화면 가운데에 남음 · 마지막 숫자 잘림 · 키보드 위 탭 막대
      {
        const c370=await browser.newContext({viewport:{width:393,height:600},isMobile:true,hasTouch:true});
        const q=await c370.newPage(); const e370=[]; q.on('pageerror',e=>e370.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));
          if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:300000,income:20000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForTimeout(300); await q.evaluate(()=>window.yk208Navigate('conditions')); await q.waitForTimeout(300);
        await q.locator('#main-income').tap(); await q.waitForTimeout(500);
        const a=await q.evaluate(()=>{const bar=document.getElementById('kbNext355');bar.style.transform='translateY(-165px)';bar.style.top='100px';window.scrollBy(0,-20);return true;});
        await q.waitForTimeout(250);
        const b=await q.evaluate(()=>{const bar=document.getElementById('kbNext355'),nav=document.getElementById('v208Nav'),pad=document.getElementById('kbPad370');
          return {bar:!bar.hidden,tf:bar.style.transform,barBottom:Math.round(bar.getBoundingClientRect().bottom),ih:innerHeight,nav:nav?getComputedStyle(nav).display:'none',pad:pad?parseFloat(pad.style.height):-1};});
        await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(250);
        const c=await q.evaluate(()=>{const p=document.getElementById('kbPad370');return {nav:getComputedStyle(document.getElementById('v208Nav')).display,pad:p?parseFloat(p.style.height):-1};});
        ok(b.bar && b.tf==='' && Math.abs(b.barBottom-b.ih)<=1 && b.nav==='none' && b.pad>=360 && c.nav!=='none' && c.pad===0, 'v370 「다음」 줄 — 화면을 움직이면 자리 다시 셈(옛 자리 165px 위 → 화면 아래) · 떠 있는 동안 탭 막대 감춤 · 아래 여유 칸(닫으면 0)', JSON.stringify({b,c}));
        // v371 — 줄은 보이는 영역(visualViewport) 아래 끝 기준으로 놓음(innerHeight에 기대지 않음): 가짜 보이는 영역(위 120 · 높이 300)으로 잼
        await q.locator('#main-income').tap(); await q.waitForTimeout(300);
        const v371=await q.evaluate(()=>{const bar=document.getElementById('kbNext355'),real=window.visualViewport;const fake={offsetTop:120,height:300,addEventListener(){},removeEventListener(){}};
          /* 아이폰처럼 innerHeight(700)가 고정 요소 기준 높이(600)와 다른 경우 — 옛 방식(bottom:0 + innerHeight로 끌어올림)은 100px 어긋남 */
          const ihD=Object.getOwnPropertyDescriptor(window,'innerHeight')||Object.getOwnPropertyDescriptor(Window.prototype,'innerHeight'),vvD=Object.getOwnPropertyDescriptor(window,'visualViewport')||Object.getOwnPropertyDescriptor(Window.prototype,'visualViewport');
          Object.defineProperty(window,'visualViewport',{configurable:true,get:()=>fake});Object.defineProperty(window,'innerHeight',{configurable:true,get:()=>700});
          window.__yk355.place();const r=bar.getBoundingClientRect();
          Object.defineProperty(window,'innerHeight',ihD);Object.defineProperty(window,'visualViewport',vvD);
          const tf=bar.style.transform;bar.style.top='';bar.style.transform='';window.__yk355.place();return {bottom:Math.round(r.bottom),tf,ih:innerHeight};});
        ok(v371.bottom===420 && v371.tf==='' && v371.ih===600, 'v371 「다음」 줄 아래 끝 = 보이는 영역 아래 끝(위 120 + 높이 300 = 420) · innerHeight가 달라도(아이폰) 그대로', JSON.stringify(v371));
        await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(200);
        const fits=[];
        for(const w of [393,320]){
          await q.setViewportSize({width:w,height:600}); await q.waitForTimeout(150);
          for(const v of ['300000','1000000']){
            await q.locator('#main-cash').tap(); await q.fill('#main-cash',v); await q.waitForTimeout(120);
            fits.push(await q.evaluate(([w,v])=>{const i=document.getElementById('main-cash'),c=getComputedStyle(i),cv=document.createElement('canvas').getContext('2d');cv.font=`${c.fontWeight} ${c.fontSize} ${c.fontFamily}`;
              const tw=cv.measureText(i.value).width+(i.value.length-1)*(parseFloat(c.letterSpacing)||0);return {w,v:i.value,fs:parseFloat(c.fontSize),slack:Math.round(i.clientWidth-tw)};},[w,v]));
          }
        }
        /* v395 — 칸이 전체 폭이 되어 7자리도 큰 글자(--t1)로 들어감 → 「7자리부터 16px」 대신 아이폰 차이(약 18px)보다 큰 여유 20px 이상을 잠금. */
        ok(fits.every(f=>f.slack>=20 && f.fs>=16), 'v370·v395 숫자 칸 — 「300,000」 · 「1,000,000」이 393 · 320px 칸 안에 20px 이상 여유(아이폰 안쪽 폭이 약 18px 좁음) · 16px 이상', JSON.stringify(fits));
        ok(!e370.length, 'v370 JavaScript 오류 없음', e370.join(' | '));
        await c370.close();
      }
      await page.evaluate(()=>window.yk208Navigate('conditions')); await page.waitForTimeout(200);
      const m355=await page.evaluate(()=>{const c=document.getElementById('main-cash');c.focus();return {vis:!!c.getClientRects().length,focus:document.activeElement===c,exists:!!document.getElementById('kbNext355'),hidden:document.getElementById('kbNext355').hidden};});
      ok(m355.vis && m355.focus && m355.exists && m355.hidden, 'v355 마우스 화면에서는 「다음」 버튼 안 띄움(Enter 그대로)', JSON.stringify(m355));
      await page.evaluate(()=>{document.activeElement.blur();window.yk208Navigate('home');}); await page.waitForTimeout(200);
    }
    // v356 · v357 — 홈 머리 월 상환액 한 줄 · 실거래 탭 [내 지역 | 서울 25개 구]
    {
      reach328On=true; reach328Fail=''; reach328Missing=false; mode='success';
      await page.setViewportSize({width:390,height:844});
      await page.reload(); await page.evaluate(()=>document.fonts.ready); await seed();
      // v369 — 카드 머리 한 모양(① ② ③ ④ · 더 알아보기 = 16px 굵게 같은 색) · 번호 24px · 머리 월 상환액 줄 없음 · 카드 사이 연결선 없음 · 합계 테두리 없음
      const h369=await page.evaluate(()=>{const q=['#flow358 .f-step','#payTile>.ans-k','#easyMarket>.m358','#more341>h2'];const st=[...document.querySelectorAll(q.join(','))].filter(e=>e.getClientRects().length).map(e=>{const c=getComputedStyle(e);return c.fontSize+'/'+c.fontWeight+'/'+c.color;});
        const b=[...document.querySelectorAll('#flow358 .f-step b,#viewAnswer .n358')].filter(e=>e.getClientRects().length).map(e=>Math.round(e.getBoundingClientRect().width));
        return {n:st.length,kinds:[...new Set(st)],badges:[...new Set(b)],hm:!!document.getElementById('heroMonthly356'),line:getComputedStyle(document.getElementById('payTile'),'::before').content,join:getComputedStyle(document.querySelector('#flow358 .f-join span')).borderTopWidth};});
      /* v404 — 머리 글자 16 → 19 · 번호(24px) → 입체 아이콘 36(번호는 감춤) — 「한 모양」 목적 그대로 */
      const ic369=await page.evaluate(()=>[...document.querySelectorAll('#flow358 .f-step,#payTile>.ans-k,#easyMarket>.m358')].filter(e=>e.getClientRects().length).map(e=>{const c=getComputedStyle(e,'::before');return c.width+'|'+(c.backgroundImage.startsWith('url(')?'ic':'-');}));
      ok(h369.n===5 && h369.kinds.length===1 && /^19px\/700\//.test(h369.kinds[0]) && h369.badges.length===0 && ic369.length===4 && ic369.every(x=>x==='36px|ic') && !h369.hm && (h369.line==='none'||h369.line==='normal') && h369.join==='0px', 'v369·v404 홈 카드 머리 한 모양(5곳 19px 굵게 · 번호 대신 입체 아이콘 36) · 머리 월 상환액 줄 없음 · 연결선 · 합계 테두리 없음', JSON.stringify({h369,ic369}));
      // v358 — 자금 흐름 그림 = 원래 표시값(세 조건) · 글자 13px 이상 · 부대비용 → 시트
      const f358=async()=>page.evaluate(()=>{const f=document.getElementById('flow358'),t=id=>(document.getElementById(id).textContent||'').replace(/\s+/g,''),v=q=>(f.querySelector(q+' .f-v').childNodes[0]?.textContent||'').replace(/\s+/g,'');
        const sizes=[...f.querySelectorAll('*')].filter(e=>e.childNodes.length&&[...e.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&e.getClientRects().length).map(e=>parseFloat(getComputedStyle(e).fontSize));
        return {cash:v('.f-cash')===t('easyCash'),loan:v('.f-loan')===t('easyLoan'),total:f.querySelector('.f-total').textContent.replace(/\s+/g,'')===t('heroAmount'),price:v('.f-price')===t('easyPrice'),cost:v('.f-cost')===t('easyCost'),
          loanHidden:f.querySelector('.f-loan').hidden,min:Math.min(...sizes),old:!!document.querySelector('#fundingOverview .budget-summary').getClientRects().length||!!document.querySelector('#easyBalance>.ratio').getClientRects().length};});
      const fa=await f358();
      await page.evaluate(()=>{Object.assign(S,{cash:50000,income:12000,sgg:'41135',sido:'경기도',group:'metro',houseStatus:'first',debtMonthly:80,lockedPrice:null});showResult(false);}); await page.waitForTimeout(400);
      const fb=await f358();
      ok([fa,fb].every(x=>x.cash&&x.loan&&x.total&&x.price&&x.cost&&!x.loanHidden&&!x.old&&x.min>=13), 'v358 자금 흐름 숫자 = 원래 표시값(현금 · 대출 · 합계 · 집값 · 부대비용, 두 조건) · 옛 덩어리 감춤 · 글자 13px 이상', JSON.stringify([fa,fb]));
      await page.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await page.waitForTimeout(400);
      await page.locator('#flow358 .f-cost').click(); await page.waitForTimeout(400);
      ok(await page.evaluate(()=>!document.getElementById('whySheet').hidden), 'v358 「부대비용 ›」 → 비용 조정 시트(원래 버튼)');
      await page.evaluate(()=>closeSheet()); await page.waitForTimeout(400);
      await page.evaluate(()=>{S.noLoan=true;S.lockedPrice=null;showResult(false);}); await page.waitForTimeout(300);
      ok(await page.evaluate(()=>document.getElementById('payTile').hidden), 'v356·v369 대출 안 받기 — 월 상환액 카드 없음');
      const fc=await f358();
      ok(fc.loanHidden && fc.cash && fc.total && fc.price && fc.cost, 'v358 대출 안 받기 — 대출 조각 없음 · 나머지 값은 원래 표시값', JSON.stringify(fc));
      await page.evaluate(()=>{S.noLoan=false;S.lockedPrice=null;}); await seed();
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(300);
      const s1=await page.evaluate(()=>({seg:!document.getElementById('seg357').hidden,mode:window.__yk357.mode(),reach:!!document.getElementById('reach328').getClientRects().length,card:!!document.getElementById('dealCard').getClientRects().length,pressed:document.querySelector('#seg357 [data-seg357="mine"]').getAttribute('aria-pressed')}));
      ok(s1.seg && s1.mode==='mine' && !s1.reach && s1.card && s1.pressed==='true', 'v357 실거래 탭은 「내 지역」부터 — 25개 구 카드 감춤 · 내 지역 실거래 보임', JSON.stringify(s1));
      reach328Calls.length=0; reach328Bulk.length=0;
      ok(reach328Bulk.length===0, 'v357 (전제) 「서울 25개 구」를 누르기 전 25개 구 조회 0번');
      await page.locator('#seg357 [data-seg357="reach"]').click();
      await page.waitForFunction(()=>document.getElementById('reach328Go').hidden,null,{timeout:10000}).catch(()=>{});
      const s2=await page.evaluate(()=>({mode:window.__yk357.mode(),tiles:document.querySelectorAll('#reach328Map .reach328-tile:not(.is-wait) b').length,card:!!document.getElementById('dealCard').getClientRects().length,reach:!!document.getElementById('reach328').getClientRects().length}));
      ok(s2.mode==='reach' && s2.reach && !s2.card && s2.tiles===25 && reach328Bulk.length===3 && reach328Calls.length===0, 'v357 「서울 25개 구」를 누르면 바로 불러옴(묶음 3번 · 구별 0번) · 내 지역 카드는 감춤', JSON.stringify([s2,reach328Bulk.length,reach328Calls.length]));
      await page.locator('#reach328Map [data-reach="11320"]').click();
      await page.waitForFunction(()=>window.YK_BROWSE==='11320' && DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{}); await page.waitForTimeout(300);
      const s3=await page.evaluate(()=>({mode:window.__yk357.mode(),browse:window.YK_BROWSE,card:!!document.getElementById('dealCard').getClientRects().length,bar:!document.getElementById('browse345').hidden}));
      ok(s3.mode==='mine' && s3.browse==='11320' && s3.card && s3.bar, 'v357 구를 누르면 「내 지역」 쪽에서 그 구 둘러보기', JSON.stringify(s3));
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForTimeout(200);
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357.show('reach',{query:false})); await page.evaluate(()=>window.yk208Navigate('home'));
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(200);
      ok(await page.evaluate(()=>window.__yk357.mode()==='mine'), 'v357 다른 화면에서 실거래 탭으로 오면 늘 「내 지역」부터');
      await page.evaluate(()=>window.yk208Navigate('home'));
      await page.evaluate(()=>{Object.assign(S,{sgg:'26350',sido:'부산광역시',group:'other',lockedPrice:null,compareCodes:[]});showResult(false);});
      await page.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(200);
      const s4=await page.evaluate(()=>({seg:!document.getElementById('seg357').hidden,reachHidden:document.getElementById('reach328').hidden,mode:window.__yk357.mode()}));
      ok(!s4.seg && s4.reachHidden && s4.mode==='mine', 'v357 서울·수도권이 아니면(부산) 전환 버튼 없음(25개 구 카드 기준 v328 그대로)', JSON.stringify(s4));
      reach328On=false; await page.evaluate(()=>window.yk208Navigate('home'));
      await page.reload(); await page.evaluate(()=>document.fonts.ready); mode='success'; await seed();
    }
    // v359 — 390px 주요 화면에 보이는 글자 13px 이상 · 입력 칸 이름 16px · 줄 높이 56px
    {
      reach328On=true; reach328Fail=''; mode='success';
      await page.setViewportSize({width:390,height:844});
      await page.reload(); await page.evaluate(()=>document.fonts.ready);
      const minFs=(root)=>page.evaluate((root)=>{const R=document.querySelector(root);const w=document.createTreeWalker(R,NodeFilter.SHOW_TEXT);let n,min=99,at='';
        while(n=w.nextNode()){const t=n.textContent.trim();if(!t)continue;const el=n.parentElement;if(!el.getClientRects().length||el.closest('.sr-only'))continue;const r=el.getBoundingClientRect();if(r.width<2||r.height<2)continue;
          const c=getComputedStyle(el);if(c.clip==='rect(0px, 0px, 0px, 0px)')continue;let fs=parseFloat(c.fontSize);if(fs===0)continue;
          if(el.closest('svg')){const svg=el.closest('svg'),vb=svg.viewBox&&svg.viewBox.baseVal;if(vb&&vb.width)fs=fs*svg.getBoundingClientRect().width/vb.width;}
          if(fs<min){min=fs;at=t.slice(0,16);}}
        return {min:Math.round(min*10)/10,at};},root);
      const res={};
      await page.evaluate(()=>{restart();});
      await page.evaluate(()=>{const w=document.getElementById('welcome232');w.hidden=false;document.body.classList.add('welcome232-on');});
      res.first=await minFs('#welcome232');
      await page.locator('#welcomeStart232').click(); await page.waitForTimeout(200);
      res.input1=await minFs('#app');
      const row=await page.evaluate(()=>{const c=document.querySelector('#crows [data-mode="region"]');return {h:Math.round(c.getBoundingClientRect().height),k:parseFloat(getComputedStyle(c.querySelector('.k')).fontSize)};});
      await page.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await page.locator('#stepNext353').click(); await page.waitForTimeout(200);
      res.input2=await minFs('#app');
      const lab=await page.evaluate(()=>parseFloat(getComputedStyle(document.querySelector('#crows .inline-money>label')).fontSize));
      await seed(); res.home=await minFs('#app');
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(300); res.dealsMine=await minFs('#app');
      await page.locator('#seg357 [data-seg357="reach"]').click(); await page.waitForFunction(()=>document.getElementById('reach328Go').hidden,null,{timeout:10000}).catch(()=>{}); res.dealsReach=await minFs('#app');
      await page.evaluate(()=>window.yk208Navigate('compare')); await page.waitForTimeout(300); res.compare=await minFs('#app');
      await page.evaluate(()=>window.yk208Navigate('conditions')); await page.waitForTimeout(300); res.cond=await minFs('#app');
      // v364 — 25개 구 칸: 320px 5열(칸 44px 이상 · 구 이름 13px) / 390px 지도 위치 그대로
      await page.evaluate(()=>window.yk208Navigate('map')); await page.evaluate(()=>window.__yk357.show('reach',{query:false}));
      const t364=async()=>page.evaluate(()=>{const ts=[...document.querySelectorAll('#reach328Map .reach328-tile')].filter(e=>e.getClientRects().length);const ws=ts.map(e=>e.getBoundingClientRect().width);
        const inl=ts.filter(e=>e.style.gridColumn).slice(0,6).every(e=>getComputedStyle(e).gridColumnStart===String(e.style.gridColumn).split('/')[0].trim());
        return {n:ts.length,min:Math.round(Math.min(...ws)),cols:getComputedStyle(document.getElementById('reach328Map')).gridTemplateColumns.trim().split(/\s+/).length,name:ts[0]?parseFloat(getComputedStyle(ts[0].querySelector('span')).fontSize):0,inl};});
      await page.setViewportSize({width:320,height:700}); await page.waitForTimeout(250);
      const n364=await t364();
      await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(250);
      const w364=await t364();
      ok(n364.n===25 && n364.cols===5 && n364.min>=44 && n364.name>=13 && w364.n===25 && w364.cols===6 && w364.inl, 'v364 25개 구 — 320px 5열(칸 44px 이상 · 이름 13px) · 390px 지도 위치 그대로', JSON.stringify({n364,w364}));
      await page.evaluate(()=>window.yk208Navigate('home'));
      // v365 — 320px 매수 지역 시트: 가로 넘침 없음 · 「기준」 칸 이름 안 잘림 · 꼬리표 13px / 부대비용 금액 상자 빈 곳 누르면 입력칸
      await page.setViewportSize({width:320,height:700});
      await page.evaluate(()=>window.yk208Navigate('conditions')); await page.waitForTimeout(250);
      await page.locator('#crows [data-mode="region"]').click(); await page.waitForTimeout(400);
      await page.getByRole('button',{name:'서울',exact:true}).first().click(); await page.locator('.pick330 [data-pick="11440"]').click(); await page.waitForTimeout(250);
      const r365=await page.evaluate(()=>{const sh=document.getElementById('qSheet'),c=document.querySelector('.pick330 .chip.is-base330'),t=c&&c.querySelector('.tag330');const name=c?[...c.childNodes].filter(n=>n.nodeType===3||!n.classList.contains('tag330')):[];
        return {over:sh.scrollWidth>sh.clientWidth+1,chipTrunc:c?c.scrollWidth>c.clientWidth+1:null,tag:t?parseFloat(getComputedStyle(t).fontSize):0,act:Math.round(document.querySelector('#qSheet .sheet-actions').getBoundingClientRect().right)<=innerWidth};});
      await page.evaluate(()=>closeSheet('q')); await page.waitForTimeout(400);
      await page.setViewportSize({width:390,height:844}); await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForTimeout(200);
      await page.locator('#flow358 .f-cost').click(); await page.waitForTimeout(500);
      /* v386 — 금액 상자가 글자 + 밑줄이 되어 상자 안 빈 곳(왼쪽 위 4px)이 입력칸으로 채워짐 → 빈 곳은 밑줄 아래 누르는 영역(::after · 상자 아래 4px)으로. 「빈 곳을 눌러도 입력칸」이라는 뜻은 그대로. */
      const box=await page.evaluate(()=>{const a=document.querySelector('#whySheet .costrow .amt');const inp=a.querySelector('input');const r=a.getBoundingClientRect(),ri=inp.getBoundingClientRect();const px=r.left+4,py=r.bottom+4;return {x:Math.round(px),y:Math.round(py),inside:!(px>=ri.left&&px<=ri.right&&py>=ri.top&&py<=ri.bottom)&&document.elementFromPoint(px,py)===a,id:inp.id,dis:inp.disabled,small:parseFloat(getComputedStyle(document.querySelector('#whySheet .costrow .nm small')).fontSize)};});
      await page.mouse.click(box.x,box.y); await page.waitForTimeout(150);
      const foc=await page.evaluate(()=>document.activeElement&&document.activeElement.id);
      await page.evaluate(()=>closeSheet('why')); await page.waitForTimeout(400);
      ok(!r365.over && r365.chipTrunc===false && r365.tag>=13 && r365.act && box.inside && !box.dis && foc===box.id && box.small>=13, 'v365 320px 매수 지역 — 가로 넘침 없음 · 「기준」 칸 이름 안 잘림 · 꼬리표 13px / 부대비용 금액 상자 빈 곳 → 입력칸 · 보조 글자 13px', JSON.stringify({r365,box,foc}));
      ok(Object.values(res).every(r=>r.min>=13), 'v359 390px 첫 화면 · 입력 1·2단계 · 홈 · 실거래(내 지역 · 25개 구) · 비교 · 내 조건 — 보이는 글자 13px 이상(SVG는 화면 크기로 환산)', JSON.stringify(res));
      ok(row.h>=56 && row.k>=16 && lab>=16, 'v359 입력 — 줄 높이 56px 이상 · 칸 이름 16px', JSON.stringify({row,lab}));
      // v360 — 비교(3곳 담음) 글자 13px 이상 · 금액 한 줄 · 표 테두리 한 겹 · 거래 상세 「거래가 흐름」 한 겹 · 네이버 링크 낭독 이름
      /* 테스트 실거래 금액은 예상 집값 범위 밖이라 목록 줄이 없음 → 앱의 담기 형식(cmpSnap · cmpStore)으로 3곳을 넣음 */
      await page.evaluate(()=>{const seen=new Set(),list=[];for(const x of (DEAL.items||[])){if(!(Number(x.amountMan)>0))continue;const s=cmpSnap(x);if(seen.has(s.k))continue;seen.add(s.k);list.push(s);if(list.length===3)break;}cmpStore(list);if(typeof cmpSync==='function')cmpSync();});
      /* 거래 상세 「거래가 흐름」: 같은 구조(.dealbox > .trend)를 실거래 화면에 놓고 규칙만 잼 */
      const tr360=await page.evaluate(()=>{const host=document.getElementById('dealList')||document.getElementById('viewDeals');const box=document.createElement('div');box.className='dealbox';box.innerHTML='<div class="trend"><button type="button" class="trend-open">거래가 흐름</button></div>';host.appendChild(box);
        const c=getComputedStyle(box.querySelector('.trend')),r={l:c.borderLeftWidth,r:c.borderRightWidth,top:c.borderTopWidth,rad:c.borderTopLeftRadius};box.remove();return r;});
      await page.evaluate(()=>window.yk208Navigate('compare')); await page.waitForTimeout(500);
      res.compare3=await minFs('#app');
      const c360=await page.evaluate(()=>{const n=cmpLoad().length,tb=document.querySelector('#viewCompare .v253-compare-scroll>table'),m=document.querySelector('#viewCompare tr.cmp-hero td>.cmp-money234'),ps=m?[getComputedStyle(m).flexDirection,getComputedStyle(m).flexWrap]:[];
        const a=document.querySelector('#viewCompare a.cmp-naver');return {n,tbBorder:tb?getComputedStyle(tb).borderTopWidth:'?',oneLine:ps[0]==='row'&&ps[1]==='wrap',naver:a?{txt:a.textContent.trim(),aria:a.getAttribute('aria-label'),href:!!a.getAttribute('href')}:null};});
      ok(c360.n===3 && res.compare3.min>=13 && c360.oneLine && c360.tbBorder==='0px' && c360.naver && /네이버에서 찾기/.test(c360.naver.aria) && c360.naver.href && tr360 && tr360.l==='0px' && tr360.r==='0px' && tr360.rad==='0px' && tr360.top!=='0px',
         'v360 비교 3곳 — 글자 13px 이상 · 금액 가로 한 줄 배치(안 들어가면 꺾임 · v259 두 줄 고정 풂) · 표 테두리 한 겹 · 네이버 링크 낭독 이름 그대로 / 거래 상세 「거래가 흐름」은 위 구분선만', JSON.stringify({c360,min:res.compare3,tr360}));
      await page.evaluate(()=>{try{localStorage.removeItem(CMP_KEY);}catch(e){}});
      // v361 — 넓은 화면 균형: 홈 좌우 칸 끝 맞춤(「저장 · 공유 + 더 알아보기」는 오른쪽 칸) · 실거래 목록 2열 · 전환 버튼 최대 폭 / 390px는 그대로
      const lay361=async()=>page.evaluate(()=>{const R=id=>document.getElementById(id).getBoundingClientRect();window.yk208Navigate('home');const f=R('fundingOverview'),n=document.querySelector('#viewNext>.card').getBoundingClientRect(),m=R('easyMarket');   /* v363 — 넓은 화면에서 #viewNext를 풀어(display:contents) 저장 · 공유 줄을 잼 */
        window.yk208Navigate('map');const dl=getComputedStyle(document.getElementById('dealList')),so=parseFloat(getComputedStyle(document.querySelector('#viewDeals .deal-tools .sortseg')).maxWidth)||9999,sg=document.getElementById('seg357').getBoundingClientRect().width;window.yk208Navigate('home');
        return {fb:Math.round(f.bottom),fl:Math.round(f.left),nb:Math.round(n.bottom),nx:Math.round(n.left),fr:Math.round(f.right),nTop:Math.round(n.top),mb:Math.round(m.bottom),nw:Math.round(n.width),vw:innerWidth,cols:dl.display==='grid'?(/minmax/.test(dl.gridTemplateColumns)?dl.gridTemplateColumns.match(/minmax/g).length:dl.gridTemplateColumns.trim().split(/\s+/).length):1,so:Math.round(so),sg:Math.round(sg)};});
      await page.setViewportSize({width:1264,height:900}); await page.waitForTimeout(300);
      const w361=await lay361();
      await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(300);
      const m361=await lay361();
      /* v409 — ④에 대표 거래가 들어와 오른쪽 칸이 길어져(차이 약 255px) 「저장 · 공유」를 왼쪽 칸 자금 흐름 카드 바로 아래로 옮김. 좌우 칸 끝 200px 이하라는 목적은 그대로 — 왼쪽 끝 = 저장 줄 · 오른쪽 끝 = ④. 옛 조건: 저장 줄이 오른쪽 칸 ④ 아래 */
      ok(Math.abs(w361.nx-w361.fl)<=1 && w361.nTop>=w361.fb && w361.nTop-w361.fb<=20 && Math.abs(w361.nb-w361.mb)<=200 && w361.cols===2 && w361.so<=560 && w361.sg<=480, 'v361·v363·v409 1264px — 「저장 · 공유」 왼쪽 칸 자금 흐름 바로 아래 · 좌우 칸 끝 차이 200px 이하(점검 전 약 300px) · 실거래 목록 2열 · 전환 버튼 최대 폭', JSON.stringify(w361));
      ok(m361.cols===1 && m361.nw>=m361.vw-48 && m361.nTop>=m361.fb, 'v361 390px — 한 줄 배치 그대로(목록 1열 · 더 알아보기 전체 폭 · 예산 카드 아래)', JSON.stringify(m361));
      // v362 — 대출 한도 식 그림(화면 숫자로 식이 맞을 때만) · 거래 상세 현금 여유 표(합계가 맞을 때만) · ※ 안내 접기
      const eq362=async(c)=>page.evaluate(c=>{Object.assign(S,{mciCovered:false,loanCap:null,noLoan:false},c,{lockedPrice:null});showResult(false);
        const t=e=>e?(e.textContent||'').replace(/\s+/g,''):'',eq=document.getElementById('eq362'),room=document.getElementById('roomTip'),after=document.getElementById('limitAfterRoom'),bind=document.querySelector('#limits .limitrow.bind .v');
        return {eq:!!eq,b:eq?t(eq.querySelectorAll('b')[0]):'',r:eq?t(eq.querySelectorAll('b')[1]):'',a:eq?t(eq.querySelectorAll('b')[2]):'',bind:t(bind),room:t(room),after:t(after&&after.querySelector('strong')),roomShown:room&&getComputedStyle(room).display!=='none'&&!room.hidden,afterShown:after&&getComputedStyle(after).display!=='none'&&!after.hidden};},c);
      const e1=await eq362({cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0});
      const e2=await eq362({cash:15000,income:15000,sgg:'11680',sido:'서울특별시',group:'seoul',houseStatus:'first',debtMonthly:0});
      ok(e1.eq && e1.b===e1.bind && e1.room.includes(e1.r) && e1.a===e1.after && !e1.roomShown && !e1.afterShown, 'v362 대출 한도 식 — 적용 기준 − 방공제 = 한도(세 숫자 = 화면 값 · 같은 뜻의 글 줄은 접힘)', JSON.stringify(e1));
      ok(!e2.eq && e2.roomShown && e2.afterShown, 'v362 화면 숫자로 식이 안 맞으면(1만원 반올림 차이) 그림 없이 원래 글 그대로', JSON.stringify(e2));
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(200);
      const wf362=await page.evaluate(async()=>{const host=document.getElementById('viewDeals');const mk=(gap,parts)=>{const d=document.createElement('div');d.className='deal-afford';d.innerHTML='<p class="da-gap">예상 대출 포함 · '+gap+'</p><p class="da-why">'+parts+'</p>';host.appendChild(d);return d;};
        const a=mk('현금 2,154만원 여유','<span>집값 3,912만원 낮음</span> + <span>부대비용 61만원 줄어듦</span> − <span>대출 1,819만원 줄어듦</span>');
        const b=mk('현금 2,155만원 여유','<span>집값 3,912만원 낮음</span> + <span>부대비용 61만원 줄어듦</span> − <span>대출 1,819만원 줄어듦</span>');
        await new Promise(r=>setTimeout(r,80));
        const ra={drawn:!!a.querySelector('.wf362'),why:getComputedStyle(a.querySelector('.da-why')).display,sum:(a.querySelector('.wf-sum')||{}).textContent,rows:a.querySelectorAll('.wf362 .wf-row').length},rb={drawn:!!b.querySelector('.wf362'),why:getComputedStyle(b.querySelector('.da-why')).display};a.remove();b.remove();
        const d=document.querySelector('#viewDeals details.dn362');return {ra,rb,notes:!!d&&!!d.querySelector('#dealNote')&&!!d.querySelector('#dealFoot'),order:d?getComputedStyle(d).order:''};});
      ok(wf362.ra.drawn && wf362.ra.rows===3 && wf362.ra.why==='none' && /2,154만원/.test(wf362.ra.sum) && !wf362.rb.drawn && wf362.rb.why!=='none', 'v362 현금 여유 표 — 부호 붙여 더한 값이 합계와 같을 때만(1만원 틀리면 원래 글)', JSON.stringify(wf362));
      ok(wf362.notes && wf362.order!=='' && wf362.order!=='0', 'v362 실거래 ※ 안내 → 「목록 기준」 접기(목록 아래 자리 그대로)', JSON.stringify(wf362));
      // v363 — 홈 ④ 미니 분포 = 실거래 탭 분포(같은 점 수) · 넓은 화면 「더 알아보기」 아래 전체 폭
      await page.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await page.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{}); await page.waitForTimeout(400);
      await page.evaluate(()=>window.yk208Navigate('home')); await page.waitForTimeout(200);
      const mi363=await page.evaluate(()=>{const m=document.getElementById('mini363'),src=document.querySelector('#dealDistribution .dd-strip');const cnt=e=>e?e.querySelectorAll('svg *:not(title):not(defs):not(defs *)').length:-1;   /* v416 — 복제 그림에 그러데이션 정의(defs)를 더함 · 점 · 막대 수는 같음 */
        return {has:!!m,hidden:m?m.hidden:null,src:!!src,a:cnt(m),b:cnt(src),aria:m?m.getAttribute('aria-hidden'):'',h:m?Math.round(m.getBoundingClientRect().height):0,mark:m?(m.querySelector('.dd-mark')||{}).textContent:'',srcMark:src?(src.querySelector('.dd-mark')||{}).textContent:''};});
      ok(mi363.has && (mi363.src ? (!mi363.hidden && mi363.a===mi363.b && mi363.a>0 && mi363.mark===mi363.srcMark && mi363.h>40) : mi363.hidden) && mi363.aria==='true', 'v363 홈 ④ 미니 분포 — 실거래 탭 분포와 같은 점 · 같은 「내 예상 집값」 표시(꾸밈 · 낭독 제외)', JSON.stringify(mi363));
      await page.setViewportSize({width:1264,height:900}); await page.waitForTimeout(300);
      const w363=await page.evaluate(()=>{const R=e=>e.getBoundingClientRect();const share=R(document.querySelector('#viewNext>.card')),more=R(document.getElementById('more341')),mk=R(document.getElementById('easyMarket')),fo=R(document.getElementById('fundingOverview'));return {gap:Math.round(share.top-fo.bottom),left:Math.round(share.left-fo.left),moreW:Math.round(more.width),moreTop:Math.round(more.top),fb:Math.round(fo.bottom),mb:Math.round(mk.bottom),vw:innerWidth};});   /* v409 — 저장 · 공유 줄은 왼쪽 칸 자금 흐름 바로 아래(옛: ④ 바로 아래) */
      await page.setViewportSize({width:390,height:844}); await page.waitForTimeout(200);
      ok(w363.gap>=0 && w363.gap<=24 && Math.abs(w363.left)<=1 && w363.moreW>=900 && w363.moreTop>=w363.fb && w363.moreTop>=w363.mb, 'v363·v409 1264px — 저장 · 공유 줄은 자금 흐름 바로 아래(24px 이하 · 왼쪽 칸) · 더 알아보기는 두 칸 아래 전체 폭', JSON.stringify(w363));
      // v366 — 실거래 머리: 「대출 규칙이 달라…」 → 지역별 기준 예상 집값 표(내 지역 = 화면 값 · 다른 지역 = dealBudgetFor) · 「넓혔어요」 접음
      await page.evaluate(()=>window.yk208Navigate('map')); await page.waitForTimeout(200);
      const t366=await page.evaluate(()=>{const box=document.getElementById('dealDistribution');if(!box)return {nobox:true};
        const keep=DEAL.items; DEAL.items=(keep||[]).concat([{lawd:'41281',amountMan:30000,name:'검사단지',areaM2:84,y:2026,m:10,d:1}]);
        const a=document.createElement('p');a.className='dd-note dd-scope';a.textContent='고양시 덕양구는 대출 규칙이 달라 그 지역 기준 예상 집값으로 나눴어요.';
        const b=document.createElement('p');b.className='dd-note dd-scope';b.textContent='맞는 거래가 적어 인근 지역까지 넓혔어요.';box.append(b,a);window.__yk366.fix();
        const t=(a.nextElementSibling&&a.nextElementSibling.classList.contains('rt366'))?a.nextElementSibling:null,rows=t?[...t.querySelectorAll('tr')].map(r=>[r.querySelector('th').firstChild.textContent.trim(),r.querySelector('td').textContent.trim()]):[];
        const r={rows,own:(document.getElementById('dealBudget')||{}).textContent,dy:formatWon(dealBudgetFor('41281')*10000),ruleHidden:getComputedStyle(a).position==='absolute'&&a.getBoundingClientRect().width<=1,wideHidden:getComputedStyle(b).position==='absolute'&&b.getBoundingClientRect().width<=1,cap:t?getComputedStyle(t.querySelector('.rt-cap')).display:''};
        if(t)t.remove();a.remove();b.remove();DEAL.items=keep;return r;});
      ok(t366.rows&&t366.rows.length>=2&&t366.rows[0][1]===String(t366.own).trim()&&t366.rows.some(r=>r[0]==='고양시 덕양구'&&r[1]===t366.dy)&&t366.rows.filter(r=>r[0]==='고양시 덕양구').length===1&&t366.ruleHidden&&t366.wideHidden&&t366.cap!=='none', 'v366 실거래 머리 — 지역별 기준 예상 집값 표(내 지역 = 화면 값 · 덕양구 = dealBudgetFor) · 원래 문장은 낭독용 · 「넓혔어요」 접음', JSON.stringify(t366));
      // v369 — 실거래 탭: 점 그림 감춤(홈 ④에만) · 밑줄 탭 · 목록 줄(위치 · 면적 · 거래 활발 한 줄 전체 폭 · 차이 칩 셋째 줄 · 꺾쇠만) — 검사 자료엔 목록 줄이 없어 같은 마크업 한 줄을 잠깐 넣어 잼
      for(const w of [390,320]){
        await page.setViewportSize({width:w,height:844}); await page.waitForTimeout(150);
        const d369=await page.evaluate(()=>{const R=e=>e.getBoundingClientRect();const strip=document.querySelector('#viewDeals #dealDistribution .dd-strip');
          const list=document.getElementById('dealList'),wrap=document.createElement('div');wrap.className='dealwrap';
          wrap.innerHTML='<button type="button" class="deal" data-deal="0" aria-expanded="false"><span class="nm">검사단지</span><span class="amt">4억 1,156만원</span><span class="deal-meta"><span class="deal-place">고양시 덕양구 합성동</span><span class="deal-area">전용 59㎡ · <b>24평</b></span><span class="hotrow"><span class="hot">거래 활발</span></span></span><span class="budget-gap"><span class="sr-only">고양시 덕양구 기준 </span>예상 집값보다 <span class="budget-delta is-under"><b class="budget-basis" aria-hidden="true">덕양구 기준</b> 3,912만원 낮음</span></span><span class="deal-expand">거래 상세 <span class="caret" aria-hidden="true"></span></span></button>';
          list.prepend(wrap);const d=wrap.firstChild,dr=R(d),me=R(d.querySelector('.deal-meta')),gp=R(d.querySelector('.budget-delta')),ex=d.querySelector('.deal-expand'),xr=R(ex),hot=getComputedStyle(d.querySelector('.hot')),am=R(d.querySelector('.amt'));
          const seg=document.querySelector('#seg357 [aria-pressed="true"]');
          const r={strip:strip?!!strip.getClientRects().length:null,metaWide:me.width>=dr.width-4,gapRow3:gp.top>=me.bottom-1,exRight:xr.right>=dr.right-2&&xr.top>=me.bottom-1,exFont:getComputedStyle(ex).fontSize,exLabel:ex.textContent.includes('거래 상세'),hotBg:hot.backgroundColor,amtRow1:am.bottom<=me.top+1,
            segBg:getComputedStyle(document.getElementById('seg357')).backgroundColor,segBar:seg?getComputedStyle(seg,'::after').backgroundColor:''};
          wrap.remove();return r;});
        ok(d369.strip!==true && d369.metaWide && d369.gapRow3 && d369.exRight && d369.exFont==='0px' && d369.exLabel && /rgba\(0, 0, 0, 0\)|transparent/.test(d369.hotBg) && d369.amtRow1 && /rgba\(0, 0, 0, 0\)/.test(d369.segBg) && d369.segBar==='rgb(36, 88, 255)', `v369 ${w}px 실거래 탭 — 점 그림 없음 · 밑줄 탭 · 목록 줄 3단(위치 · 면적 전체 폭 · 차이 칩 · 꺾쇠만, 낭독은 「거래 상세」)`, JSON.stringify(d369));
      }
      await page.setViewportSize({width:390,height:844});
      await page.evaluate(()=>window.yk208Navigate('home'));
      await page.evaluate(()=>window.yk208Navigate('home'));
      reach328On=false; await page.evaluate(()=>window.yk208Navigate('home'));
      await page.reload(); await page.evaluate(()=>document.fonts.ready); mode='success'; await seed();
    }
    if(process.env.YK_AXE_PATH){
      await page.addScriptTag({path:process.env.YK_AXE_PATH});
      for(const width of [320,390,1264]){
        await page.setViewportSize({width,height:844});
        for(const tab of ['home','map','compare','conditions']){
          await page.evaluate(t=>window.yk208Navigate(t),tab);
          await page.waitForTimeout(250); // 120ms 버튼 색상 전환 완료 후 실제 정지 상태 검사
          // v438 — 화면 등장(v232-reveal 180ms · 투명도 0→1)이 기계 부하로 250ms를 넘기면 반투명 글자를 재서 color-contrast가 갈렸음(v436 · v437 실행에서 1264 compare).
          //   돌고 있는 애니메이션이 없을 때까지 기다린 뒤 잼(최대 5초 — 넘기면 그대로 재서 실패가 드러나게). 기준 · 규칙은 그대로.
          await page.waitForFunction(()=>document.getAnimations().every(a=>a.playState!=='running'),null,{timeout:5000}).catch(()=>{});
          const violations=await page.evaluate(async()=> (await axe.run(document,{runOnly:{type:'tag',values:['wcag2a','wcag2aa','wcag21a','wcag21aa','best-practice']}})).violations.map(v=>({id:v.id,nodes:v.nodes.map(n=>n.target)})));
          ok(!violations.length,`v321 ${width}px ${tab} 접근성`,JSON.stringify(violations));
        }
      }
    }
    // v373 — 화면에 그려진 글자 가운데 Pretendard 글자 범위 밖(기기 글꼴로 그려지는 것) 전수: 첫 화면 · 결과(접기 모두 펼침) · 탭 넷 · 입력 시트 넷.
    //        v374부터 예외 없음(「−」는 YK Minus 조각). 「✓」 자리는 그림인지도 함께 잼.
    {
      const p373=await browser.newPage({viewport:{width:390,height:844},hasTouch:true});const e373=[];p373.on('pageerror',e=>e373.push(e.message));
      await p373.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await p373.goto('http://yeongkkeul.test/');await p373.evaluate(()=>document.fonts.ready);
      const scan373=()=>p373.evaluate(()=>{
        const st=[...document.querySelectorAll('style')].map(x=>x.textContent).join('\n').match(/@font-face\s*\{[^}]*\}/g).join('\n'); // v374 — 「YK Minus」(U+2212) 조각도 함께 셈
        const R=[...st.matchAll(/unicode-range:([^}]*)/g)].flatMap(m=>m[1].split(',').map(x=>x.trim().replace('U+','')).map(x=>{const [a,b]=x.split('-');return [parseInt(a,16),parseInt(b||a,16)];}));
        const has=cp=>cp<=0x20||cp===0xA0||R.some(([a,b])=>cp>=a&&cp<=b);const out=[];
        const where=el=>(el.id?'#'+el.id:el.tagName.toLowerCase()+'.'+String(el.className).trim().split(/\s+/)[0])+'<'+((el.parentElement&&el.parentElement.closest('[id]'))||{}).id;
        const add=(t,w)=>{for(const ch of t){if(!has(ch.codePointAt(0)))out.push(ch+' '+w);}};
        const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
        while(n=tw.nextNode()){const el=n.parentElement;if(!el||el.closest('script,style,noscript,svg')||!el.getClientRects().length)continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden'||parseFloat(cs.fontSize)===0||cs.color==='rgba(0, 0, 0, 0)')continue;add(n.textContent,where(el));}
        for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length)continue;for(const ps of ['::before','::after']){const m=(getComputedStyle(el,ps).content||'').match(/^"(.*)"$/s);if(m)add(m[1],where(el)+ps);}}
        return {ranges:R.length,out};});
      const all373=[];let ranges373=0;const push373=async lab=>{const r=await scan373();ranges373=Math.max(ranges373,r.ranges);r.out.forEach(x=>all373.push(lab+': '+x));};
      await push373('첫 화면');
      await p373.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await p373.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      for(const tab of ['home','map','compare','conditions']){await p373.evaluate(t=>window.yk208Navigate(t),tab);await p373.waitForTimeout(300);await p373.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true));await push373(tab);}
      await p373.evaluate(()=>window.yk208Navigate('map'));await p373.waitForTimeout(300);await p373.evaluate(()=>{const d=document.getElementById('dealRegions');if(d)d.open=true;});
      const chip373=await p373.evaluate(()=>{const c=document.querySelector('#dealRegionChips .chip.is-on');if(!c)return null;const b=getComputedStyle(c,'::before');return {content:b.content,w:b.width,mr:b.marginRight,mask:(b.webkitMaskImage||b.maskImage||'').startsWith('url(')};});
      await p373.evaluate(()=>window.yk208Navigate('home'));
      for(const [st,md] of [[0,'cash'],[1,'income'],[1,'debt'],[2,'region']]){await p373.evaluate(([a,b])=>{try{closeSheet();}catch(e){}openQ(a,b);},[st,md]);await p373.waitForTimeout(350);await p373.evaluate(()=>document.querySelectorAll('#qSheet details').forEach(d=>d.open=true));await push373('입력 시트 '+md);}
      await p373.evaluate(()=>{try{closeSheet();}catch(e){}S.debtMonthly=0;openQ(1,'debt');});await p373.waitForTimeout(350);
      const debt373=await p373.evaluate(()=>{const e=document.getElementById('debtNone');if(!e||!e.getClientRects().length)return null;const a=getComputedStyle(e,'::after');return {content:a.content,img:/url\(/.test(a.backgroundImage)};});
      ok(ranges373>100 && !all373.length && !e373.length,'v373·v374 기기 글꼴로 그려지는 글자 0개(Pretendard · YK Minus 범위 밖 · 예외 없음) — 첫 화면 · 결과 · 탭 넷 · 입력 시트 넷',JSON.stringify({ranges373,all373:all373.slice(0,12),e373}));
      ok(chip373 && chip373.content==='""' && chip373.w==='14px' && chip373.mr==='4px' && chip373.mask && debt373 && debt373.content==='"선택됨"' && debt373.img,
         'v373 「✓」 자리 그림 — 실거래 지역 칩(14px · 글자와 4px 띄움) · 「기존 대출 없음」 꼬리표',JSON.stringify({chip373,debt373}));
      await p373.close();
    }
    // v374 — 「−」를 실제로 그린 글꼴(Chrome 개발자 도구 「사용된 글꼴」 · CSS.getPlatformFontsForNode): 안내 페이지 4개의 식 · 계산기 결과 화면 시험 글자
    {
      const p374=await browser.newPage({viewport:{width:390,height:844}});const fontReq374=[];
      await p374.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(/YKMinus/.test(u.pathname))fontReq374.push(u.pathname);if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      const cdp=await p374.context().newCDPSession(p374);await cdp.send('DOM.enable');await cdp.send('CSS.enable');
      const used374=async()=>{const {root}=await cdp.send('DOM.getDocument',{depth:-1});const {nodeId}=await cdp.send('DOM.querySelector',{nodeId:root.nodeId,selector:'#probe374'});if(!nodeId)return 'no-probe';const r=await cdp.send('CSS.getPlatformFontsForNode',{nodeId});return r.fonts.map(f=>f.familyName).join(',');};
      const res374={};
      for(const pg of ['budget-examples','buying-costs','dsr-income-table','price-band-cap']){
        await p374.goto('http://yeongkkeul.test/'+pg+'.html');await p374.evaluate(()=>document.fonts.ready);
        await p374.evaluate(()=>{const tw=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=tw.nextNode()){const i=n.textContent.indexOf('−');if(i<0||!n.parentElement.getClientRects().length)continue;const r=n.splitText(i);r.splitText(1);const sp=document.createElement('span');sp.id='probe374';r.replaceWith(sp);sp.appendChild(r);return;}});
        await p374.evaluate(()=>document.fonts.ready);await p374.waitForTimeout(150);res374[pg]=await used374();
      }
      await p374.goto('http://yeongkkeul.test/');await p374.evaluate(()=>document.fonts.ready);const reqBefore374=fontReq374.length;
      await p374.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await p374.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{});
      const lazy374=fontReq374.length===reqBefore374;   // 「−」가 안 보이는 화면에서는 조각을 받지 않음
      await p374.evaluate(()=>{const sp=document.createElement('span');sp.id='probe374';sp.textContent='−1%p';document.getElementById('viewAnswer').prepend(sp);});
      await p374.evaluate(()=>document.fonts.ready);await p374.waitForTimeout(150);res374.index=await used374();
      ok(Object.values(res374).every(v=>/^(.*,)?YK Minus(,.*)?$/.test(v) && !/Inter|DejaVu|Noto|Liberation/.test(v.replace(/Pretendard Variable/g,''))) && lazy374,
         'v374 「−」를 YK Minus 조각이 그림 — 안내 페이지 4개 · 계산기(시험 글자) · 「−」 없는 결과 화면에서는 조각을 안 받음',JSON.stringify({res374,lazy374,fontReq374}));
      await p374.close();
    }
    // v375 — 「다음」 줄은 키보드가 있을 때만: 아이폰 캡처(2026-11-21)와 같은 길(주택 보유 → 생애최초 → 0.3초 뒤 코드 초점)에서 줄이 감춰지는지 ·
    //        그 칸을 누르면 / 이름표를 누르면 / 키보드가 올라오면(보이는 영역 흉내) 뜨는지 · 마우스 화면은 그대로 안 뜨는지
    {
      const c375=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});
      const q=await c375.newPage(); const e375=[]; q.on('pageerror',e=>e375.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      const st375=()=>q.evaluate(()=>{const bar=document.getElementById('kbNext355'),r=bar.getBoundingClientRect();return {focus:document.activeElement.id,bar:!bar.hidden,label:document.getElementById('kbNextBtn355').textContent,bottom:Math.round(r.bottom),vvBottom:Math.round(visualViewport.offsetTop+visualViewport.height)};});
      await q.locator('#welcomeStart232').tap();
      await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';renderAnswered();syncCta();}); await q.waitForTimeout(200);
      await q.locator('#crows [data-mode="house"]').tap(); await q.waitForTimeout(400);
      await q.locator('[data-house="first"]').tap(); await q.waitForTimeout(900);
      const a=await st375();                                    // 코드 초점 · 키보드 없음 → 줄 감춤
      await q.locator('#main-cash').tap(); await q.waitForTimeout(150);
      const b=await st375();                                    // 사용자가 칸을 누름 → 줄
      await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(1100);
      await q.evaluate(()=>document.getElementById('main-cash').focus()); await q.waitForTimeout(100);
      const c=await st375();                                    // 누름 없이 코드 초점 → 감춤
      const d=await q.evaluate(()=>{const real=window.visualViewport,vvD=Object.getOwnPropertyDescriptor(window,'visualViewport')||Object.getOwnPropertyDescriptor(Window.prototype,'visualViewport');
        const fake={offsetTop:0,offsetLeft:0,width:innerWidth,height:innerHeight-320,scale:1,addEventListener(){},removeEventListener(){}};
        Object.defineProperty(window,'visualViewport',{configurable:true,get:()=>fake}); real.dispatchEvent(new Event('resize'));
        const bar=document.getElementById('kbNext355'),r=bar.getBoundingClientRect(),out={bar:!bar.hidden,top:Math.round(r.top),want:Math.round(innerHeight-320-r.height)};
        Object.defineProperty(window,'visualViewport',vvD); return out;});   // 키보드가 올라옴(안드로이드 등) → 줄 · 보이는 영역 아래 끝
      await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(150);
      await q.locator('label[for="main-income"]').tap(); await q.waitForTimeout(150);
      const e=await st375();                                    // 이름표를 누름 → 줄
      ok(a.focus==='main-cash' && !a.bar && b.bar && b.label==='다음' && Math.abs(b.bottom-b.vvBottom)<=1 && c.focus==='main-cash' && !c.bar && d.bar && Math.abs(d.top-d.want)<=1 && e.focus==='main-income' && e.bar && !e375.length,
         'v375 「다음」 줄 — 생애최초 뒤 코드 초점엔 감춤 · 칸 누름 / 이름표 누름 / 키보드 올라옴에 뜸(자리는 보이는 영역 아래 끝)',JSON.stringify({a,b,c,d,e,e375}));
      await c375.close();
      const c375d=await browser.newContext({viewport:{width:1264,height:900}});const qd=await c375d.newPage();
      await qd.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await qd.goto('http://yeongkkeul.test/'); await qd.evaluate(()=>document.fonts.ready);
      await qd.locator('#welcomeStart232').click(); await qd.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();});
      await qd.locator('#stepNext353').click(); await qd.waitForTimeout(200); await qd.locator('#main-cash').click(); await qd.waitForTimeout(100); await qd.locator('#main-cash').click(); await qd.waitForTimeout(100);
      const dsk=await qd.evaluate(()=>({focus:document.activeElement.id,bar:!document.getElementById('kbNext355').hidden}));
      ok(dsk.focus==='main-cash' && !dsk.bar,'v375 마우스 화면(1264px)은 칸을 눌러도 「다음」 줄 없음(v355 그대로)',JSON.stringify(dsk));
      await c375d.close();
    }
    // v376 — 결과 화면 ④ 작은 그래프: 규칙이 다른 인근 지역(고양시 덕양구) 점은 테두리만(v380부터 막대 조각으로 같은 뜻) · 채운 파란 점은 「내 예상 집값」 선 왼쪽에만 · 설명 한 줄(320 · 390 · 1264)
    {
      const item376=(lawd,i,amt)=>({name:'검증'+lawd+'-'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:amt,buildYear:2015,floor:5,y:2026,m:11,d:1+i});
      for(const width of [320,390,1264]){
        const c376=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c376.newPage();const e376=[];q.on('pageerror',e=>e376.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const lawd=u.searchParams.get('lawd');const amts=lawd==='41281'?[33000,32000,34000,15000]:[15000,16000,30000,31000,29000];return route.fulfill({json:{ok:true,items:amts.map((a,i)=>item376(lawd,i,a)),total:amts.length}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
        // v380에서 점 → 막대: 같은 뜻(규칙이 다른 지역은 흰 속 + 테두리 · 채운 파랑은 선 왼쪽에만)을 막대 조각으로 잼
        const m376=await q.evaluate(()=>{const root=document.getElementById('mini363'),svg=root&&root.querySelector('.dd-strip svg');if(!svg)return {svg:false};
          const line=[...svg.querySelectorAll('line')].find(l=>l.getAttribute('stroke')==='#2458FF'),lx=+line.getAttribute('x1'),rs=[...svg.querySelectorAll('rect[data-seg380]')];
          const other=rs.filter(r=>/^o[uo]$/.test(r.getAttribute('data-seg380'))),note=root.querySelector('.dd-other376');
          return {svg:true,n:rs.length,circles:svg.querySelectorAll('circle').length,blueRight:rs.filter(r=>r.getAttribute('fill')==='#2458FF'&&+r.getAttribute('x')>lx).length,other:other.length,
            otherOk:other.every(r=>r.getAttribute('fill')==='#fff'&&r.getAttribute('stroke-width')==='2'),otherBlue:other.filter(r=>r.getAttribute('stroke')==='#2458FF').length,
            note:note?note.textContent:'',noteVis:!!(note&&note.getClientRects().length),overflow:document.documentElement.scrollWidth>innerWidth};});
        ok(m376.svg && m376.n>0 && m376.circles===0 && m376.blueRight===0 && m376.other>=1 && m376.otherOk && m376.otherBlue>=1 && /고양시 덕양구/.test(m376.note) && /테두리 막대/.test(m376.note) && /그 지역 예상 집값 기준/.test(m376.note) && m376.noteVis && !m376.overflow && !e376.length,
           `v376(v380 막대) ${width}px ④ 작은 그래프 — 덕양구 조각은 흰 속 + 테두리 2 · 채운 파랑은 선 왼쪽에만 · 설명 한 줄`,JSON.stringify({m376,e376}));
        await c376.close();
      }
    }
    // v377 — 글자 스케일: 목록 이름 16 · 금액 19 · 「거래의 N%」 16 + 숫자 --t2 · 비교 탭 19/14/16 · 보이는 글자에 굵기 550 · 650 없음(320 · 390 · 1264)
    {
      const item377=(lawd,i)=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i%3],buildYear:2015,floor:5,y:2026,m:11,d:1+i});
      for(const width of [320,390,1264]){
        const c377=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c377.newPage();const e377=[];q.on('pageerror',e=>e377.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const lawd=u.searchParams.get('lawd');return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5].map(i=>item377(lawd,i)),total:6}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const heavy=()=>q.evaluate(()=>[...document.querySelectorAll('body *')].filter(el=>el.getClientRects().length&&[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim())&&/^(550|650)$/.test(getComputedStyle(el).fontWeight)&&!el.closest('.reportwrap,#reportwrap')).map(el=>(el.id||el.className||el.tagName)+':'+getComputedStyle(el).fontWeight).slice(0,6));
        const bad=[]; await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150); bad.push(...await heavy());
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400); bad.push(...await heavy());
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(500); await q.evaluate(()=>document.querySelectorAll('#viewDeals details').forEach(d=>d.open=true)); bad.push(...await heavy());
        const m=await q.evaluate(()=>{const px=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).fontSize+'/'+getComputedStyle(e).fontWeight:'none';};const t2=getComputedStyle(document.documentElement).getPropertyValue('--t2').trim();
          return {nm:px('#dealList .dealwrap>.deal>.nm'),amt:px('#dealList .dealwrap>.deal>.amt'),ins:px('#dealDistribution .dd-insight'),insB:px('#dealDistribution .dd-insight b'),t2,overflow:document.documentElement.scrollWidth>innerWidth};});
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(400); bad.push(...await heavy());
        const c=await q.evaluate(()=>{const px=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).fontSize:'none';};return {h2:px('#cmpBody h2'),p:px('#cmpBody p'),btn:px('#cmpBody .v208-primary')};});
        ok(m.nm==='16px/600' && m.amt==='19px/700' && m.ins.startsWith('16px') && m.insB.startsWith(m.t2+'/') && c.h2==='19px' && c.p==='14px' && c.btn==='14px' /* v397 — 작은 파란 버튼 14(「실거래 보기」와 같은 규칙)로 옮김 · 옛 16 */ && !bad.length && !m.overflow && !e377.length,
           `v377 ${width}px 글자 스케일 — 목록 16/600 · 19/700 · 「거래의 N%」 16 + 숫자 --t2 · 비교 19/14/14(v397) · 굵기 550 · 650 없음`,JSON.stringify({m,c,bad,e377}));
        await c377.close();
      }
    }
    // v378 — 모서리 스케일(10 · 14 · 20 · 26 · 알약 · 원 · 4px 이하 표식) 밖 0 — 예외: 체크 상자 #noLoanBox 7px · 공유 이미지 카드 안 · 입력 묶음 위/아래만 20 · 켜진 버튼에 #1F5BFF 없음(320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c378=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c378.newPage();const e378=[];q.on('pageerror',e=>e378.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const scan=()=>q.evaluate(()=>{const OK=new Set(['10px','14px','20px','26px']);const bad=[],blue=[];
          for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length||el.closest('#reportCard,.reportwrap,#reportwrap')||el.id==='noLoanBox')continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden')continue;
            const r=el.getBoundingClientRect();if(r.width<4||r.height<4)continue;
            if(el.tagName==='BUTTON'&&!el.disabled&&/rgb\(31, 91, 255\)/.test(cs.backgroundColor))blue.push(el.id||el.className);
            if(cs.backgroundColor==='rgba(0, 0, 0, 0)'&&cs.borderTopWidth==='0px'&&cs.boxShadow==='none')continue;
            for(const rad of [cs.borderTopLeftRadius,cs.borderTopRightRadius,cs.borderBottomRightRadius,cs.borderBottomLeftRadius]){const v=parseFloat(rad);if(!v||OK.has(rad)||v<=4||v>=Math.min(r.width,r.height)/2-0.5)continue;bad.push((el.id||String(el.className).split(' ')[0]||el.tagName)+':'+rad);break;}}
          return {bad:[...new Set(bad)].slice(0,8),blue};});
        const all={bad:[],blue:[]};const add=r=>{all.bad.push(...r.bad);all.blue.push(...r.blue);};
        add(await scan()); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(250); add(await scan());
        await q.locator('#stepNext353').click(); await q.waitForTimeout(400); add(await scan());
        const corners=await q.evaluate(()=>[...document.querySelectorAll('#crows>.crow,#crows>.inline-money,#crows>.main-no-loan')].filter(e=>e.getClientRects().length).map(e=>{const c=getComputedStyle(e);return [c.borderTopLeftRadius,c.borderBottomLeftRadius].join(' ');}));
        await q.evaluate(()=>openQ(0,'cash')); await q.waitForTimeout(350); await q.fill('#qBox input','20000').catch(()=>{}); await q.waitForTimeout(150); add(await scan());
        await q.evaluate(()=>{try{closeSheet('q')}catch(e){};Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300); add(await scan());
        for(const t of ['map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t); await q.waitForTimeout(400); add(await scan());}
        const want=['20px 0px','0px 20px','20px 0px','0px 0px','0px 0px','0px 20px'];
        ok(!all.bad.length && !all.blue.length && corners.length===6 && corners.every((c,i)=>c===want[i]) && !e378.length,
           `v378 ${width}px 모서리 스케일 밖 0(체크 상자 · 공유 이미지 예외) · 입력 묶음 위/아래만 20 · 켜진 버튼 #1F5BFF 없음`,JSON.stringify({bad:[...new Set(all.bad)],blue:[...new Set(all.blue)],corners,e378}));
        await c378.close();
      }
    }
    // v379 — 보이는 테두리 색은 선 #D6DFEC · 입력/선택지 #A4AFC3 둘 + 정해 둔 예외(포커스/선택 파랑 · 비교 빈 칸 점선 · 꼬리표 · 꺾쇠 · 범례 · 알림)뿐 · 조건 미리보기 면 #2458FF(320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c379=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c379.newPage();const e379=[];q.on('pageerror',e=>e379.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.mouse.move(1,1);
        const scan=lab=>q.evaluate(lab=>{const OK=new Set(['#D6DFEC','#A4AFC3','#2458FF','#5C85FF','#D6E0F3','#192332','#5F6B7D','#FFFFFF','#8792A8','#465262']);const bad=[],seen={};
          const hex=c=>{const m=c.match(/rgba?\(([^)]+)\)/);if(!m)return c;const v=m[1].split(',').map(Number);if(v.length===4&&v[3]===0)return '';return '#'+v.slice(0,3).map(x=>Math.round(x).toString(16).padStart(2,'0')).join('').toUpperCase();};
          for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length||el.closest('#reportCard'))continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden')continue;
            const r=el.getBoundingClientRect();if(r.width<2||r.height<1)continue;
            for(const sd of ['Top','Right','Bottom','Left']){const st=cs['border'+sd+'Style'];if(cs['border'+sd+'Width']==='0px'||st==='none'||st==='hidden')continue;const c=hex(cs['border'+sd+'Color']);if(!c)continue;
              seen[c]=(seen[c]||0)+1;if(OK.has(c)||(c==='#BBC3CF'&&st==='dashed'))continue;bad.push(lab+':'+(el.id||String(el.className).split(' ')[0]||el.tagName)+':'+sd+':'+c);}}
          const cp=document.getElementById('condPreview');const cpBg=cp&&cp.getClientRects().length?getComputedStyle(cp).backgroundColor:'';
          return {bad:[...new Set(bad)].slice(0,8),seen,cpBg};},lab);
        const all={bad:[],seen:{},cp:[]};const add=r=>{all.bad.push(...r.bad);for(const k in r.seen)all.seen[k]=(all.seen[k]||0)+r.seen[k];if(r.cpBg)all.cp.push(r.cpBg);};
        add(await scan('첫화면')); await q.locator('#welcomeStart232').click(); await q.mouse.move(1,1); await q.waitForTimeout(150);
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(250);
        await q.locator('#stepNext353').click(); await q.mouse.move(1,1); await q.waitForTimeout(400); add(await scan('입력'));
        for(const [a,b] of [[0,'cash'],[1,'debt'],[2,'region'],[0,'house']]){await q.evaluate(([a,b])=>{try{closeSheet('q')}catch(e){};openQ(a,b);},[a,b]); await q.waitForTimeout(350); add(await scan('시트 '+b));}
        await q.evaluate(()=>{try{closeSheet('q')}catch(e){};Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
        for(const t of ['home','map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t); await q.waitForTimeout(400); await q.evaluate(()=>document.querySelectorAll('details').forEach(d=>d.open=true)); add(await scan(t));}
        /* v390 — 「선 대신 면」으로 선이 줄어 개수 조건(#D6DFEC 100 · #A4AFC3 50 이상)은 뺌. 남은 선의 색은 그대로 이 둘 + 정해 둔 예외뿐. */
        ok(!all.bad.length && all.cp.length>0 && all.cp.every(c=>c==='rgb(36, 88, 255)') && !e379.length,
           `v379 ${width}px 테두리 색 — 선 #D6DFEC · 입력/선택지 #A4AFC3 + 정해 둔 예외뿐 · 조건 미리보기 #2458FF`,JSON.stringify({bad:[...new Set(all.bad)],seen:all.seen,cp:all.cp,e379}));
        await c379.close();
      }
    }
    // v380 — ④ 작은 그래프 = 12칸 막대: 칸마다 건수가 「분포 자세히」 막대 숫자와 같음 · 합 = 그래프 안 건수 · 점 없음 · ③ 원 숨김 · 「세전 소득의 N%」 보임(320 · 390 · 1264)
    {
      const item380=(lawd,i,amt)=>({name:'검증'+lawd+'-'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:amt,buildYear:2015,floor:5,y:2026,m:11,d:1+i});
      for(const width of [320,390,1264]){
        const c380=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c380.newPage();const e380=[];q.on('pageerror',e=>e380.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const lawd=u.searchParams.get('lawd');const amts=lawd==='41281'?[33000,32000,34000,15000,52000]:[15000,16000,23000,30000,31000,29000,26000,26500,39000,9000];return route.fulfill({json:{ok:true,items:amts.map((a,i)=>item380(lawd,i,a)),total:amts.length}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
        const m380=await q.evaluate(()=>{const svg=document.querySelector('#mini363 .dd-strip svg'),src=document.querySelector('#dealDistribution .dd-strip svg');if(!svg)return {svg:false};
          const per=[...svg.querySelectorAll('g.bars380>g')].map(g=>{const t=(g.querySelector('title')||{}).textContent||'';const m=t.match(/^(\d+)~/);return {i:m?+m[1]:NaN,n:+(t.match(/(\d+)건$/)||[])[1]};});
          const det=[...document.querySelectorAll('#dealDistribution .dd-bars text')].map(t=>+t.textContent);
          const shown=+(((document.querySelector('#dealDistribution .dd-method')||{}).textContent||'').match(/그래프 안 (\d+)건/)||[])[1];
          const ring=document.querySelector('#payTile .v288-ring'),pt=document.querySelector('#payTile .ans-pct');
          return {svg:true,circles:svg.querySelectorAll('circle').length+(src?src.querySelectorAll('circle').length:0),sum:per.reduce((a,p)=>a+p.n,0),nonzero:det.filter(n=>n>0),bars:per.map(p=>p.n),shown,
            ring:ring?getComputedStyle(ring).display:'none',pct:pt?pt.textContent.replace(/\s+/g,' ').trim():'',pctVis:!!(pt&&pt.getClientRects().length),overflow:document.documentElement.scrollWidth>innerWidth};});
        ok(m380.svg && m380.circles===0 && m380.bars.length>=3 && m380.sum===m380.shown && JSON.stringify(m380.bars)===JSON.stringify(m380.nonzero) && m380.ring==='none' && /세전 소득의\s*\d+\s*%/.test(m380.pct) && m380.pctVis && !m380.overflow && !e380.length,
           `v380 ${width}px ④ 막대 — 칸 건수 = 「분포 자세히」 막대 숫자 · 합 = 그래프 안 건수 · 점 없음 · ③ 원 숨김 · 「세전 소득의 N%」 보임`,JSON.stringify({m380,e380}));
        await c380.close();
      }
    }
    // v381 — 주택 보유 시트: 처음 · 생애최초/무주택이면 「적용」 줄 없음(아래 여백 ≥ 24) · 1주택 이상이면 보임 / ≤360 「이미지 저장」 그림이 버튼 안에 / 꺾쇠 2px(320 · 360 · 390 · 1264)
    {
      for(const width of [320,360,390,1264]){
        const c381=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c381.newPage();const e381=[];q.on('pageerror',e=>e381.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        const vis=()=>q.evaluate(()=>{const a=document.querySelector('#qSheet .sheet-actions');return !!(a&&a.getClientRects().length);});
        await q.evaluate(()=>openQ(0,'house')); await q.waitForTimeout(350);
        const h0=await vis(), pad=await q.evaluate(()=>{const s=document.getElementById('qSheet'),e=document.getElementById('houseEcho');return Math.round(s.getBoundingClientRect().bottom-e.getBoundingClientRect().bottom);});
        await q.locator('#houseSeg [data-house="multi"]').click(); await q.waitForTimeout(250); const h1=await vis();
        await q.evaluate(()=>{closeSheet('q');S.houseStatus='first';openQ(0,'house');}); await q.waitForTimeout(350); const h2=await vis();
        await q.evaluate(()=>{closeSheet('q');openQ(0,'cash');}); await q.waitForTimeout(350); const h3=await vis();
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
        const b381=await q.evaluate(()=>{const o=document.getElementById('outSave'),ic=o&&o.querySelector('.action-icon'),t=o&&o.querySelector('.txt b');if(!o||!ic)return null;const ob=o.getBoundingClientRect(),ib=ic.getBoundingClientRect(),tb=t.getBoundingClientRect();
          const ch=document.querySelector('#marketOpen .chev-r'),fv=document.querySelector('.flow358 button.f-cost .f-v');
          return {iconW:Math.round(ib.width),inside:ib.right<=ob.right-8&&tb.left>=ob.left+8&&tb.right<=ib.left,chev:ch?getComputedStyle(ch).borderRightWidth:'',fv:fv?getComputedStyle(fv,'::after').content+' '+getComputedStyle(fv,'::after').borderRightWidth:''};});
        ok(!h0 && pad>=24 && h1 && !h2 && h3 && b381 && b381.iconW===20 && b381.inside && b381.chev==='2px' && b381.fv==='"" 2px' && !e381.length,
           `v381 ${width}px 주택 시트 「적용」 1주택 이상만(처음 · 생애최초 숨김 · 현금 시트 그대로) · 「이미지 저장」 그림 20px 버튼 안 · 꺾쇠 2px`,JSON.stringify({h0,pad,h1,h2,h3,b381,e381}));
        await c381.close();
      }
    }
    // v382 — 한도표: 320 · 390 · 1264px 가로 넘침 0 · 보이는 열 3개(한도 → 월 상환액 전환 · 키보드 화살표로도) · 390px 표 구획 높이 1,000px 미만(v381 1,997px)
    {
      const r382={};
      for(const width of [320,390,1264]){
        const c382=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c382.newPage();const e382=[];q.on('pageerror',e=>e382.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false}});
          const file=path.resolve(ROOT,'.'+u.pathname);if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/dsr-income-table.html'); await q.evaluate(()=>document.fonts.ready);
        const m=()=>q.evaluate(()=>{const sec=document.getElementById('table'),sc=sec.querySelector('.scroll');return {over:sc.scrollWidth>sc.clientWidth||document.documentElement.scrollWidth>innerWidth,cols:[...sec.querySelectorAll('thead th')].filter(t=>getComputedStyle(t).display!=='none').map(t=>t.textContent).join('|'),cells:[...sec.querySelectorAll('tbody tr:first-child > *')].filter(t=>getComputedStyle(t).display!=='none').map(t=>t.textContent).join('|'),h:Math.round(sec.getBoundingClientRect().height)};});
        const has=await q.locator('label[for="t382-pay"]').count();
        const a=await m(); if(has) await q.locator('label[for="t382-pay"]').click(); const b=await m();
        if(has){ await q.focus('#t382-pay'); await q.keyboard.press('ArrowLeft'); } const c=await m();
        r382[width]={a,b,c,e382};
        ok(!a.over && !b.over && a.cols==='연 소득|수도권 한도|지방 한도' && a.cells==='3,000만원|1억 3,100만원|1억 6,400만원' && b.cols==='연 소득|수도권 월 상환액|지방 월 상환액' && b.cells==='3,000만원|74만원|93만원' && c.cols===a.cols && (width!==390 || a.h<1000) && !e382.length,
           `v382 ${width}px 한도표 — 넘침 0 · 3열 · 한도 ↔ 월 상환액(누름 · 화살표)`,JSON.stringify(r382[width]));
        await c382.close();
      }
    }
    // v383 — 시트 6종(현금 · 소득 · 지역(서울 펼침) · 주택(1주택 이상) · 기존 대출(나눠 입력 펼침) · 부대비용)의 보이는 글자가 모두 스케일 안 · 예외는 큰 금액 칸 36px 하나(320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c383=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c383.newPage();const e383=[];q.on('pageerror',e=>e383.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        const SC=width<=400?[28,24,19,17,16,14,13,12]:[30,26,19,17,16,14,13,12];
        const scan=(lab,root)=>q.evaluate(([lab,root,SC])=>{const S=new Set(SC),out=[];const R=document.querySelector(root);if(!R)return [lab+':no-root'];
          for(const el of R.querySelectorAll('*')){if(!el.getClientRects().length)continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden'||el.closest('.sr-only'))continue;
            const ctl=/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName),own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own&&!ctl)continue;
            const fz=parseFloat(cs.fontSize);if(S.has(fz)||(el.id==='inMoneyMan'&&fz===36))continue;out.push(lab+':'+(el.id||el.tagName+'.'+String(el.className).split(' ')[0])+':'+fz);}
          return [...new Set(out)];},[lab,root,SC]);
        const bad=[];
        for(const [st,m] of [[0,'cash'],[1,'income'],[2,'region'],[0,'house'],[0,'debt']]){
          await q.evaluate(([st,m])=>{try{closeSheet('q')}catch(e){};if(m==='house')S.houseStatus='multi';openQ(st,m);},[st,m]); await q.waitForTimeout(350);
          if(m==='debt') await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');if(b&&b.getAttribute('aria-expanded')!=='true')b.click();});
          if(m==='region') await q.evaluate(()=>{const b=document.querySelector('#qSheet [data-group="seoul"]');b&&b.click();});
          await q.waitForTimeout(200); bad.push(...await scan(m,'#qSheet'));
        }
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(400);
        await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(400); bad.push(...await scan('why','#whySheet'));
        ok(!bad.length && !e383.length, `v383 ${width}px 시트 6종 글자 크기 모두 스케일 안(큰 금액 칸 36px만 예외)`, JSON.stringify({bad,e383}));
        await c383.close();
      }
    }
    // v384 — 화면의 아이콘 선 굵기: 그림 1.8px · 테두리 꺾쇠 2px 둘뿐(로고 2.4 · 그래프 · 첫 화면 그림 · 공유 카드 · 흐린 장식 그림 빼고 · 320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c384=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c384.newPage();const e384=[];q.on('pageerror',e=>e384.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const scan=lab=>q.evaluate(lab=>{const bad=[],seen={};const SKIP='#reportCard,#welcome232 .welcome232-scene,.dd-strip,.dd-group,.dd-bars,#barLabel,#homeBtn,#fundingOverview>.rhead';
          const add=(el,ps,v)=>{const k=+v.toFixed(1);seen[k]=(seen[k]||0)+1;if(!(Math.abs(v-1.8)<=0.05||v===2))bad.push(lab+':'+(el.id||el.tagName+'.'+String(el.className&&el.className.baseVal!==undefined?el.className.baseVal:el.className).split(' ')[0])+ps+':'+v.toFixed(2));};
          for(const svg of document.querySelectorAll('svg')){if(!svg.getClientRects().length||svg.closest(SKIP))continue;const r=svg.getBoundingClientRect();if(r.width<8||r.width>40)continue;const vb=svg.viewBox&&svg.viewBox.baseVal,k=vb&&vb.width?r.width/vb.width:1;
            for(const e of svg.querySelectorAll('path,circle,rect,line,polyline,polygon,ellipse')){const cs=getComputedStyle(e);if(cs.stroke==='none')continue;add(svg.parentElement,'>svg',parseFloat(cs.strokeWidth)*(cs.vectorEffect==='non-scaling-stroke'?1:k));}}
          for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length||el.closest(SKIP))continue;
            for(const ps of ['','::before','::after']){const cs=getComputedStyle(el,ps||null);if(ps&&(cs.content==='none'||cs.content==='normal'))continue;
              for(const prop of ['backgroundImage','webkitMaskImage']){const v=cs[prop];if(!v||!/svg/.test(v))continue;let d;try{d=decodeURIComponent(v)}catch(e){d=v}const m=[...d.matchAll(/stroke-width='([\d.]+)'/g)].map(x=>+x[1]);if(!m.length)continue;
                const vw=+((d.match(/viewBox='[\d.\s-]+'/)||[''])[0].replace(/[^\d.\s]/g,'').trim().split(/\s+/)[2]||24);const bs=(prop==='backgroundImage'?cs.backgroundSize:cs.webkitMaskSize)||'';const bm=bs.match(/^([\d.]+)px/);const size=bm?+bm[1]:parseFloat(cs.width);
                if(size>40)continue;for(const x of new Set(m))add(el,ps,x*size/vw);break;}
              const bw=Math.max(...['Top','Right','Bottom','Left'].map(sd=>cs['border'+sd+'Style']==='solid'?parseFloat(cs['border'+sd+'Width']):0));
              if(bw>0&&parseFloat(cs.width)<=12&&parseFloat(cs.height)<=12&&/matrix/.test(cs.transform))add(el,ps+'[border]',bw);}}
          return {bad:[...new Set(bad)],seen};},lab);
        const res={bad:[],seen:{}};const put=r=>{res.bad.push(...r.bad);for(const k in r.seen)res.seen[k]=(res.seen[k]||0)+r.seen[k];};
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); put(await scan('첫'));
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150); put(await scan('입력'));
        for(const [st,m] of [[0,'cash'],[2,'region'],[0,'house'],[0,'debt']]){await q.evaluate(([st,m])=>{try{closeSheet('q')}catch(e){};if(m==='debt')S.debtMonthly=0;openQ(st,m);},[st,m]);await q.waitForTimeout(300);
          if(m==='region'){await q.evaluate(()=>{document.querySelector('#qSheet [data-group="seoul"]').click();});await q.waitForTimeout(150);await q.evaluate(()=>{const c=document.querySelector('#regionPane .taggrid .chip');c&&c.click();});await q.waitForTimeout(150);}
          if(m==='debt'){await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();});await q.waitForTimeout(150);}
          put(await scan('시트-'+m));}
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        for(const t of ['home','map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t);await q.waitForTimeout(350);await q.evaluate(()=>document.querySelectorAll('#app details').forEach(d=>d.open=true));put(await scan(t));}
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(250); await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(400); put(await scan('부대비용'));
        ok(!res.bad.length && (res.seen['1.8']||0)>=10 && (res.seen['2']||0)>=8 && !e384.length, `v384 ${width}px 아이콘 선 굵기 — 그림 1.8px · 꺾쇠 2px뿐`, JSON.stringify({bad:[...new Set(res.bad)],seen:res.seen,e384}));
        await c384.close();
      }
    }
    // v385 — 보이는 글자 중 --t1보다 큰 것은 36px(--t0)뿐 · 큰 숫자(집값 · 금액 칸 · 월 상환액) 36 · 큰 제목은 넓은 화면 36 / 좁은 화면 --t1(320 · 390 · 1264 · 공유 이미지 카드 #reportCard는 화면에 안 보여 뺌)
    {
      for(const width of [320,390,1264]){
        const c385=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c385.newPage();const e385=[];q.on('pageerror',e=>e385.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const T1=width<=400?28:30;const big=[],at36=new Set(),titles={};
        const scan=lab=>q.evaluate(([lab,T1])=>{const out=[],seen=[],tt={};for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length||el.closest('#reportCard,.sr-only'))continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden')continue;
            const ctl=/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName),own=[...el.childNodes].some(n=>n.nodeType===3&&n.textContent.trim());if(!own&&!ctl)continue;const r=el.getBoundingClientRect();if(r.width<1||r.height<1)continue;
            const fz=parseFloat(cs.fontSize),key=el.id||String(el.className).split(' ')[0]||el.tagName;if(el.id==='welcomeTitle232'||el.classList.contains('cond-lead'))tt[lab+':'+key]=fz;
            if(fz>T1+0.01){if(Math.abs(fz-36)>0.01)out.push(lab+':'+key+':'+fz.toFixed(2));else seen.push(key);}}
          return {out,seen,tt};},[lab,T1]);
        const put=r=>{big.push(...r.out);r.seen.forEach(k=>at36.add(k));Object.assign(titles,r.tt);};
        /* v433 — 첫 화면(#welcome232)은 처음에 hidden이고 스크립트가 엶 → 열리기 전에 재면 「첫:welcomeTitle232」가 빠져 가끔 실패(운영 v431에서도 재현) → 보일 때까지 기다림 */
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.waitForSelector('#welcomeTitle232',{state:'visible',timeout:5000}).catch(()=>{}); await q.waitForTimeout(150); put(await scan('첫'));
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150); put(await scan('입력'));
        const lead1=await q.evaluate(()=>{const h=document.querySelector('#app[data-v208-tab="entry"] .funnel .cond-lead');if(!h)return 0;const r=document.createRange();r.selectNodeContents(h);return [...new Set([...r.getClientRects()].filter(x=>x.width>0).map(x=>Math.round(x.top)))].length;});
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(250);
        const nb=await q.locator('#stepNext353').boundingBox(); await q.mouse.move(nb.x+nb.width/2,nb.y+nb.height/2); await q.waitForTimeout(250);
        const hov=await q.evaluate(()=>{const b=document.getElementById('stepNext353');return b.matches(':hover')&&!b.disabled?getComputedStyle(b).backgroundColor:'not-hover';}); await q.mouse.move(1,1); await q.waitForTimeout(200);
        for(const [st,m] of [[0,'cash'],[1,'income'],[0,'debt']]){await q.evaluate(([st,m])=>{try{closeSheet('q')}catch(e){};openQ(st,m);},[st,m]);await q.waitForTimeout(300);
          if(m==='debt'){await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();});await q.waitForTimeout(150);}
          put(await scan('시트-'+m));}
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:150000,income:30000,sgg:'11680',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        const fit=await q.evaluate(()=>{const b=document.getElementById('fundingOverview').getBoundingClientRect();return [...document.querySelectorAll('#easyPrice .money-part')].every(p=>p.getBoundingClientRect().right<=b.right+0.5)&&document.documentElement.scrollWidth<=innerWidth;});
        for(const t of ['home','map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t);await q.waitForTimeout(350);await q.evaluate(()=>document.querySelectorAll('#app details').forEach(d=>d.open=true));put(await scan(t));}
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(250); await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(400); put(await scan('부대비용'));
        const T2=width<=400?24:26;const tOK=width>=960 ? titles['첫:welcomeTitle232']===36 && titles['입력:cond-lead']===36 : titles['첫:welcomeTitle232']===T1 && titles['입력:cond-lead']===T2 && lead1===1;
        ok(!big.length && ['money-part','tileMonthly','inMoneyMan'].every(k=>at36.has(k)) && tOK && fit && hov==='rgb(24, 72, 214)' && !e385.length, `v385 ${width}px 「표시」 단계 — --t1보다 큰 글자는 36px뿐 · 집값 · 금액 칸 · 월 상환액 36 · 큰 제목 ${width>=960?'36 · 36':T1+' · 입력 '+(width<=400?24:26)+' 한 줄'} · 17억대 집값 넘침 없음 · 「다음」 올림 #1848D6`, JSON.stringify({big:[...new Set(big)],at36:[...at36],titles,fit,hov,e385,lead1}));
        await c385.close();
      }
    }
    // (v387: 「기존 대출 나눠 입력 칸은 상자 그대로」 조건은 v387이 그 칸을 같은 방식으로 바꿔 v387 잠금으로 옮김)
    // v386 — 부대비용 시트: 금액이 상자 없이 글자 · 위 취득세 금액과 같은 열 · 「만원」/밑줄 아래를 눌러도 편집 · 편집 중 파랑 · 「12,345」 넘침 없음 · 바꾸면 합계 갱신 · 꺼진 항목은 안 눌림 · 기존 대출 나눠 입력 칸은 상자 그대로(320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c386=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c386.newPage();const e386=[];q.on('pageerror',e=>e386.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        await q.evaluate(()=>{openQ(0,'debt');}); await q.waitForTimeout(300); await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();}); await q.waitForTimeout(200);
        const debtBox=await q.evaluate(()=>{const a=document.querySelector('#debtParts .costrow .amt');if(!a||!a.getClientRects().length)return 'hidden';const cs=getComputedStyle(a);return cs.borderTopWidth+'|'+cs.borderRadius;});
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:150000,income:30000,sgg:'11680',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(400);
        await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(500);
        const look=await q.evaluate(()=>{const lv=document.querySelector('#costItems .line>.v').getBoundingClientRect().right;
          return [...document.querySelectorAll('#whySheet #costBox .costrow')].map(r=>{const a=r.querySelector('.amt'),i=a.querySelector('input'),u=a.querySelector('u'),cs=getComputedStyle(a);
            return {h:Math.round(r.getBoundingClientRect().height),bg:cs.backgroundColor,top:cs.borderTopWidth,bb:cs.borderBottomWidth+' '+cs.borderBottomColor,dis:i.disabled,fi:parseFloat(getComputedStyle(i).fontSize),fu:parseFloat(getComputedStyle(u).fontSize),edge:Math.abs(a.getBoundingClientRect().right-lv)<=1};});});
        const lookOK=look.length===4&&look.every(x=>x.h<=62&&x.bg==='rgba(0, 0, 0, 0)'&&x.top==='0px'&&x.fi===16&&x.fu===16&&x.edge&&(x.dis?/rgba\(0, 0, 0, 0\)$/.test(x.bb):x.bb==='1px rgb(164, 175, 195)'));
        const total0=await q.evaluate(()=>document.getElementById('costImpactTotal').textContent.trim());
        const ub=await q.locator('#inLegal + u').boundingBox(); await q.mouse.click(ub.x+ub.width/2,ub.y+ub.height/2); await q.waitForTimeout(150); const f1=await q.evaluate(()=>document.activeElement.id);
        await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(100);
        const ab=await q.locator('#inBroker').boundingBox(); await q.mouse.click(ab.x+ab.width/2,ab.y+ab.height+5); await q.waitForTimeout(150); const f2=await q.evaluate(()=>document.activeElement.id);
        const fl=await q.evaluate(()=>getComputedStyle(document.getElementById('inBroker').parentElement).borderBottomColor);
        await q.keyboard.press('Control+A'); await q.keyboard.type('12345'); const ov=await q.evaluate(()=>{const i=document.getElementById('inBroker');return i.value+'|'+(i.scrollWidth>i.clientWidth+1);});
        await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(500); const total1=await q.evaluate(()=>document.getElementById('costImpactTotal').textContent.trim());
        const mb=await q.locator('#inMove').boundingBox(); await q.mouse.click(mb.x+mb.width/2,mb.y+mb.height/2); await q.waitForTimeout(150); const f4=await q.evaluate(()=>document.activeElement.id);
        ok(lookOK && f1==='inLegal' && f2==='inBroker' && fl==='rgb(36, 88, 255)' && ov==='12,345|false' && total1!==total0 && f4!=='inMove' && !e386.length,
           `v386 ${width}px 부대비용 금액 — 상자 없이 글자 · 취득세와 같은 열 · 「만원」/밑줄 아래 눌러도 편집 · 「12,345」 넘침 없음 · 합계 갱신 · 꺼진 항목 안 눌림`, JSON.stringify({look,f1,f2,fl,ov,total0,total1,f4,debtBox,e386}));
        await c386.close();
      }
    }
    // v387 — 기존 대출 「대출별로 나눠 입력」: 4칸 상자 없이 글자 · 16px · 밑줄 #A4AFC3 · 빈칸 「만원」 회색 · 「만원」/밑줄 아래 눌러도 편집 · 편집 중 파랑 · 입력하면 위 합계에 더해짐(320 · 390 · 1264)
    {
      for(const width of [320,390,1264]){
        const c387=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c387.newPage();const e387=[];q.on('pageerror',e=>e387.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.mouse.move(1,1); await q.waitForTimeout(150);
        await q.evaluate(()=>openQ(0,'debt')); await q.waitForTimeout(350); await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();}); await q.waitForTimeout(300);
        await q.evaluate(()=>document.getElementById('debtParts').scrollIntoView({block:'center'})); await q.waitForTimeout(150);
        const look=await q.evaluate(()=>[...document.querySelectorAll('#debtParts .costrow')].filter(r=>r.getClientRects().length).map(r=>{const a=r.querySelector('.amt'),i=a.querySelector('input'),u=a.querySelector('u'),cs=getComputedStyle(a);
          return {h:Math.round(r.getBoundingClientRect().height),bg:cs.backgroundColor,top:cs.borderTopWidth,bb:cs.borderBottomWidth+' '+cs.borderBottomColor,fi:parseFloat(getComputedStyle(i).fontSize),fu:parseFloat(getComputedStyle(u).fontSize),uc:getComputedStyle(u).color};}));
        const lookOK=look.length===4&&look.every(x=>x.h<=60&&x.bg==='rgba(0, 0, 0, 0)'&&x.top==='0px'&&x.bb==='1px rgb(164, 175, 195)'&&x.fi===16&&x.fu===16&&x.uc==='rgb(132, 144, 161)');
        const ub=await q.locator('#inDebtEtc + u').boundingBox(); await q.mouse.click(ub.x+ub.width/2,ub.y+ub.height/2); await q.waitForTimeout(150); const f1=await q.evaluate(()=>document.activeElement.id);
        await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(100);
        const cb=await q.locator('#inDebtCredit').boundingBox(); await q.mouse.click(cb.x+cb.width/2,cb.y+cb.height+5); await q.waitForTimeout(150); const f2=await q.evaluate(()=>document.activeElement.id);
        await q.keyboard.type('35'); await q.waitForTimeout(300);
        const st=await q.evaluate(()=>({ring:getComputedStyle(document.getElementById('inDebtCredit')).outlineStyle+'|'+getComputedStyle(document.getElementById('inDebtCredit').parentElement).outlineStyle,sum:document.getElementById('inDebt').value,uc:getComputedStyle(document.querySelector('#inDebtCredit + u')).color,line:getComputedStyle(document.getElementById('inDebtCredit').parentElement).borderBottomColor,mainBox:(()=>{const m=document.getElementById('inDebt').closest('.moneycard');return m?getComputedStyle(m).borderTopWidth:'none';})()}));
        ok(lookOK && f1==='inDebtEtc' && f2==='inDebtCredit' && st.sum==='35' && st.uc==='rgb(25, 35, 50)' && st.line==='rgb(36, 88, 255)' && st.mainBox==='1px' && st.ring==='none|none' && !e387.length,
           `v387 ${width}px 나눠 입력 — 4칸 상자 없이 글자 · 밑줄 · 빈칸 「만원」 회색 · 「만원」/밑줄 아래 눌러도 편집 · 편집 중 테두리 없이 밑줄만 · 입력하면 합계 35 · 위 합계 칸은 상자 그대로`, JSON.stringify({look,f1,f2,st,e387}));
        await c387.close();
      }
    }
    // v388 — 화면에 보이는 글자는 모두 스케일 안(--t0 36 · --t1~--t8 · ≤400 값) · 첫 화면 · 입력 · 시트 5개 · 결과 4탭(펼침 모두) · 부대비용 · 320/390/768/1264(공유 이미지 카드 #reportCard · 글자 크기 0인 아이콘 자리 글자는 뺌)
    {
      for(const width of [320,390,768,1264]){
        const c388=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c388.newPage();const e388=[];q.on('pageerror',e=>e388.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const SC=width<=400?[36,28,24,19,17,16,14,13,12]:[36,30,26,19,17,16,14,13,12];const bad=[];let n=0;
        const scan=lab=>q.evaluate(([lab,SC])=>{const S=new Set(SC),out=[];let n=0;for(const el of document.querySelectorAll('body *')){if(!el.getClientRects().length||el.closest('#reportCard,.sr-only'))continue;const cs=getComputedStyle(el);if(cs.visibility==='hidden')continue;
            const ctl=/^(INPUT|SELECT|TEXTAREA)$/.test(el.tagName),own=[...el.childNodes].some(x=>x.nodeType===3&&x.textContent.trim());if(!own&&!ctl)continue;const r=el.getBoundingClientRect();if(r.width<1||r.height<1)continue;
            const fz=Math.round(parseFloat(cs.fontSize)*100)/100;if(fz===0)continue;n++;if(!S.has(fz))out.push(lab+':'+(el.id||String(el.className).split(' ')[0]||el.tagName)+':'+fz+':'+(el.value||el.textContent.trim()).slice(0,10));}
          return {out,n};},[lab,SC]);
        const put=r=>{bad.push(...r.out);n+=r.n;};
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); put(await scan('첫'));
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150); put(await scan('입력'));
        for(const [st,m] of [[0,'cash'],[1,'income'],[2,'region'],[0,'house'],[0,'debt']]){await q.evaluate(([st,m])=>{try{closeSheet('q')}catch(e){};if(m==='house')S.houseStatus='multi';openQ(st,m);},[st,m]);await q.waitForTimeout(300);
          if(m==='debt'){await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();});await q.waitForTimeout(150);}
          put(await scan('시트-'+m));}
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        for(const t of ['home','map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t);await q.waitForTimeout(350);await q.evaluate(()=>document.querySelectorAll('#app details').forEach(d=>d.open=true));put(await scan(t));}
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(250); await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(400); put(await scan('부대비용'));
        const head=await q.evaluate(()=>{const b=document.getElementById('barLabel')||document.getElementById('homeBtn');const r=b.getBoundingClientRect();return Math.round(r.height)<=Math.ceil(parseFloat(getComputedStyle(b).lineHeight)||40)+2&&document.documentElement.scrollWidth<=innerWidth;});
        ok(!bad.length && n>200 && head && !e388.length, `v388 ${width}px 스케일 — 보이는 글자 ${n}개 모두 스케일 안(36 · ${SC.slice(1).join(' · ')}) · 머리줄 한 줄 · 가로 넘침 없음`, JSON.stringify({bad:[...new Set(bad)].slice(0,20),n,head,e388}));
        await c388.close();
      }
    }
    // v389 — 화면에 보이는 글자 · aria-label · placeholder · title에 「~세요 · ~십시오」 없음(첫 화면 · 입력 · 시트 5개 · 결과 4탭 · 부대비용 · 실거래 0건) · 「실거래 보기」 flex 간격 4px · 글자와 돌린 꺾쇠 상자 사이 2px 이상(390 · 1264)
    {
      for(const width of [390,1264]){
        const c389=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c389.newPage();const e389=[];q.on('pageerror',e=>e389.push(e.message));let mode='ok';
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return mode==='ok'?route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}}):route.fulfill({json:{ok:true,items:[],total:0}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const hits=new Set();
        const grab=lab=>q.evaluate(lab=>{const o=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){const t=n.nodeValue.trim();if(!/(세요|십시오)/.test(t))continue;const e=n.parentElement;if(!e||!e.getClientRects().length||getComputedStyle(e).visibility==='hidden'||e.closest('script,style'))continue;o.push(lab+':'+t.slice(0,40));}
          document.querySelectorAll('[aria-label],[placeholder],[title]').forEach(e=>{for(const a of ['aria-label','placeholder','title']){const v=e.getAttribute(a);if(v&&/(세요|십시오)/.test(v))o.push(lab+'@'+a+':'+v.slice(0,40));}});return o;},lab);
        const add=async lab=>(await grab(lab)).forEach(x=>hits.add(x));
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await add('첫');
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150); await add('입력');
        for(const [st,m] of [[0,'cash'],[1,'income'],[2,'region'],[0,'house'],[0,'debt']]){await q.evaluate(([st,m])=>{try{closeSheet('q')}catch(e){};openQ(st,m);},[st,m]);await q.waitForTimeout(300);
          if(m==='debt'){await q.evaluate(()=>{const b=document.getElementById('debtPartsToggle');b&&b.getAttribute('aria-expanded')!=='true'&&b.click();});await q.waitForTimeout(150);}
          await add('시트-'+m);}
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        const chev=await q.evaluate(()=>{const m=document.getElementById('marketOpen');if(!m||!m.getClientRects().length)return -1;const t=[...m.childNodes].find(n=>n.nodeType===3&&n.nodeValue.trim());const c=m.querySelector('.chev-r');if(!t||!c)return -2;const r=document.createRange();r.selectNodeContents(t);const rs=[...r.getClientRects()].filter(x=>x.width>0);return getComputedStyle(m).columnGap==='4px' ? Math.round((c.getBoundingClientRect().left-rs[rs.length-1].right)*10)/10 : -9;});
        for(const t of ['home','map','compare','conditions']){await q.evaluate(t=>window.yk208Navigate(t),t);await q.waitForTimeout(350);await q.evaluate(()=>document.querySelectorAll('#app details').forEach(d=>d.open=true));await add(t);}
        await q.evaluate(()=>window.yk208Navigate('home')); await q.evaluate(()=>{const b=document.querySelector('.flow358 button.f-cost');b&&b.click();}); await q.waitForTimeout(400); await add('부대비용');
        mode='empty'; await q.evaluate(()=>{try{closeSheet('why')}catch(e){};S.sgg='11110';showResult(false);}); await q.waitForTimeout(800); await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400); await add('실거래0건');
        ok(!hits.size && chev>=2 && !e389.length, `v389 ${width}px 말투 — 보이는 글자 · 라벨에 「~세요」 없음 · 「실거래 보기」 꺾쇠 앞 간격 4px(돌린 꺾쇠 상자까지 ${chev}px · v388 -1.4px로 겹침)`, JSON.stringify({hits:[...hits].slice(0,10),chev,e389}));
        await c389.close();
      }
    }
    // v390 — 「선 대신 면」 실측(320 · 390 · 1264): 배경 · 카드/시트/하단 탭 테두리 없음 · 입력칸 면 #F1F4F8 · 포커스 파랑 2px 한 겹(안쪽 입력칸 테두리 없음) · 지역 칩 면/고른 칩 #EDF2FF · 첫 화면 제목 자간 -.03em
    {
      for(const width of [320,390,1264]){
        const c390=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c390.newPage();const e390=[];q.on('pageerror',e=>e390.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const noLine=sel=>q.evaluate(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(e=>{const cs=getComputedStyle(e);return ['Top','Right','Bottom','Left'].some(sd=>parseFloat(cs['border'+sd+'Width'])>0&&cs['border'+sd+'Style']!=='none'&&!/rgba\(\d+, \d+, \d+, 0\)/.test(cs['border'+sd+'Color']))?(e.id||e.className):'';}).filter(Boolean),sel);
        const bad=[];
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const bg=await q.evaluate(()=>[document.documentElement,document.body,document.getElementById('app')].map(e=>getComputedStyle(e).backgroundColor));
        const ls=await q.evaluate(()=>{const t=document.getElementById('welcomeTitle232'),cs=getComputedStyle(t);return Math.round(parseFloat(cs.letterSpacing)/parseFloat(cs.fontSize)*1000)/1000;});
        bad.push(...await noLine('#welcome232 .welcome232-start, #welcome232 .v305-reads>a, #app .appbar'));
        await q.locator('#welcomeStart232').click(); await q.mouse.move(1,1); await q.waitForTimeout(150);
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(200);
        await q.locator('#stepNext353').click(); await q.mouse.move(1,1); await q.waitForTimeout(400);
        bad.push(...await noLine('#crows>.crow, #crows>.inline-money, #crows>.main-no-loan, #crows .inline-money-field, #entryCount233'));
        const fld=await q.evaluate(()=>{const f=document.querySelector('#crows .inline-money-field:not(:focus-within)');return f?getComputedStyle(f).backgroundColor:'none';});   /* 첫 칸은 자동 포커스(흰 면)라 포커스 없는 칸을 잼 */
        await q.locator('#crows .inline-money-field input').first().click(); await q.waitForTimeout(150);
        const foc=await q.evaluate(()=>{const f=document.querySelector('#crows .inline-money-field:focus-within');if(!f)return 'none';const i=f.querySelector('input');return getComputedStyle(f).boxShadow+'|'+getComputedStyle(i).outlineStyle+'|'+getComputedStyle(i).borderTopColor;});
        await q.evaluate(()=>document.activeElement&&document.activeElement.blur());
        await q.evaluate(()=>openQ(2,'region')); await q.waitForTimeout(350);
        bad.push(...await noLine('#qSheet, #qSheet .chip, #qSheet .zonecard, #qSheet .region-search-field, #qSheet .q-sheet-header, #qSheet .sheet-actions'));
        const chip=await q.evaluate(()=>{const c=[...document.querySelectorAll('#qSheet .chip')].filter(x=>x.getClientRects().length);const off=c.find(x=>!x.classList.contains('is-on')&&!x.classList.contains('is-base330'));const on=c.find(x=>x.classList.contains('is-on')&&!x.classList.contains('is-base330'));return [off&&getComputedStyle(off).backgroundColor,on?getComputedStyle(on).backgroundColor:'rgb(237, 242, 255)'];});
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        bad.push(...await noLine('#fundingOverview, #payTile, #easyMarket, #more341, #outSave, #outCopy, #v208Nav'));
        const nav=await q.evaluate(()=>getComputedStyle(document.getElementById('v208Nav')).boxShadow);
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400); bad.push(...await noLine('#viewDeals .deal-budget, #dealList, #dealFilterBtn, #dealMore'));   /* v450 — 지역 변경(.dd-region)은 오너 시안 선택 「지역 변경 단추도 같은 규칙」으로 흰 바탕 + 1px #D6DFEC 선 → 이 목록에서 뺌(잠금 136 · v450 실측이 선 1px을 잠금) */
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(350); bad.push(...await noLine('#app .v208-empty'));
        const W='rgb(241, 244, 248)';
        ok(bg.every(c=>c===W) && ls===-0.03 && !bad.length && fld===W && /rgb\(36, 88, 255\) 0px 0px 0px 2px inset/.test(foc) && /\|none\|rgba\(0, 0, 0, 0\)$/.test(foc) && chip[0]==='rgb(230, 235, 243)' /* v414 — 카드 · 시트 안 칩 면 #F1F4F8 → #E6EBF3(흰 바탕과 대비 1.10 → 1.20 · 선 없이 면은 그대로) */ && chip[1]==='rgb(237, 242, 255)' && (width>=960 || /rgba\(16, 24, 40, 0\.1\) 0px 8px 24px/.test(nav)) && !e390.length,
           `v390 ${width}px 선 대신 면 — 배경 #F1F4F8 · 카드/시트/칩/입력/하단 탭 테두리 없음 · 입력 면 · 포커스 파랑 한 겹 · 지역 칩 면 · 제목 자간 -.03em`, JSON.stringify({bg,ls,bad:[...new Set(bad)].slice(0,10),fld,foc,chip,nav:nav.slice(0,90),e390}));
        await c390.close();
      }
    }
    // v391 — 안내 페이지 15개 실측(390 · 1264): 흰 바탕 · 소제목(section) 테두리/면 없음 · 본문 16px · h1 28/30/36 · h2 스케일 · 낱말 줄바꿈 · 가로 넘침 없음
    {
      const PG=['about','articles','budget-examples','buying-costs','couple-income','dsr-income-table','existing-debt','guide','loan-limit','price-band-cap','privacy','rate-type','regulated-area','room-deduction','newlywed-first-home','first-job-budget','cash-rich-low-income','rate-change-budget','switch-home-timing','couple-credit-case','seoul-apt-deals-202610','switch-home'];
      for(const width of [390,1264]){
        const c391=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c391.newPage();const e391=[];q.on('pageerror',e=>e391.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          let pth=u.pathname==='/'?'/index.html':u.pathname;if(!path.extname(pth))pth+='.html';const file=path.resolve(ROOT,'.'+pth);if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const bad=[];
        for(const pg of PG){
          await q.goto('http://yeongkkeul.test/'+pg); await q.evaluate(()=>document.fonts.ready);
          const r=await q.evaluate(()=>{const W='rgb(255, 255, 255)';const b=getComputedStyle(document.body).backgroundColor;
            const secs=[...document.querySelectorAll('main section, .app section')].filter(e=>e.getClientRects().length);
            const secBad=secs.filter(e=>{const cs=getComputedStyle(e);return parseFloat(cs.borderTopWidth)>0&&!/rgba\(\d+, \d+, \d+, 0\)/.test(cs.borderTopColor)||!/rgba\(0, 0, 0, 0\)/.test(cs.backgroundColor);}).length;
            const ps=[...document.querySelectorAll('main p:not(.src):not(.caption):not(.note):not(.meta):not(.eyebrow):not(.lead):not(.fl):not(.ax):not(.asof):not(.lede):not(.yt):not(.lg2), .app section p:not(.note)')].filter(e=>e.getClientRects().length&&!e.closest('figure,aside,.list,.start'));
            const pBad=ps.filter(e=>parseFloat(getComputedStyle(e).fontSize)!==16).map(e=>e.className+':'+getComputedStyle(e).fontSize).slice(0,3);
            const h1=document.querySelector('main h1, .app h1');const h2=document.querySelector('main h2, .app h2');
            return {b,secs:secs.length,secBad,pN:ps.length,pBad,h1:h1?parseFloat(getComputedStyle(h1).fontSize):0,h2:h2?parseFloat(getComputedStyle(h2).fontSize):0,wb:getComputedStyle(document.body).wordBreak,over:document.documentElement.scrollWidth>innerWidth};});
          const H1=width>=960?36:28, H2=width<=400?24:26;
          if(!(r.b==='rgb(255, 255, 255)'&&r.secBad===0&&r.pN>0&&!r.pBad.length&&r.h1===H1&&(r.h2===0||r.h2===H2)&&r.wb==='keep-all'&&!r.over)) bad.push(pg+':'+JSON.stringify(r));
        }
        ok(!bad.length && !e391.length, `v391 ${width}px 안내 페이지 15개 — 흰 바탕 · 소제목 카드 없음 · 본문 16px · 제목 ${width>=960?36:28}/${width<=400?24:26} · 낱말 줄바꿈 · 넘침 없음`, JSON.stringify({bad:bad.slice(0,4),e391}));
        await c391.close();
      }
    }
    // v392 — 결과 홈 ① 합계 한 행 실측(320 · 390 · 1264): 양옆 선 없음 · 「합계」 왼쪽 끝 = 범례 왼쪽 끝 · 금액 오른쪽 끝 = 위 금액 오른쪽 끝 · 금액 16px · 위 나눔선 · ② 머리까지 28 이상
    {
      for(const width of [320,390,1264]){
        const c392=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c392.newPage();const e392=[];q.on('pageerror',e=>e392.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
        const r=await q.evaluate(()=>{const f=document.getElementById('flow358'),j=f.querySelector('.f-join'),sp=j.querySelector('span'),t=j.querySelector('.f-total');
          const rng=document.createRange();rng.selectNodeContents(sp.firstChild);const lab=rng.getBoundingClientRect();
          const leg=f.querySelector('.f-leg'),loan=f.querySelector('.f-loan .f-v')||f.querySelectorAll('.f-leg .f-v')[1];const lr=leg.getBoundingClientRect();const steps=f.querySelectorAll('.f-step');
          const b=getComputedStyle(j,'::before').content,a=getComputedStyle(j,'::after').content;
          /* v415 — 합계가 두 제목 바로 밑으로(오너 「수입, 지출 밑에」) → 나눔선은 「지출」 제목 위 · 금액 오른쪽 끝은 「현금」 금액(꺾쇠 없는 줄)과 맞춤 */
          const cashV=f.querySelector('.f-cash .f-v'),j2=f.querySelector('.f-join2'),t2=j2&&j2.querySelector('.f-total');
          return {lines:b+'|'+a,labL:Math.round(lab.left-lr.left),valR:Math.round(t.getBoundingClientRect().right-cashV.getBoundingClientRect().right),fz:parseFloat(getComputedStyle(t).fontSize),sh:getComputedStyle(steps[1]).boxShadow,joinSh:getComputedStyle(j).boxShadow,
            under:j.previousElementSibling===steps[0] && !!j2 && j2.previousElementSibling===steps[1],same:!!t2 && t2.textContent===t.textContent,valR2:t2?Math.round(t2.getBoundingClientRect().right-cashV.getBoundingClientRect().right):99,total:t.textContent.trim()};});
        ok(/^(none|normal)\|(none|normal)$/.test(r.lines) && Math.abs(r.labL)<=1 && Math.abs(r.valR)<=1 && Math.abs(r.valR2)<=1 && r.fz===16 && /rgb\(238, 241, 245\) 0px 1px 0px 0px inset/.test(r.sh) && r.joinSh==='none' && r.under && r.same && /억|만원/.test(r.total) && !e392.length,
           `v392·v415 ${width}px 합계 한 행 — 양옆 선 없음 · 「합계」 왼쪽 · 금액 오른쪽 끝 맞춤 · 16px · (v415) 두 제목 바로 밑 · 같은 금액 · 나눔선은 「지출」 위`, JSON.stringify({...r,e392}));
        await c392.close();
      }
    }
    // v393 — 꾸밈 덜기 실측(320 · 390 · 1264): 입력 행 아이콘 6곳 바탕 투명 · 18×18 · 그림 있음 / 결과 카드 번호 4곳 바탕 투명 · 16px · #2458FF · 숫자 왼쪽 끝 = 막대(①②) · 금액(③) 왼쪽 끝
    {
      for(const width of [320,390,1264]){
        const c393=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c393.newPage();const e393=[];q.on('pageerror',e=>e393.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(200); await q.locator('#stepNext353').click(); await q.waitForTimeout(350);
        const ic=await q.evaluate(()=>[...document.querySelectorAll('#crows span.k, #crows label, #noLoanT.nl-t')].filter(e=>e.getClientRects().length).map(e=>getComputedStyle(e,'::before')).filter(b=>b.content!=='none'&&b.backgroundImage!=='none').map(b=>b.backgroundColor+'|'+b.width+'x'+b.height));
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
        const bd=await q.evaluate(()=>{const f=document.getElementById('flow358');const bar=f.querySelector('.f-bar').getBoundingClientRect().left;const L=b=>{const r=document.createRange();r.selectNodeContents(b);return r.getBoundingClientRect().left;};
          const all=[...document.querySelectorAll('#flow358 .f-step b,#viewAnswer .n358')].filter(e=>e.getClientRects().length);
          const pay=document.querySelector('#payTile .n358'),tm=document.getElementById('tileMonthly');
          return {n:all.length,look:[...new Set(all.map(b=>{const c=getComputedStyle(b);return c.backgroundColor+'|'+c.fontSize+'|'+c.color;}))],flowL:[...f.querySelectorAll('.f-step b')].map(b=>Math.round(L(b)-bar)),payL:Math.round(L(pay)-tm.getBoundingClientRect().left)};});
        /* v395 — 입력 행 아이콘은 없앰(결과 카드 머리처럼 · 오너 시안 승인 2026-11-27) → 6곳 18px 잠금을 「0곳」으로 옮김. */
        /* v404 — 결과 구획 번호를 아이콘으로 바꿔(D2) 번호 모양·번호 기준 왼쪽 맞춤 조건을 뺐다. 번호가 다시 보이면 실패. */
        ok(ic.length===0 && bd.n===0 && !e393.length,
           `v393·v395·v404 ${width}px 꾸밈 덜기 — 입력 행 아이콘 없음(v395) · 결과 구획 번호 숨김(v404 아이콘으로 대체)`, JSON.stringify({ic,bd,e393}));
        await c393.close();
      }
    }
    // v394 — 오너 지적 실측(390 · 1264): 「기준 · 비교」 꼬리표 모두 안쪽 1px 테두리 · 금액 칸 숫자 줄 중심 = 칸 중심(±1) · 「15억원」 왼쪽 = 이름 글자 왼쪽(±1) · 머리 아래 그림 선 없음(넓은 화면) · 지도 카드 안 테두리 없음 · ±칩 면/고른 칩 #EDF2FF
    {
      for(const width of [390,1264]){
        const c394=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c394.newPage();const e394=[];q.on('pageerror',e=>e394.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:3}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const head=await q.evaluate(()=>getComputedStyle(document.querySelector('.appbar')).borderImageSource);
        await q.locator('#welcomeStart232').click(); await q.mouse.move(1,1); await q.waitForTimeout(150);
        await q.evaluate(()=>{S.sgg='11200';S.sido='서울특별시';S.group='seoul';S.houseStatus='first';renderAnswered();syncCta();}); await q.waitForTimeout(200); await q.locator('#stepNext353').click(); await q.mouse.move(1,1); await q.waitForTimeout(350);
        const ins=q.locator('#crows .inline-money-field input'); await ins.nth(0).fill('150000'); await ins.nth(1).fill('30000'); await q.evaluate(()=>document.activeElement.blur()); await q.waitForTimeout(300);
        const fl=await q.evaluate(()=>[...document.querySelectorAll('#crows .inline-money')].filter(r=>r.getClientRects().length).map(row=>{const f=row.querySelector('.inline-money-field'),i=f.querySelector('input'),fr=f.getBoundingClientRect(),ir=i.getBoundingClientRect();
          const lab=row.querySelector('label');const t=[...lab.childNodes].find(n=>n.nodeType===3&&n.textContent.trim());const rg=document.createRange();rg.selectNodeContents(t);const ec=row.querySelector('.inline-echo');
          return {mid:Math.round((ir.top+ir.bottom)/2-(fr.top+fr.bottom)/2),echo:ec&&ec.getClientRects().length?Math.round(ec.getBoundingClientRect().left-rg.getBoundingClientRect().left):'none'};}));
        await q.evaluate(()=>openQ(2,'region')); await q.waitForTimeout(350);
        const z=q.locator('#qSheet button',{hasText:/^서울$/}).first(); if(await z.count()){await z.click();await q.waitForTimeout(250);}
        for(const nm of ['성동구','광진구']){await q.locator('#qSheet .chip',{hasText:nm}).first().click();await q.waitForTimeout(150);}
        const tags=await q.evaluate(()=>[...document.querySelectorAll('#qSheet .chip .tag330')].map(t=>t.textContent+'|'+(/inset/.test(getComputedStyle(t).boxShadow)?'line':'none')));
        await q.evaluate(()=>{closeSheet('q');Object.assign(S,{cash:150000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'first',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400); await q.evaluate(()=>{const p=document.getElementById('dealMapPanel');p.hidden=false;}); await q.waitForTimeout(150);
        const mp=await q.evaluate(()=>{const root=document.getElementById('dealMapPanel');const L=[root,...root.querySelectorAll('*')].filter(e=>e.getClientRects().length&&e.id!=='v208Status').filter(e=>{const cs=getComputedStyle(e);return ['Top','Right','Bottom','Left'].some(sd=>parseFloat(cs['border'+sd+'Width'])>0&&cs['border'+sd+'Style']!=='none'&&!/rgba\(\d+, \d+, \d+, 0\)/.test(cs['border'+sd+'Color']))&&!e.matches('i,span.caret,.chev,.chev-r');}).map(e=>e.id||e.className||e.tagName);
          const rb=[...document.querySelectorAll('#dealMapRange button')].map(b=>(b.getAttribute('aria-pressed')==='true'?'on:':'')+getComputedStyle(b).backgroundColor);return {L,rb};});
        ok((width<1025||head==='none') && fl.length===2 && fl.every(x=>Math.abs(x.mid)<=1&&(x.echo==='none'||Math.abs(x.echo)<=1)) && tags.length>=2 && tags.every(t=>/\|line$/.test(t)) && !mp.L.length && mp.rb.every(c=>/^on:rgb\(229, 237, 255\)$|^rgb\(230, 235, 243\)$/.test(c)) /* v414 — ±칩 면 #E6EBF3 · 고름 #E3EBFF + 파란 테 */ && !e394.length,
           `v394 ${width}px 오너 지적 — 기준/비교 꼬리표 테두리 · 금액 숫자 세로 가운데 · 「15억원」 줄 맞춤 · 머리 그림 선 없음 · 지도 카드 선 없음 · ±칩 면`, JSON.stringify({head,fl,tags,mp,e394}));
        await c394.close();
      }
    }
    // v395 — 첫 화면 · 입력 화면 통일 실측(320 · 390 · 1264): 그림 안 글자 13px 이상 · 시작 버튼 = 버튼 줄 전체 폭 /
    //   입력: 부제 · 진행 글줄 화면에서 감춤(글줄은 남음) · 고르는 줄 이름(16) 위 값(19) 아래 · 아이콘 없음 · 꺾쇠 줄 오른쪽 20 · 칸 안쪽 20 /
    //   칸 머리 이름 왼쪽 = 결과 카드 머리 이름 왼쪽(같은 32) · 금액 칸 면 #F1F4F8 · 숫자 왼쪽 맞춤 · 「내 조건」 탭도 같은 모양
    {
      for(const width of [320,390,1264]){
        const c395=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c395.newPage();const e395=[];q.on('pageerror',e=>e395.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const wel=await q.evaluate(()=>{const sv=document.querySelector('#welcome232 .welcome232-scene svg'),t=sv&&sv.querySelector('text');const k=sv?sv.getBoundingClientRect().width/sv.viewBox.baseVal.width:0;
          const b=document.getElementById('welcomeStart232').getBoundingClientRect(),body=document.querySelector('#welcome232 .welcome232-startbody').getBoundingClientRect();
          return {txt:t?Math.round(parseFloat(t.getAttribute('font-size'))*k*10)/10:0,full:Math.abs(b.width-body.width)<=1,arrow:!!document.querySelector('#welcomeStart232 span')};});
        await q.locator('#welcomeStart232').click(); await q.mouse.move(1,1); await q.waitForTimeout(150);
        const row=sel=>q.evaluate(sel=>[...document.querySelectorAll(sel)].filter(e=>e.getClientRects().length).map(r=>{const R=e=>e.getBoundingClientRect(),k=r.querySelector('.k'),v=r.querySelector('.v'),c=r.querySelector('.chev');const rg=document.createRange();rg.selectNodeContents(v.firstChild||v);
          const ic=getComputedStyle(k,'::before');return {stack:R(k).bottom<=rg.getBoundingClientRect().top+1,kf:parseFloat(getComputedStyle(k).fontSize),vf:parseFloat(getComputedStyle(v).fontSize),icon:ic.content!=='none'&&ic.display!=='none',
            chev:c?Math.round(R(r).right-R(c).right):-1,padL:Math.round(R(k).left-R(r).left)};}),sel);
        const head1=await q.evaluate(()=>({sub:!!document.querySelector('#app[data-v208-tab="entry"] .entry-sub')?.getClientRects().length,count:(()=>{const e=document.getElementById('entryCount233'),h=e&&e.closest('.ep233-heading');return e?Math.round(h.getBoundingClientRect().width)+'|'+e.textContent.trim():'none';})(),
          step:[...document.querySelectorAll('#crows>h2.v232-step')].filter(h=>h.getClientRects().length).map(h=>{const r=document.createRange();r.selectNodeContents(h.lastChild);return Math.round(r.getBoundingClientRect().left-h.getBoundingClientRect().left);})}));
        const rows1=await row('#crows>.crow');
        await q.evaluate(()=>{S.sgg='11440';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.waitForTimeout(200); await q.locator('#stepNext353').click(); await q.mouse.move(1,1); await q.waitForTimeout(350);
        await q.evaluate(()=>document.activeElement&&document.activeElement.blur()); await q.waitForTimeout(120);
        const money=await q.evaluate(()=>[...document.querySelectorAll('#crows .inline-money')].filter(r=>r.getClientRects().length).map(r=>{const f=r.querySelector('.inline-money-field'),i=f.querySelector('input'),l=r.querySelector('label');
          return {bg:getComputedStyle(f).backgroundColor,al:getComputedStyle(i).textAlign,lf:parseFloat(getComputedStyle(l).fontSize),padL:Math.round(l.getBoundingClientRect().left-r.getBoundingClientRect().left),icon:getComputedStyle(l,'::before').content!=='none'&&getComputedStyle(l,'::before').display!=='none'};}));
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11440',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
        const res=await q.evaluate(()=>[...document.querySelectorAll('#flow358 .f-step,#payTile .ans-k')].filter(h=>h.getClientRects().length).map(h=>{const r=document.createRange();r.selectNodeContents(h.lastChild);return Math.round(r.getBoundingClientRect().left-h.getBoundingClientRect().left);}));
        await q.evaluate(()=>window.yk208Navigate('conditions')); await q.waitForTimeout(400);
        const rowsC=await row('#crows>.crow:not(#stepSum353)');
        const rowOK=r=>r.stack&&r.kf===16&&r.vf===19&&!r.icon&&Math.abs(r.chev-20)<=2&&Math.abs(r.padL-20)<=1;   /* 칸 테 1px(투명 · v390) 포함 ±1 */
        ok(wel.txt>=13 && wel.full && !wel.arrow && !head1.sub && /^1\|/.test(head1.count) && head1.step.length===1 && rows1.length===2 && rows1.every(rowOK) && rowsC.length>=3 && rowsC.every(rowOK)
           && money.length===2 && money.every(m=>m.bg==='rgb(241, 244, 248)'&&m.al==='left'&&m.lf===16&&Math.abs(m.padL-20)<=1&&!m.icon) && res.length>=3 && head1.step.every(x=>res.every(y=>Math.abs(x-y)<=1)) && !e395.length,
           `v395 ${width}px 첫 화면 · 입력 통일 — 그림 글자 13 이상 · 시작 버튼 전체 폭 · 부제 · 진행 글줄 감춤 · 이름 16 위 값 19 아래 · 아이콘 없음 · 꺾쇠 오른쪽 20 · 안쪽 20 · 칸 머리 이름 = 결과 머리 이름 자리 · 금액 칸 면 · 내 조건 같은 모양`,
           JSON.stringify({wel,head1,rows1,rowsC,money,res,e395}));
        await c395.close();
      }
    }
    // v426 — 실거래 지도 「도돌이표」(오너 아이폰 2026-12-01): ① 목록이 바뀌어 지도를 다시 그려도 사용자가 옮긴 화면 그대로(전에는 fitBounds로 처음 범위)
    //   ② 지도 칸 크기가 바뀌면 지도도 크기를 다시 잼(가짜 지도에 「크기를 모르는」 상태를 만들어 autoResize가 불리는지 봄)
    {
      const c426=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c426.newPage();const e426=[];q.on('pageerror',e=>e426.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i+1),areaM2:84,amountMan:[21000,22000,23000,24000,25000,26000][i],buildYear:[2024,2023,2010,2009,2008,2007][i],floor:5,y:2026,m:11,d:1+i})),total:6}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
      await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400);
      if(await q.locator('#dealMapTab').isVisible().catch(()=>false)) await q.locator('#dealMapTab').click();
      await q.waitForFunction(()=>window.__fakeMap&&document.querySelectorAll('#dealMap .yk-map-label').length>=4,null,{timeout:8000}).catch(()=>{}); await q.waitForTimeout(400);
      const r426=await q.evaluate(async()=>{
        const wait=ms=>new Promise(r=>setTimeout(r,ms)); const m=window.__fakeMap; if(!m) return {err:'no map'};
        const n0=document.querySelectorAll('#dealMap .yk-map-label').length;
        m.center=new naver.maps.LatLng(37.70,127.20); m._idle(); await wait(200);            /* 사용자가 지도를 옮김 */
        DEAL.onlyNew=true; DEAL.newYears=5; paintDeals(DEAL.lastPrice); await wait(900);      /* 목록 필터가 바뀜 → 지도 묶음이 바뀜 → 다시 그림 */
        const n1=document.querySelectorAll('#dealMap .yk-map-label').length, c1=[m.center.lat(),m.center.lng()];
        DEAL.onlyNew=false; paintDeals(DEAL.lastPrice); await wait(600);
        /* ② 크기 — 지도가 옛 크기를 들고 있는 상태를 만든 뒤 칸 높이를 바꿈 */
        const real=m.getSize.bind(m); let frozen=real(), calls=0; m.getSize=()=>frozen; m.autoResize=()=>{calls++;frozen=real();};
        const stage=document.querySelector('#viewDeals .yk-map-stage'); const h0=Math.round(document.getElementById('dealMap').getBoundingClientRect().height);
        stage.style.setProperty('height','300px','important'); stage.style.setProperty('flex','0 0 auto','important'); await wait(400);   /* v443 — 지도 칸이 세로 flex(남은 높이를 채움)라 높이만 주면 그대로 → flex도 풂 */
        const h1=Math.round(document.getElementById('dealMap').getBoundingClientRect().height), after=frozen;
        stage.style.removeProperty('height'); stage.style.removeProperty('flex'); await wait(300);
        /* ③ 단계 — 동 알약을 눌러 단지 단계로 내려간 뒤, 그 화면에서 주변 지역을 불러와 다시 그려도 단지 단계 그대로(전에는 다시 그리며 단계 표시가 지워져 동 · 구로 돌아감) */
        m.zoom=10; m._idle(); await wait(300);
        const lv0=window.__ykMap.level(); const g=[...document.querySelectorAll('#dealMap .yk-map-group')].find(x=>!x.hidden&&x.isConnected);
        if(g) g.click(); await wait(500);
        const lv1=window.__ykMap.level(), z1=m.zoom;
        await window.__ykMapExplore({s:37.47,w:126.90,n:37.53,e:127.00}); await wait(900);
        const lv2=window.__ykMap.level(), extra=(DEAL.mapExtra||[]).length, z2=m.zoom;
        return {n0,n1,c1,calls,h0,h1,fit:Math.round(after.height)===h1,lv0,g:!!g,lv1,lv2,z1,z2,extra};
      });
      const good426=r426&&!r426.err&&r426.n0>=4&&r426.n1>0&&r426.n1<r426.n0&&Math.abs(r426.c1[0]-37.70)<1e-9&&Math.abs(r426.c1[1]-127.20)<1e-9
        &&r426.h1!==r426.h0&&r426.calls>=1&&r426.fit&&r426.lv0!=='deal'&&r426.g&&r426.lv1==='deal'&&r426.extra>0&&r426.z2===r426.z1&&r426.lv2==='deal'&&!e426.length;
      ok(good426, `v426 실거래 지도 — 목록 필터가 바뀌어 다시 그려도(단지 ${r426&&r426.n0}→${r426&&r426.n1}곳) 옮긴 화면 그대로 · 칸 높이가 바뀌면 지도 크기 다시 잼(autoResize ${r426&&r426.calls}번) · 동 → 단지로 내려간 뒤 주변 지역(${r426&&r426.extra}건)을 불러와 다시 그려도 단지 단계 그대로`, JSON.stringify({r426,e426}).slice(0,1500));
      await c426.close();
    }
    // v427 — 비교 「가격 흐름」 차트 다크 모드: 단지 색(COLORS · 인라인 style)이 다크 카드에서 보임(오너 캡처 2026-12-01 — 2번 먹색 금액 · 선이 카드와 같은 색)
    //   선 · 점은 카드와 대비 3 이상 · 금액 글자 4.5 이상 · 번호 글자는 번호 바탕과 4.5 이상 · 밝은 모드는 원래 색 그대로
    {
      const lum=c=>{const m=String(c).match(/[\d.]+/g);if(!m)return 0;const f=x=>{x/=255;return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);};return 0.2126*f(+m[0])+0.7152*f(+m[1])+0.0722*f(+m[2]);};
      const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
      const names427=['검증래미안','검증푸르지오','검증자이']; const res427={};
      for(const scheme of ['dark','light']){
        const c427=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true,colorScheme:scheme});const q=await c427.newPage();const e427=[];q.on('pageerror',e=>e427.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const ymd=u.searchParams.get('ymd');return route.fulfill({json:{ok:true,total:3,items:names427.map((n,i)=>({name:n,dong:'검증동',jibun:String(i+1),areaM2:84,amountMan:[230000,250000,210000][i]+(Number(ymd.slice(4))%5)*1000*(i+1),buildYear:2010,floor:5,y:Number(ymd.slice(0,4)),m:Number(ymd.slice(4)),d:10}))}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.addInitScript(n=>{try{localStorage.setItem('yk-compare-v1',JSON.stringify(n.map((x,i)=>({k:x+'|검증동|11200',name:x,dong:'검증동',lawd:'11200',areaM2:84,amountMan:[240000,261000,215000][i],y:2026,m:11,d:10,floor:5,buildYear:2010}))));}catch(e){}},names427);
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:9000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForTimeout(500); await q.evaluate(()=>window.yk208Navigate&&window.yk208Navigate('compare')); await q.waitForTimeout(500);
        const tb=q.locator('[data-ct-mode="trend"]'); if(await tb.count()){ await tb.first().scrollIntoViewIfNeeded(); await tb.first().click(); }
        await q.waitForFunction(()=>document.querySelectorAll('#cmpTrend .ct-line').length>=3&&document.querySelectorAll('#cmpTrend .ct-month li').length===3,null,{timeout:8000}).catch(()=>{});
        res427[scheme]=await q.evaluate(()=>{const cs=(e,p)=>e?getComputedStyle(e).getPropertyValue(p).trim():'';
          let card=document.querySelector('#cmpTrend .ct-month'),bg='';while(card){const b=getComputedStyle(card).backgroundColor;if(b&&b!=='rgba(0, 0, 0, 0)'&&b!=='transparent'){bg=b;break;}card=card.parentElement;}
          const byNo={};[...document.querySelectorAll('#cmpTrend .ct-line')].forEach(e=>{const st=e.getAttribute('style')||'';byNo[st]=cs(e,'stroke');});
          const meds=[...document.querySelectorAll('#cmpTrend .ct-med')].map(e=>cs(e,'fill'));
          const li=[...document.querySelectorAll('#cmpTrend .ct-month li')].map(l=>({v:cs(l.querySelector('.ct-read-value b'),'color'),ib:cs(l.querySelector('i'),'background-color'),it:cs(l.querySelector('i'),'color')}));
          return {bg,lines:Object.values(byNo),meds:[...new Set(meds)],li};});
        res427[scheme].err=e427; await c427.close();
      }
      const D=res427.dark,Lt=res427.light;
      const darkOk=D&&D.bg&&D.lines.length===3&&D.lines.every(c=>cr(c,D.bg)>=3)&&D.meds.every(c=>cr(c,D.bg)>=3)&&D.li.length===3&&D.li.every(x=>cr(x.v,D.bg)>=4.5&&cr(x.it,x.ib)>=4.5)&&!D.err.length;
      const lightOk=Lt&&Lt.lines.join('|')==='rgb(31, 91, 255)|rgb(25, 35, 50)|rgb(89, 114, 173)'&&Lt.li.map(x=>x.v).join('|')==='rgb(31, 91, 255)|rgb(25, 35, 50)|rgb(89, 114, 173)'&&!Lt.err.length;
      ok(darkOk&&lightOk, `v427 비교 가격 흐름 다크 — 단지 선 3개 카드 대비 ${D?D.lines.map(c=>cr(c,D.bg).toFixed(1)).join('·'):'?'} · 금액 ${D?D.li.map(x=>cr(x.v,D.bg).toFixed(1)).join('·'):'?'} · 번호 4.5 이상 · 밝은 모드 원래 색`, JSON.stringify(res427).slice(0,1500));
    }
    // v428 — PC 입력 화면 실측: 「처음 화면」 · 제목 · 입력 · 계산하기가 한 칸(같은 왼쪽 끝 · 폭 520 이하 · 가운데)에 위아래로 겹치지 않음 · 390은 한 칸 그대로
    {
      const r428={};
      for(const [w,h] of [[960,800],[1264,900],[1440,900],[390,844]]){
        const c=await browser.newContext({viewport:{width:w,height:h},isMobile:w<960,hasTouch:w<960});const q=await c.newPage();
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(300);
        r428[w]=await q.evaluate(()=>{const R=s=>{const e=document.querySelector(s);if(!e)return null;const r=e.getBoundingClientRect();return {l:Math.round(r.left),r:Math.round(r.right),t:Math.round(r.top),b:Math.round(r.bottom),w:Math.round(r.width)};};
          return {back:R('#entryBack232'),intro:R('#funnel>.v232-intro'),crows:R('#funnel>#crows'),dock:R('#funnel>#dock'),vw:document.documentElement.clientWidth,tab:document.getElementById('app').dataset.v208Tab};});
        await c.close();
      }
      const bad428=[];
      for(const w of [960,1264,1440]){const x=r428[w];if(!x||x.tab!=='entry'||!x.intro||!x.crows||!x.dock){bad428.push(w+' 요소');continue;}
        const L=[x.intro.l,x.crows.l,x.dock.l]; if(Math.max(...L)-Math.min(...L)>1) bad428.push(w+' 왼쪽 끝 '+L.join('/'));
        if(x.crows.w>520||x.dock.w>520) bad428.push(w+' 폭 '+x.crows.w);
        if(Math.abs((x.crows.l+x.crows.r)/2-x.vw/2)>2) bad428.push(w+' 가운데 '+((x.crows.l+x.crows.r)/2)+' vs '+x.vw/2);
        if(!(x.intro.b<=x.crows.t&&x.crows.b<=x.dock.t)) bad428.push(w+' 겹침 '+[x.intro.b,x.crows.t,x.crows.b,x.dock.t].join('/'));
        if(x.back&&!(x.back.b<=x.intro.t&&Math.abs(x.back.l-x.crows.l)<=1)) bad428.push(w+' 처음 화면 '+x.back.l);}
      const m=r428[390]; if(!m||!(m.intro.b<=m.crows.t&&m.crows.b<=m.dock.t)) bad428.push('390 순서');
      ok(!bad428.length, `v428 PC 입력 화면 한 칸 실측 — 960 · 1264 · 1440 가운데(폭 ${r428[1264]&&r428[1264].crows.w}) · 제목 → 입력 → 계산하기 겹침 없음 · 390 그대로`, bad428.join(', ')+' '+JSON.stringify(r428).slice(0,600));
    }
    // v429 — PC 결과 화면 실측: 거래가 많아 오른쪽이 길면 「더 알아보기」가 왼쪽 칸 저장/공유 바로 아래(겹침 없음 · 오른쪽 칸 침범 없음 · 두 칸 끝 차이 줄어듦) /
    //   거래가 적어 오른쪽이 짧으면 그대로 전체 폭 아래 · 960px은 그대로
    {
      const run429=async(w,h,amounts)=>{const c=await browser.newContext({viewport:{width:w,height:h}});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price')return route.fulfill({json:{ok:true,total:8,items:amounts.map((a,i)=>({name:'검증단지'+i,dong:'검증동',jibun:String(i+1),areaM2:[59,84,84,74,114,84,59,84][i],amountMan:a,buildYear:2005+i,floor:3+i,y:2026,m:11,d:1+i}))}});
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:8000}).catch(()=>{}); await q.waitForTimeout(700);
        const r=await q.evaluate(()=>{const R=s=>{const x=document.querySelector(s);if(!x)return null;const b=x.getBoundingClientRect();return {l:Math.round(b.left),r:Math.round(b.right),t:Math.round(b.top+scrollY),b:Math.round(b.bottom+scrollY)};};
          return {mv:document.getElementById('viewAnswer').classList.contains('mv429'),fo:R('#fundingOverview'),card:R('#viewAnswer>#viewNext>.card:first-child'),more:R('#more341'),pay:R('#payTile'),em:R('#easyMarket')};});
        r.err=e; await c.close(); return r;};
      const many=await run429(1264,900,[36000,39000,41000,38000,45000,39500,33000,42000]);
      const few=await run429(1264,900,[990000,990000,990000,990000,990000,990000,990000,990000]);
      const mid=await run429(960,800,[36000,39000,41000,38000,45000,39500,33000,42000]);
      const bad=[];
      if(!many.mv) bad.push('많은 거래 mv429 없음');
      if(!(Math.abs(many.more.l-many.fo.l)<=1&&many.more.r<=many.pay.l&&many.more.t>=many.card.b&&many.more.t-many.card.b<=16)) bad.push('많은 거래 위치 '+JSON.stringify(many.more)+' card.b '+many.card.b);
      if(!(Math.abs(many.more.b-many.em.b)<Math.abs(many.card.b-many.em.b))) bad.push('두 칸 끝 '+many.more.b+'/'+many.em.b);
      if(few.mv||!(few.more.t>=Math.max(few.card.b,few.em.b)&&few.more.r-few.more.l>=900)) bad.push('적은 거래 '+JSON.stringify(few.more));
      if(mid.mv) bad.push('960 mv429');
      if(many.err.length||few.err.length||mid.err.length) bad.push('오류 '+[...many.err,...few.err,...mid.err].join('|'));
      ok(!bad.length, `v429 PC 결과 화면 실측 — 거래 많음: 「더 알아보기」 왼쪽 칸(저장/공유 아래 ${many.more&&many.card?many.more.t-many.card.b:'?'}px · 두 칸 끝 차이 ${many.more&&many.em?Math.abs(many.more.b-many.em.b):'?'}px) · 거래 적음: 전체 폭 그대로 · 960 그대로`, bad.join(', '));
    }
    // v430 — 25개 구 보기 단지 표 실측(합성 실거래 · 구로구는 조회 실패): 표가 보임 · 탭 3개(기본 60~85㎡) · 구마다 3곳 이하 · 모든 단지가 그 구 예상 집값 95%~105% ·
    //   면적이 탭 범위 안 · 실패 구는 「조회하지 못한 구」로 · 탭을 눌러도 조회가 늘지 않음 · 「추천」 없음 · 다크 모드에서도 저장 그림은 흰 바탕
    {
      const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true,colorScheme:'dark'});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
      let BUD={},calls=0;const NM=['한빛','푸른숲','새솔','다온','해오름','라온','늘봄','가람','도담','미르'];
      const rng=s=>()=>(s=(s*16807)%2147483647)/2147483647;
      const gu=(code,ymd)=>{if(code==='11530')return {ok:false};const r=rng(Number(code)+Number(ymd)),b=BUD[code]||150000,d=[];
        NM.forEach((n,i)=>{const area=[49.9,59.9,74.8,84.9,84.9,101.2,114.8,59.9,84.9,134.5][i],amt=Math.round(b*(0.88+r()*0.24)/100)*100;if(r()<0.75)d.push([amt,area,1+Math.floor(r()*27),n+(Number(code)%7+1)+'단지','검증'+(i%3+1)+'동',2+Math.floor(r()*20),1995+Math.floor(r()*30)]);});
        return {ok:true,total:d.length,d};};
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname==='/api/apt-reach'){calls++;const ymd=u.searchParams.get('ymd'),g={};Object.keys(BUD).forEach(k=>g[k]=gu(k,ymd));return route.fulfill({json:{ok:true,ymd:Number(ymd),failed:1,gu:g}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:100000,income:15000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await q.waitForTimeout(600);
      BUD=await q.evaluate(()=>{const o={};REACH_TILES.forEach(t=>o[t[0]]=dealBudgetFor(t[0]));return o;});
      await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400); await q.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false})); await q.waitForTimeout(500);
      if(await q.locator('#reach344Preview').isVisible().catch(()=>false)) await q.locator('#reach344Preview').click(); else await q.locator('#reach328Go').click().catch(()=>{});
      await q.waitForFunction(()=>{const r=document.getElementById('reach430');return r&&!r.hidden;},null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
      const callsBefore=calls;
      const look=()=>q.evaluate(()=>{const w=document.getElementById('reach430');if(!w)return null;
        const D=window.__reach328.data(),T=window.__reach430.tableData(D),bud={};D.rows.forEach(r=>bud[r.code]=r.budget);
        const out=[];for(const k of ['s','m','l'])for(const g of T.byCls[k])for(const x of g.list){const a=Number(x.last.amountMan),ar=Number(x.last.areaM2),b=bud[g.code];
          out.push({k,in:a>=Math.round(b*0.95)&&a<=Math.round(b*1.05),ar:k==='s'?ar<=60:k==='m'?ar>60&&ar<=85:ar>85,n:g.list.length});}
        return {hidden:w.hidden,tabs:[...w.querySelectorAll('[data-tb430]')].map(b=>b.dataset.tb430+(b.getAttribute('aria-pressed')==='true'?'*':'')),
          gus:w.querySelectorAll('.tb430-gu').length,maxLi:Math.max(0,...[...w.querySelectorAll('.tb430-gu')].map(s=>s.querySelectorAll('li').length)),
          shownLi:w.querySelectorAll('.tb430-gu li').length,items:out,failedTxt:(w.querySelector('.reach328-issue')||{}).textContent||'',text:w.textContent,
          guroInTable:[...w.querySelectorAll('.tb430-gu h4')].some(h=>/구로구/.test(h.textContent)),save:!!document.getElementById('reach430Save')};});
      const a=await look();
      const at=await q.evaluate(()=>{const f=window.__reach430&&window.__reach430.autoTab;if(!f)return null;const T=(s,m,l)=>({byCls:{s:s?[{total:s}]:[],m:m?[{total:m}]:[],l:l?[{total:l}]:[]}});
        return [f(T(0,1,6),null,false),f(T(0,1,6),'m',false),f(T(3,3,3),null,false),f(T(5,2,0),null,false),f(T(0,1,6),'m',true),f(T(4,0,6),'m',true),f(T(0,0,0),'l',true),f(T(0,0,0),null,false)].join();});
      if(a&&!a.hidden){await q.locator('#reach430 [data-tb430="s"]').click(); await q.waitForTimeout(300);}
      const b=a&&!a.hidden?await look():null;
      const img=await q.evaluate(async()=>{await ensureHtml2canvas();const w=document.getElementById('reach430');if(!w)return {err:'표 없음'};
        const cv=await html2canvas(w,{backgroundColor:'#ffffff',scale:1,onclone:d=>{d.documentElement.classList.add('yk-light');d.getElementById('reach430').classList.add('is-img430');
          const k=d.querySelector('#reach430 .tb430-key').getBoundingClientRect(),tops={};for(const g of d.querySelectorAll('#reach430 .tb430-gu')){const r=g.getBoundingClientRect(),L=Math.round(r.left);tops[L]=Math.min(tops[L]??1e9,r.top);}
          const t=Object.values(tops);window.__al431={cols:t.length,diff:Math.round(Math.max(...t)-Math.min(...t)),gap:Math.round(Math.min(...t)-k.bottom)};}});
        const x=cv.getContext('2d');const al=window.__al431||null;const p=[[4,4],[cv.width-5,cv.height-5],[4,Math.round(cv.height/2)],[cv.width-5,4]].map(([i,j])=>[...x.getImageData(i,j,1,1).data].slice(0,3).join(','));
        return {w:cv.width,h:cv.height,p,al};}).catch(err=>({err:String(err)}));
      let pc=null;
      if(a&&!a.hidden){await q.setViewportSize({width:1264,height:900});await q.waitForTimeout(300);
        pc=await q.evaluate(()=>{const tops={};for(const g of document.querySelectorAll('#reach430 .tb430-gu')){const r=g.getBoundingClientRect(),L=Math.round(r.left);tops[L]=Math.min(tops[L]??1e9,r.top);}const t=Object.values(tops);
          const li=document.querySelector('#reach430 .tb430-gu li'),lr=li.getBoundingClientRect(),em=li.querySelector('em').getBoundingClientRect(),b=li.querySelector('b').getBoundingClientRect();
          return {cols:t.length,diff:Math.round(Math.max(...t)-Math.min(...t)),span:Math.round(b.right-em.left),liW:Math.round(lr.width),range:(e=>e?getComputedStyle(e).display:'없음')(document.querySelector('#reach430 .tb430-range'))};}).catch(err=>({err:String(err)}));}
      await c.close();
      ok(at==='l,l,m,s,m,l,l,m', 'v432 단지 표 처음 탭 실측 — 고르기 전 최다 탭(1·6곳 → 85㎡ 초과 · 동률 → 60~85㎡) · 고른 탭 유지 · 고른 탭이 비면 최다 · 모두 비면 고른 탭 그대로', String(at));
      { const bad=[]; const al=img&&img.al;
        if(!al||al.cols!==2||al.diff>1||al.gap<8) bad.push('그림 두 단 '+JSON.stringify(al));
        if(!pc||pc.cols!==2||pc.diff>1||pc.span>520) bad.push('PC 두 단 '+JSON.stringify(pc));
        if(!pc||pc.range!=='block') bad.push('범위 줄 '+(pc&&pc.range));
        ok(!bad.length, `v431 단지 표 실측 — 저장 그림 두 단 첫 줄 차이 ${al?al.diff:'?'}px · 설명 줄과 ${al?al.gap:'?'}px 띄움 · 1264 두 단(단지명~금액 ${pc?pc.span:'?'}px) · 범위 둘째 줄`, bad.join(', ')); }
      const bad=[];
      if(!a||a.hidden) bad.push('표 없음');
      else{
        if(a.tabs.join()!=='s,m*,l') bad.push('탭 '+a.tabs.join());
        if(b.tabs.join()!=='s*,m,l') bad.push('탭 누른 뒤 '+b.tabs.join());
        if(a.gus<15) bad.push('구 '+a.gus);
        if(a.maxLi>3||b.maxLi>3) bad.push('구마다 '+a.maxLi+'/'+b.maxLi);
        const all=a.items;
        if(!all.length||all.some(x=>!x.in)) bad.push('범위 밖 '+all.filter(x=>!x.in).length);
        if(all.some(x=>!x.ar)) bad.push('면적 탭 밖 '+all.filter(x=>!x.ar).length);
        if(a.items.filter(x=>x.k==='m').length!==a.shownLi||b.items.filter(x=>x.k==='s').length!==b.shownLi) bad.push('보인 줄 '+a.shownLi+'/'+b.shownLi);
        if(!/조회하지 못한 구: 구로구 \(거래가 없다는 뜻이 아니에요\)/.test(a.failedTxt)||a.guroInTable) bad.push('실패 구 '+a.failedTxt);
        if(/추천|유망|저평가/.test(a.text+b.text)) bad.push('평가 문구');
        if(!/95%~105%/.test(a.text)||!/지금 나와 있는 매물 가격이 아니에요/.test(a.text)) bad.push('설명 줄');
        if(!a.save) bad.push('저장 단추');
        if(calls!==callsBefore) bad.push('탭 누를 때 조회 '+(calls-callsBefore));
        if(!img||img.err||img.w!==760||img.p.some(v=>v!=='255,255,255')) bad.push('그림 '+JSON.stringify(img));
      }
      if(e.length) bad.push('오류 '+e.join('|'));
      ok(!bad.length, `v430 25개 구 보기 단지 표 실측(합성 실거래) — 탭 3개(기본 60~85㎡) · ${a&&a.gus}개 구 · 구마다 3곳 이하 · 표에 든 ${a?a.items.length:0}줄 모두 그 구 예상 집값 95%~105% · 구로구 실패 따로 · 탭 눌러도 조회 0 · 다크에서도 그림 흰 바탕(760px)`, bad.join(', '));
    }
    // v433 — 계산 전 탭 실측: 1264 · 1025 첫 화면 · 입력 1단계에서 탭이 안 보임(전에는 보였는데 눌러도 아무 일 없음) · 결과 뒤 1264 탭은 머리줄 오른쪽 가로(56px) · 1000은 아래 막대
    {
      const res=[];
      for(const w of [1264,1025,1000]){
        const c=await browser.newContext({viewport:{width:w,height:800}});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/');
        const vis=()=>q.evaluate(()=>{const n=document.getElementById('v208Nav');const r=n.getBoundingClientRect();return getComputedStyle(n).display==='none'||r.width===0?'숨김':Math.round(r.top)+'/'+Math.round(r.height);});
        const a=await vis(); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(300); const b=await vis();
        await q.evaluate(()=>{Object.assign(S,{cash:50000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0});showResult(false);}); await q.waitForTimeout(500);
        const d=await vis(); res.push({w,a,b,d,e:e.length}); await c.close();
      }
      const bad=res.filter(r=>r.a!=='숨김'||r.b!=='숨김'||r.e||(r.w>1024?r.d!=='4/56':!(r.d!=='숨김'&&+r.d.split('/')[0]>600)));
      ok(!bad.length, 'v433 계산 전 탭 실측 — 1264 · 1025 · 1000 첫 화면 · 입력 1단계 탭 숨김 · 결과 뒤 PC 머리줄 탭(위 4 · 높이 56) · 1000 아래 막대', JSON.stringify(res));
    }
    // v434 — 지도 구 알약 동작 통일(합성 실거래 · 가짜 지도): 강남 45 · 서초 45 · 광진 10곳(광진이 가장 싸서 가격순 60곳에서 모두 잘림)
    //   ① 광진구 알약 「누르면 확대」 → 누르면 시트 없이 광진 10곳이 올라가고 동 단계 · 지도 밑 「광진구 먼저」(전에는 「누르면 상세」 → 시트 「단지가 없어요」)
    //   ② ±% 단추(처음 범위로 맞춤)면 먼저 올림을 비움 → 다시 가격순 · ③ 동네 시세 보기 광진 시트 「단지 10곳」 + 「이 지역 단지 보기」 → 단지 단계 · 광진 10곳
    //   ④ 목록 「지도에서 보기」로 잘린 광진 단지 → 「위치를 찾지 못해」가 아니라 그 단지 시트 · ⑤ 조회 횟수 그대로
    {
      const c434=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c434.newPage();const e434=[];q.on('pageerror',e=>e434.push(e.message));
      let budget434={}, calls434=0; const plan434={'11680':{n:45,m:11,dong:'역삼동'},'11650':{n:45,m:11,dong:'서초동'},'11215':{n:10,m:10,dong:'자양동'}};
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname==='/api/apt-price'){calls434++;const lawd=u.searchParams.get('lawd'),p=plan434[lawd],b=budget434[lawd];
          if(!p||!b||u.searchParams.get('ymd')!==('2026'+String(p.m).padStart(2,'0')))return route.fulfill({json:{ok:true,items:[],total:0}});
          const items=Array.from({length:p.n},(_,i)=>({name:p.dong+'검증'+i,dong:p.dong,jibun:String(100+i),areaM2:84,amountMan:Math.round(b*(lawd==='11215'?0.82+(i%5)*0.01:0.9+(i%5)*0.02)),buildYear:2015,floor:5,y:2026,m:p.m,d:1+(i%25)}));
          return route.fulfill({json:{ok:true,items,total:items.length}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:30000,income:9000,sgg:'11680',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null,compareCodes:['11650','11215']});showResult(false);});
      await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{});
      budget434=await q.evaluate(()=>({'11680':dealBudgetFor('11680'),'11650':dealBudgetFor('11650'),'11215':dealBudgetFor('11215')}));
      await q.evaluate(()=>{DEAL.cache.clear();showResult(false);});
      await q.waitForFunction(()=>DEAL.status!=='loading'&&DEAL.items&&DEAL.items.length>=100,null,{timeout:15000}).catch(()=>{});
      await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400);
      if(await q.locator('#dealMapTab').isVisible().catch(()=>false)) await q.locator('#dealMapTab').click();
      await q.waitForFunction(()=>window.__fakeMap&&document.querySelectorAll('#dealMap .yk-map-label').length>=50,null,{timeout:15000}).catch(()=>{}); await q.waitForTimeout(800);
      const callsAtMap=calls434;
      const r434=await q.evaluate(async()=>{
        const wait=ms=>new Promise(r=>setTimeout(r,ms)); const m=window.__fakeMap; if(!m) return {err:'no map'};
        const det=document.getElementById('dealMapDetail'), miss=()=>{const n=document.getElementById('dealMapMiss');return n&&!n.hidden?n.textContent:'';};
        const gw=()=>[...document.querySelectorAll('#dealMap .yk-map-label')].filter(b=>/자양동/.test((b.getAttribute('aria-label')||'')+b.textContent)).length;
        const pill=()=>[...document.querySelectorAll('#dealMap .yk-map-group[data-level=gu]')].find(b=>b.querySelector('span').textContent==='광진구');
        const out={items:DEAL.items.length,gw0:gw()};
        m.zoom=10; m._idle(); await wait(400);
        const p=pill(); out.lv0=window.__ykMap.level(); out.aria=p?p.getAttribute('aria-label'):'';
        if(!p) return {...out,err:'no pill'};
        p.click(); await wait(1500);
        out.sheet1=!det.hidden; out.lv1=window.__ykMap.level(); out.gw1=gw(); out.miss1=miss(); out.n1=document.querySelectorAll('#dealMap .yk-map-label').length;
        window.__ykMap.setRange(window.__ykMap.range(),true); await wait(1500);   /* ② 처음 범위로 맞추는 그림 */
        out.gw2=gw(); out.miss2=miss();
        window.__ykMap.setLayer('area'); m.zoom=10; m._idle(); await wait(400);   /* ③ 동네 시세 보기 */
        const p3=pill(); if(p3) p3.click(); await wait(400);
        out.sheet3=!det.hidden?det.textContent:''; const go=det.querySelector('.yk-sheet-go'); out.go3=!!go;
        if(go) go.click(); await wait(1500);
        out.layer3=window.__ykMap.layer(); out.lv3=window.__ykMap.level(); out.gw3=gw();
        window.__ykMap.setRange(window.__ykMap.range(),true); await wait(1500);   /* ④ 다시 잘린 상태에서 목록 「지도에서 보기」 */
        out.gw4a=gw(); const d=DEAL.items.find(x=>x.lawd==='11215'||x.dong==='자양동'); const key=d?dealSameKey(d):'';
        window.__ykMap.focusKey(key); await wait(1500);
        out.miss4=miss(); out.sheet4=!det.hidden?det.textContent.slice(0,40):''; out.gw4=gw(); out.key=key;
        return out;});
      const calls434b=calls434-callsAtMap;
      const g434=r434&&!r434.err&&r434.items>=100&&r434.gw0===0&&/광진구, 예상 집값 ±20% 안 거래 10건[\s\S]*누르면 확대$/.test(r434.aria)
        &&!r434.sheet1&&r434.lv1!=='gu'&&r434.gw1===10&&/광진구 먼저 60곳만/.test(r434.miss1)
        &&r434.gw2===0&&/앞 60곳만/.test(r434.miss2)
        &&/예상 집값 범위에서 거래된 단지 10곳/.test(r434.sheet3)&&r434.go3&&r434.layer3==='deal'&&r434.lv3==='deal'&&r434.gw3===10
        &&r434.gw4a===0&&!/위치를 찾지 못해/.test(r434.miss4)&&/자양동검증/.test(r434.sheet4)&&r434.gw4>0&&calls434b===0&&!e434.length;
      ok(g434, `v434 지도 구 알약 실측(합성 실거래 · 가짜 지도) — 60곳에 잘린 광진구도 「누르면 확대」 · 누르면 광진 ${r434&&r434.gw1}곳 올라가고 시트 없음 · ±%면 다시 가격순 · 동네 시세 시트 「단지 10곳」→ 단지 단계 · 「지도에서 보기」 잘린 단지 시트 · 조회 ${calls434b}번 늘어남`, JSON.stringify({r434,calls434b,e434}).slice(0,1500));
      await c434.close();
    }
    // v435 — 25개 구 단지 표 → 단지 줄 누르기(합성 실거래 · 가짜 지도, 390px): 줄 오른쪽(금액 쪽)을 눌러도 단추가 눌림(전역 :active filter로 click이 줄로 빠지지 않음) ·
    //   다른 구: 그 구 둘러보기 · 조회 3번(그 구 3개월) · 지도 보기 · 그 단지 시트 / 내 구: 조회 0번 · 시트 / 필터로 빠진 단지: 「필터에 맞지 않아」 한 줄 · 단추 글자 = 원래 글자(색 · 크기 · 굵기)
    {
      const run435=async(mode)=>{
        const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        let BUD={},reach=0,price=0;const NM=['한빛','푸른숲','새솔','다온','해오름','라온','늘봄','가람','도담','미르'];const rng=s=>()=>(s=(s*16807)%2147483647)/2147483647;
        const gu=(code,ymd)=>{if(code==='11530')return {ok:false};const r=rng(Number(code)+Number(ymd)),b=BUD[code]||150000,d=[];
          NM.forEach((n,i)=>{const area=[49.9,59.9,74.8,84.9,84.9,101.2,114.8,59.9,84.9,134.5][i],amt=Math.round(b*(0.88+r()*0.24)/100)*100;if(r()<0.75)d.push([amt,area,1+Math.floor(r()*27),n+(Number(code)%7+1)+'단지','검증'+(i%3+1)+'동',2+Math.floor(r()*20),1995+Math.floor(r()*30)]);});return {ok:true,total:d.length,d};};
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-reach'){reach++;const ymd=u.searchParams.get('ymd'),g={};Object.keys(BUD).forEach(k=>g[k]=gu(k,ymd));return route.fulfill({json:{ok:true,ymd:Number(ymd),failed:1,gu:g}});}
          if(u.pathname==='/api/apt-price'){price++;const lawd=u.searchParams.get('lawd'),ymd=u.searchParams.get('ymd'),g=BUD[lawd]?gu(lawd,ymd):{ok:true,d:[]};if(!g.ok)return route.fulfill({json:{ok:false,items:[],total:0}});
            const y=Number(ymd.slice(0,4)),m=Number(ymd.slice(4));const items=g.d.map(a=>({amountMan:a[0],areaM2:a[1],d:a[2],name:a[3],dong:a[4],floor:a[5],buildYear:a[6],y,m,jibun:String(10+a[3].length)}));return route.fulfill({json:{ok:true,items,total:items.length}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:100000,income:15000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(600);
        BUD=await q.evaluate(()=>{const o={};REACH_TILES.forEach(t=>o[t[0]]=dealBudgetFor(t[0]));return o;});
        await q.evaluate(()=>{DEAL.cache&&DEAL.cache.clear();showResult(false);}); await q.waitForTimeout(800);
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400); await q.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false})); await q.waitForTimeout(500);
        if(await q.locator('#reach344Preview').isVisible().catch(()=>false)) await q.locator('#reach344Preview').click(); else await q.locator('#reach328Go').click().catch(()=>{});
        await q.waitForFunction(()=>{const r=document.getElementById('reach430');return r&&!r.hidden&&r.querySelector('button.tb435-go');},null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        const look=await q.evaluate(()=>{const w=document.getElementById('reach430');const li=w.querySelectorAll('.tb430-gu li').length,go=w.querySelectorAll('.tb430-gu li.is-go435 button.tb435-go').length;
          const b=w.querySelector('button.tb435-go'),em=b&&b.parentElement,cs=b&&getComputedStyle(b),ce=em&&getComputedStyle(em);
          return {li,go,same:!!(cs&&cs.color===ce.color&&cs.fontSize===ce.fontSize&&cs.fontWeight===ce.fontWeight&&cs.backgroundColor==='rgba(0, 0, 0, 0)'&&cs.borderTopWidth==='0px'),hint:!!w.querySelector('.tb435-hint[data-html2canvas-ignore]')};});
        if(mode==='filter') await q.evaluate(()=>{DEAL.onlyNew=true;DEAL.newYears=1;});
        const pick=await q.evaluate(mode=>{const b=[...document.querySelectorAll('#reach430 button.tb435-go')].find(x=>mode==='mine'?x.dataset.code==='11590':x.dataset.code!=='11590');if(!b)return null;const rp=(b.closest('li').querySelector('b')||{}).textContent||'';if(mode==='nomatch')b.dataset.amt='1';b.scrollIntoView({block:'center'});return {code:b.dataset.code,name:b.dataset.name,rowPrice:rp};},mode);
        let after=null,up='',p0=price,r0=reach;
        if(pick){ await q.evaluate(()=>{window.__up435='';document.addEventListener('click',ev=>{window.__up435=window.__up435||(ev.target.tagName+'.'+ev.target.className);},true);});
          const box=await q.locator(`#reach430 button.tb435-go[data-code="${pick.code}"][data-name="${pick.name}"]`).first().locator('xpath=ancestor::li[1]').boundingBox();
          await q.mouse.click(box.x+box.width-8,box.y+box.height/2);
          await q.waitForFunction(()=>{const d=document.getElementById('dealMapDetail'),m=document.getElementById('dealMapMiss');return (d&&!d.hidden)||(m&&!m.hidden&&m.textContent);},null,{timeout:15000}).catch(()=>{}); await q.waitForTimeout(900);
          up=await q.evaluate(()=>window.__up435);
          after=await q.evaluate(()=>{const d=document.getElementById('dealMapDetail'),m=document.getElementById('dealMapMiss');
            return {browse:window.YK_BROWSE,seg:document.getElementById('viewDeals').dataset.seg357Mode,map:document.getElementById('dealMapTab').getAttribute('aria-selected'),panel:!document.getElementById('dealMapPanel').hidden,
              sheet:d&&!d.hidden?d.textContent.trim().slice(0,30):'',price:d&&!d.hidden&&d.querySelector('.yk-pick strong')?d.querySelector('.yk-pick strong').textContent:'',miss:m&&!m.hidden?m.textContent:''};});
          after.calls=price-p0;   /* v439 — 조회 수는 아래 「다시 그려도 그대로」(주변 지역 불러오기) 전에 셈 */
          after.line=await q.evaluate(()=>{const l=document.getElementById('browseLine441');if(!l)return null;const r=l.getBoundingClientRect();return {hidden:l.hidden,text:l.textContent,top:Math.round(r.top),bottom:Math.round(r.bottom),vh:innerHeight};});   /* v441 */
          if(mode==='back'&&await q.locator('#browseLine441 button').count()){await q.locator('#browseLine441 button').click();await q.waitForTimeout(1200);after.back=await q.evaluate(()=>({browse:window.YK_BROWSE,line:document.getElementById('browseLine441').hidden,bar:document.getElementById('browse345').hidden}));}
          if(mode==='other') after.keep=await q.evaluate(async()=>{const c=window.__fakeMap.center;await window.__ykMapExplore({s:c.lat()-0.05,w:c.lng()-0.06,n:c.lat()+0.05,e:c.lng()+0.06});await new Promise(r=>setTimeout(r,1200));const d=document.getElementById('dealMapDetail');return {extra:(DEAL.mapExtra||[]).length,price:!d.hidden&&d.querySelector('.yk-pick strong')?d.querySelector('.yk-pick strong').textContent:''};}); }
        await c.close(); return {look,pick,after,up,calls:after&&after.calls!=null?after.calls:price-p0,reach:reach-r0,e};
      };
      const A=await run435('other'), M=await run435('mine'), F=await run435('filter'), N=await run435('nomatch'), B=await run435('back');
      const g435=A.look.li>0&&A.look.go===A.look.li&&A.look.same&&A.look.hint&&A.pick&&/^BUTTON\.tb435-go/.test(A.up)
        &&A.after&&A.after.browse===A.pick.code&&A.after.seg==='mine'&&A.after.map==='true'&&A.after.panel&&A.after.sheet.indexOf(A.pick.name)===0&&!A.after.miss&&A.calls===3&&A.reach===0
        &&M.pick&&M.after&&M.after.browse==null&&M.after.seg==='mine'&&M.after.sheet.indexOf(M.pick.name)===0&&M.calls===0
        &&F.pick&&F.after&&F.after.miss==='이 단지는 지금 고른 필터에 맞지 않아 지도에 없어요.'&&!F.after.sheet
        &&!A.e.length&&!M.e.length&&!F.e.length;
      // v439 — 누른 줄의 금액 = 시트 금액(다른 구 · 내 구) · 주변 지역을 불러와 다시 그려도 그 거래 시트 그대로 · 못 찾으면(금액을 일부러 틀림) 가장 최근 거래 + 사실 한 줄  (v438: 시트는 그 단지 가장 최근 거래라 금액이 다름)
      const sp=t=>String(t||'').replace(/\s/g,'');   // 표 금액은 줄바꿈 없는 공백(NBSP)으로 띄움 → 공백을 빼고 비교
      const g439=A.after&&A.pick.rowPrice&&sp(A.after.price)===sp(A.pick.rowPrice)&&A.after.keep&&A.after.keep.extra>0&&sp(A.after.keep.price)===sp(A.pick.rowPrice)
        &&M.after&&sp(M.after.price)===sp(M.pick.rowPrice)
        &&N.after&&N.after.price&&N.after.miss==='누른 거래를 이 구 최근 거래에서 찾지 못해 이 단지의 가장 최근 거래를 보여 줘요.'&&N.after.sheet.indexOf(N.pick.name)===0&&!N.e.length;
      // v441 — 다른 구 단지를 누른 뒤 지도 칸 맨 위 한 줄이 화면 안에 보임(「○○구 둘러보는 중」 · 「…로 돌아가기」) · 내 구는 한 줄 없음 · 한 줄의 「돌아가기」를 누르면 둘러보기 끝(머리 · 한 줄 숨김)
      const g441=A.after&&A.after.line&&!A.after.line.hidden&&A.after.line.top>=0&&A.after.line.bottom<=A.after.line.vh&&A.after.line.text.indexOf(' 둘러보는 중')>0&&/로 돌아가기$/.test(A.after.line.text)
        &&M.after&&M.after.line&&M.after.line.hidden&&B.after&&B.after.back&&B.after.back.browse==null&&B.after.back.line&&B.after.back.bar&&!B.e.length;
      ok(g441, `v441 둘러보기 한 줄 실측(합성 실거래 · 가짜 지도 390) — 다른 구 단지를 누른 뒤 「${A.after&&A.after.line&&A.after.line.text}」 화면 안(${A.after&&A.after.line&&A.after.line.top}px) · 내 구는 없음 · 돌아가기 누르면 둘러보기 끝`, JSON.stringify({A:A.after&&A.after.line,M:M.after&&M.after.line,B:B.after&&B.after.back,Be:B.e}));
      ok(g439, `v439 표에서 누른 그 거래로 시트 실측(합성 실거래 · 가짜 지도) — 줄 ${A.pick&&A.pick.rowPrice} = 시트 ${A.after&&A.after.price} · 다시 그려도 그대로 · 내 구 같음 · 못 찾으면 가장 최근 거래 + 한 줄`, JSON.stringify({Ae:A.e,Me:M.e,Ne:N.e,A:A.after,Ap:A.pick,M:M.after,Mp:M.pick,N:N.after}).slice(0,1800));
      ok(g435, `v435 25개 구 단지 표 실측(합성 실거래 · 가짜 지도) — 줄 ${A.look.li}개 모두 단추 · 줄 오른쪽을 눌러도 단추 · 다른 구: 둘러보기 · 조회 ${A.calls}번 · 그 단지 시트 · 내 구: 조회 ${M.calls}번 · 시트 · 필터로 빠지면 이유 한 줄 · 단추 글자 = 원래 글자`, JSON.stringify({A,M,F}).slice(0,1800));
    }
    // v443 — 실거래 지도 화면 가득 실측(합성 실거래 · 가짜 지도): 1264 = 지도 고정(위 64 · 아래 화면 끝 · 왼쪽 목록 오른쪽) · 가로 넘침 없음 · 25개 구면 끔(왼쪽 칸 원래 폭)
    //   390 = 지도가 첫 화면 안에서 시작해 화면 아래 끝까지 · 목록 단추 「목록으로 보기 · 단지 N곳 ›」 → 누르면 목록 · 지도 탭 → 다시 지도 · 기준 표 숨김 · 25개 구면 끔
    {
      const res443=[];
      for(const w of [1264,390]){
        const c=await browser.newContext(w<500?{viewport:{width:390,height:844},isMobile:true,hasTouch:true}:{viewport:{width:1264,height:900}});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const lawd=u.searchParams.get('lawd'),ymd=u.searchParams.get('ymd');if(lawd!=='11215')return route.fulfill({json:{ok:true,items:[],total:0}});
            const items=Array.from({length:30},(_,i)=>({name:'자양검증'+(i%15),dong:'자양동',jibun:String(100+(i%15)),areaM2:84,amountMan:30000+(i%15)*1500,buildYear:2012,floor:5,y:+ymd.slice(0,4),m:+ymd.slice(4),d:1+(i%25)}));
            return route.fulfill({json:{ok:true,items,total:items.length}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:9000,sgg:'11215',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{});
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400);
        if(await q.locator('#dealMapTab').isVisible().catch(()=>false)) await q.locator('#dealMapTab').click();
        await q.waitForFunction(()=>document.body.classList.contains('v443-map')&&document.querySelectorAll('#dealMap .yk-map-label,#dealMap .yk-map-group').length>0,null,{timeout:15000}).catch(()=>{}); await q.waitForTimeout(600);
        const look=()=>q.evaluate(()=>{const p=document.getElementById('dealMapPanel'),r=p.getBoundingClientRect(),v=document.getElementById('viewDeals').getBoundingClientRect(),pill=document.getElementById('dealListPill443'),t=document.querySelector('#dealDistribution .rt366');
          return {on:document.body.classList.contains('v443-map'),pos:getComputedStyle(p).position,top:Math.round(r.top),bottom:Math.round(r.bottom),left:Math.round(r.left),width:Math.round(r.width),vRight:Math.round(v.right),vW:Math.round(v.width),vh:innerHeight,sw:document.documentElement.scrollWidth,iw:innerWidth,
            pill:pill&&getComputedStyle(pill).display!=='none'?pill.textContent:null,rt:t?getComputedStyle(t).display:'없음',list:getComputedStyle(document.getElementById('dealList')).display,head:(h=>h?getComputedStyle(h).display:'')(document.querySelector('#viewDeals>.v283-page-head'))};});
        await q.evaluate(()=>scrollTo(0,0)); await q.waitForTimeout(200);
        const a=await look(); let b=null,d=null;
        let tap=null;
        if(w<500){ tap=await q.evaluate(async()=>{const W=ms=>new Promise(r=>setTimeout(r,ms)),m=window.__fakeMap;if(!m)return {err:'no map'};scrollTo(0,0);await W(150);
            m.zoom=18;m._idle();await W(300);const any=[...document.querySelectorAll('#dealMap .yk-map-label')].find(l=>l.__ykPosition);if(!any)return {err:'no label'};
            m.setCenter(any.__ykPosition);m._idle();await W(400);
            for(let i=0;i<3&&window.__ykMap.level()!=='deal';i++){const g=[...document.querySelectorAll('#dealMap .yk-map-group')].find(x=>!x.hidden&&x.getClientRects().length);if(!g)break;g.click();await W(700);}   /* 한 동뿐이면 동 알약 → 눌러 단지 단계로 */
            {const any2=[...document.querySelectorAll('#dealMap .yk-map-label')].find(l=>l.__ykPosition);if(any2){m.zoom=18;m.setCenter(any2.__ykPosition);m._idle();await W(500);}}   /* 18단계면 겹친 단지도 묶음 대신 시트 */
            scrollTo(0,0);await W(150);
            const lab=[...document.querySelectorAll('#dealMap .yk-map-label')].find(l=>{const r=l.getBoundingClientRect();return r.width>0&&r.top>0&&r.bottom<innerHeight;});if(!lab)return {err:'no visible label',lv:window.__ykMap.level()};
            const bar0=document.querySelector('#app .appbar'),head0=Math.max(0,Math.round(bar0.getBoundingClientRect().bottom));const y0=scrollY;lab.click();await W(800);const d=document.getElementById('dealMapDetail'),act=document.querySelector('#dealMap .yk-map-label.is-active'),bar=document.querySelector('#app .appbar');
            return {y0,y1:Math.round(scrollY),ptop:Math.round(document.getElementById('dealMapPanel').getBoundingClientRect().top),head:head0,open:!d.hidden,sheetTop:Math.round(d.getBoundingClientRect().top),act:act?Math.round(act.getBoundingClientRect().bottom):null};});
          await q.evaluate(()=>{const d=document.getElementById('dealMapDetail');const x=d&&d.querySelector('.why-dismiss,[aria-label="닫기"],button[aria-label*="닫"]');if(x&&!d.hidden)x.click();scrollTo(0,0);}); await q.waitForTimeout(400);
          if(await q.locator('#dealListPill443').isVisible().catch(()=>false)){ await q.locator('#dealListPill443').click(); await q.waitForTimeout(500); b=await look(); if(await q.locator('#dealMapTab').isVisible().catch(()=>false)){ await q.locator('#dealMapTab').click(); await q.waitForTimeout(800); d=await look(); } } }
        else { await q.evaluate(()=>scrollTo(0,99999)); await q.waitForTimeout(300); b=await look(); await q.evaluate(()=>scrollTo(0,0)); }
        await q.evaluate(()=>window.__yk357&&window.__yk357.show('reach',{query:false})); await q.waitForTimeout(500); const f=await look();
        await q.evaluate(()=>window.__yk357&&window.__yk357.show('mine')); await q.waitForTimeout(600); const g=await look();
        res443.push({w,a,b,d,f,g,tap,e:e.slice(0,3)}); await c.close();
      }
      const P=res443.find(r=>r.w===1264),M=res443.find(r=>r.w===390);
      const gP=P&&P.a.on&&P.a.pos==='fixed'&&Math.abs(P.a.top-64)<=2&&P.a.bottom===P.a.vh&&P.a.left>=P.a.vRight&&P.a.vW<=430&&P.a.sw===P.a.iw&&P.a.list!=='none'&&P.a.rt!=='block'
        &&P.b.on&&Math.abs(P.b.top-64)<=2&&P.b.bottom===P.b.vh&&!P.f.on&&P.f.vW>900&&P.g.on&&!P.e.length;
      const gM=M&&M.a.on&&M.a.top>0&&M.a.top<=M.a.vh-360&&M.a.bottom>=M.a.vh-1&&M.a.left===0&&M.a.width===390&&M.a.sw===390&&/^목록으로 보기 · 단지 \d+곳 ›$/.test(M.a.pill||'')&&M.a.head==='none'&&M.a.rt!=='block'
        &&M.b&&!M.b.on&&M.b.list!=='none'&&M.b.head!=='none'&&M.d&&M.d.on&&!M.f.on&&M.g.on&&!M.e.length
        &&M.tap&&!M.tap.err&&M.tap.y0===0&&M.tap.y1>0&&Math.abs(M.tap.ptop-M.tap.head-8)<=2&&M.tap.open&&M.tap.act!=null&&M.tap.act<=M.tap.sheetTop;   /* 단지를 누르면 지도 칸이 머리줄 아래로 올라가고 누른 단지가 시트 위에 보임 */
      ok(gP&&gM, `v443 실거래 지도 화면 가득 실측(합성 실거래 · 가짜 지도) — 1264 지도 ${P&&P.a.left}~${P&&P.a.iw} × ${P&&P.a.top}~${P&&P.a.bottom} 고정 · 390 지도 ${M&&M.a.top}~${M&&M.a.bottom} · 단지 누르면 지도 칸 ${M&&M.tap&&M.tap.ptop}px · 단지 아래 끝 ${M&&M.tap&&M.tap.act} ≤ 시트 ${M&&M.tap&&M.tap.sheetTop} · 「${M&&M.a.pill}」 → 목록 → 지도 · 25개 구면 끔`, JSON.stringify(res443));
    }
    // v444 — 글 목록 그림 카드 실측: 1264 세 칸 · 첫 줄 세 카드 위 끝 같음 · 그림 띠가 카드 폭 가득 · 높이 92 / 390 · 320 아이콘 칸 48 왼쪽 · 핵심 말이 제목 위 · 가로 넘침 없음
    {
      const r444={};
      for(const w of [1264,390,320]){
        const c=await browser.newContext({viewport:{width:w,height:900}});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();let pn=u.pathname==='/'?'/index.html':u.pathname;if(!path.extname(pn))pn+='.html';const file=path.resolve(ROOT,'.'+pn);if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/articles'); await q.evaluate(()=>document.fonts.ready);
        r444[w]=await q.evaluate(()=>{const lis=[...document.querySelectorAll('#cases .list li')];const R=x=>x.getBoundingClientRect();
          const cols=new Set(lis.map(l=>Math.round(R(l).left))).size, tops=lis.slice(0,3).map(l=>Math.round(R(l).top));
          const l0=lis[0],t=l0.querySelector('.c444-thumb'),i=l0.querySelector('.c444-thumb>i'),b=l0.querySelector('.c444-thumb>b'),a=l0.querySelector('a');
          if(!t||!i||!b||!a)return {n:0,cols,tops,liW:0,thW:-1,thH:0,i:[0,0,0],bAbove:false,bLeft:false,icon:'',sw:document.documentElement.scrollWidth,iw:innerWidth,hidden:null};   /* 그림 칸이 없는 판(v443)은 실패로 */
          return {n:document.querySelectorAll('main .list li .c444-thumb').length,cols,tops,liW:Math.round(R(l0).width),thW:Math.round(R(t).width),thH:Math.round(R(t).height),
            i:[Math.round(R(i).left-R(l0).left),Math.round(R(i).width),Math.round(R(i).height)],bAbove:Math.round(R(b).bottom)<=Math.round(R(a).top)+1,bLeft:Math.round(R(b).left)>Math.round(R(i).right),
            icon:getComputedStyle(i).backgroundImage.slice(0,4),sw:document.documentElement.scrollWidth,iw:innerWidth,hidden:t.getAttribute('aria-hidden')};});
        r444[w].e=e.slice(0,2); await c.close();
      }
      const P=r444[1264],M=r444[390],S=r444[320];
      const g=P.n===20&&P.cols===3&&Math.max(...P.tops)-Math.min(...P.tops)<=1&&Math.abs(P.thW-P.liW)<=1&&P.thH===92&&P.icon==='url('&&P.sw===P.iw
        &&[M,S].every(x=>x.n===20&&x.cols===1&&x.i[1]===48&&x.i[2]===48&&x.i[0]<=24&&x.bAbove&&x.bLeft&&x.icon==='url('&&x.sw===x.iw&&x.hidden==='true')&&![P,M,S].some(x=>x.e.length);
      ok(g, `v444 글 목록 그림 카드 실측 — 1264 세 칸 · 첫 줄 위 끝 ${P.tops.join('/')} · 띠 ${P.thW}=${P.liW}×${P.thH} / 390 · 320 아이콘 칸 ${M.i[1]}×${M.i[2]} 왼쪽 · 핵심 말 제목 위 · 넘침 없음`, JSON.stringify(r444));
    }
    // v445 — 비교 탭 「내 예산에 맞는 실거래」 실측(합성 실거래 · 가짜 지도): 390 밝게 · 1264 다크 · 320 밝게
    //   빈 비교함 → 홈 대표 거래와 같은 줄 1~3개 · 알약만 보임(앞말 글자 0) · PC 단추 200 칸 오른쪽 / 휴대폰 단추 줄 폭 · 다크는 카드 바탕이 흰색 아님
    //   첫 줄 담기 → 비교함 1곳 · 첫 단추 눌림 · 줄 그대로 / 3곳 채우면 칸 없음 · 칸을 그릴 때 실거래 조회 0(담은 뒤 그 구 12개월 조회는 v444부터 있던 비교함 동작)
    {
      const r445=[];
      for(const [w,scheme] of [[390,'light'],[1264,'dark'],[320,'light']]){
        const c=await browser.newContext({viewport:{width:w,height:900},isMobile:w<960,hasTouch:w<960,colorScheme:scheme});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        let calls=0;
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){calls++;return route.fulfill({json:{ok:true,items:[0,1,2,3,4].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[21000,22000,23000,30000,90000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:5}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{try{localStorage.removeItem('yk-compare-v1')}catch(x){}Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(600);
        await q.evaluate(()=>{window.yk208Navigate('compare');scrollTo(0,0);}); await q.waitForTimeout(700);
        const before=calls;
        const a=await q.evaluate(()=>{const box=document.querySelector('#cmpBody .cmp445');const want=(window.__ykHeroRows(DEAL.lastPrice)||[]).map(x=>x.name);
          if(!box)return {box:false,want};const R=x=>x.getBoundingClientRect();const lis=[...box.querySelectorAll('li')];
          return {box:true,want,names:lis.map(l=>l.querySelector('.c445-nm').textContent),btn:lis.map(l=>{const b=l.querySelector('.cmp-btn');return b?b.getAttribute('aria-pressed'):'none';}),
            chip:lis.map(l=>{const g=l.querySelector('.c445-gap'),d=g&&g.querySelector('.budget-delta');return [g?getComputedStyle(g).fontSize:'',d?getComputedStyle(d).fontSize:'',d?d.textContent:''];}),
            liW:Math.round(R(lis[0]).width),bW:Math.round(R(lis[0].querySelector('.cmp-btn')).width),bL:Math.round(R(lis[0].querySelector('.cmp-btn')).left),aR:Math.round(R(lis[0].querySelector('.c445-amt')).right),
            bg:getComputedStyle(box).backgroundColor,h3:box.querySelector('h3').textContent,sw:document.documentElement.scrollWidth,iw:innerWidth};});
        const c0=calls-before;   /* 칸을 그릴 때 새 조회 없음(담은 뒤 그 구 12개월 조회는 v444부터 있던 비교함 동작) */
        let b={},d={};
        if(a.box){ await q.locator('#cmpBody .cmp445 li:nth-child(1) .cmp-btn').click(); await q.waitForTimeout(500);
          b=await q.evaluate(()=>({n:cmpLoad().length,picks:document.querySelectorAll('#cmpBody .cmp445 li').length,pressed:[...document.querySelectorAll('#cmpBody .cmp445 .cmp-btn')].map(x=>x.getAttribute('aria-pressed'))}));
          for(let i=0;i<4&&await q.evaluate(()=>cmpLoad().length<CMP_MAX);i++){ const nb=q.locator('#cmpBody .cmp445 .cmp-btn[aria-pressed="false"]').first(); if(!await nb.count())break; await nb.click(); await q.waitForTimeout(400); }
          d=await q.evaluate(()=>({n:cmpLoad().length,box:!!document.querySelector('#cmpBody .cmp445')})); }
        r445.push({w,scheme,a,b,d,calls:c0,e:e.slice(0,2)}); await c.close();
      }
      const g=r445.every(({w,scheme,a,b,d,calls,e})=>a.box&&a.want.length>=1&&a.want.length<=3&&JSON.stringify(a.names)===JSON.stringify(a.want)&&a.h3==='내 예산에 맞는 실거래'&&a.btn.every(x=>x==='false')
        &&a.chip.every(([g0,d0,t])=>g0==='0px'&&d0==='13px'&&/^\d[\d,억천만원 ]*(낮음|같음)$/.test(t))
        &&(w>=960?(a.bW===200&&a.bL>a.aR):(Math.abs(a.bW-a.liW)<=1))&&(scheme==='dark'?a.bg!=='rgb(255, 255, 255)':a.bg==='rgb(255, 255, 255)')&&a.sw===a.iw
        &&b.n===1&&b.picks===a.want.length&&b.pressed[0]==='true'&&b.pressed.slice(1).every(x=>x==='false')
        &&(a.want.length>=3?(d.n===3&&!d.box):true)&&calls===0&&!e.length);
      ok(g, `v445 비교 탭 「내 예산에 맞는 실거래」 실측(합성 실거래) — 빈 비교함에 홈과 같은 ${r445.map(r=>r.a.want&&r.a.want.length).join('/')}줄 · 알약만 · 1264 단추 ${r445[1].a.bW}px 오른쪽 · 다크 카드 ${r445[1].a.bg} · 담으면 줄 유지 · 3곳이면 칸 없음 · 칸 그릴 때 조회 0`, JSON.stringify(r445));
    }
    // v446 — 입력 진행 막대 마디 실측(390 밝게 · 1264 다크 · 320 밝게): 막대 캡처 가운데 줄에서 색 덩어리를 셈
    //   0/5 → 회색 마디 5개 · 2/5 → 앞 2개 파랑 · 나머지 3개 회색 · 대출 없이(2/3) → 마디 3개 중 앞 2개 파랑  (v445: 0/5에 끊김 없는 줄 1개)
    {
      const r446=[];
      for(const [w,scheme] of [[390,'light'],[1264,'dark'],[320,'light']]){
        const c=await browser.newContext({viewport:{width:w,height:844},colorScheme:scheme,deviceScaleFactor:1});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.waitForSelector('#welcomeStart232',{state:'visible'}); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(400);
        const runs=async()=>{const t=q.locator('#entryProgress233 .ep233-track');await q.waitForTimeout(350);
          const b64=(await t.screenshot({animations:'disabled'})).toString('base64');
          return q.evaluate(async b=>{const im=new Image();im.src='data:image/png;base64,'+b;await im.decode();const cv=document.createElement('canvas');cv.width=im.width;cv.height=im.height;const x=cv.getContext('2d');x.drawImage(im,0,0);
            const d=x.getImageData(0,Math.floor(im.height/2),im.width,1).data;const px=[];for(let i=0;i<im.width;i++)px.push([d[i*4],d[i*4+1],d[i*4+2]]);
            const bg=px[0],blue=p=>p[2]>200&&p[0]<120,diff=(p,o)=>Math.abs(p[0]-o[0])+Math.abs(p[1]-o[1])+Math.abs(p[2]-o[2]);
            // 막대 바깥 색은 막대 부모 바탕: 틈은 그 색(마스크로 비침). 마디 = 바탕과 다른 픽셀 덩어리
            let n=document.querySelector('#entryProgress233').parentElement,bgc='';while(n){const v=getComputedStyle(n).backgroundColor;if(v!=='rgba(0, 0, 0, 0)'&&v!=='transparent'){bgc=v;break;}n=n.parentElement;}
            const bgv=(bgc.match(/\d+/g)||[0,0,0]).slice(0,3).map(Number);
            const segs=[];let cur=null;for(const p of px){const on=diff(p,bgv)>12;if(on){if(!cur){cur={len:0,blue:0};segs.push(cur);}cur.len++;if(blue(p))cur.blue++;}else cur=null;}
            return segs.filter(s=>s.len>=4).map(s=>s.blue>s.len/2?'B':'G').join('');},b64);};
        const a0=await runs();
        await q.evaluate(()=>{S.sgg='11590';S.houseStatus='none';syncCta();}); const a2=await runs();
        await q.evaluate(()=>{S.noLoan=true;syncCta();}); const a3=await runs();
        r446.push({w,scheme,a0,a2,a3,e:e.length}); await c.close();
      }
      const g=r446.every(r=>r.a0==='GGGGG'&&r.a2==='BBGGG'&&r.a3==='BBG'&&!r.e);
      ok(g, `v446 입력 진행 막대 마디 실측 — 0/5 ${r446[0].a0} · 2/5 ${r446[0].a2} · 대출 없이 2/3 ${r446[0].a3} (390 밝게 · 1264 다크 · 320 밝게) · 페이지 오류 없음`, JSON.stringify(r446));
    }
    // v447 — PC 첫 화면 머리줄 메뉴 실측: 1264 밝게 · 1264 다크 · 1025 → 세 링크 보임 · 오른쪽 끝 = 「내 집 예산 알아보기」 오른쪽 끝(±2) · 로고와 가운데 높이(±2) · 가로 넘침 없음
    //   입력 화면으로 가면 숨김 · 「처음 화면」으로 돌아오면 다시 보임 · 1024 · 390은 첫 화면에서도 숨김  (v446: 1264 첫 화면 머리줄 오른쪽 빈칸)
    {
      const r447=[];
      for(const [w,scheme] of [[1264,'light'],[1264,'dark'],[1025,'light'],[1024,'light'],[390,'light']]){
        const c=await browser.newContext({viewport:{width:w,height:844},colorScheme:scheme});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.waitForSelector('#welcomeStart232',{state:'visible'}); await q.waitForTimeout(300);
        const m=()=>q.evaluate(()=>{const n=document.getElementById('siteNav447');if(!n)return null;const vis=[...n.querySelectorAll('a')].filter(a=>a.getClientRects().length&&a.getBoundingClientRect().width>0);
          const r=vis.map(a=>a.getBoundingClientRect()),lg=document.getElementById('homeBtn').getBoundingClientRect(),st=document.getElementById('welcomeStart232').getBoundingClientRect();
          return {n:vis.length,names:vis.map(a=>a.textContent+'>'+a.getAttribute('href')).join(','),right:r.length?Math.round(r[r.length-1].right):0,startRight:Math.round(st.right),dy:r.length?Math.round(Math.abs((r[0].top+r[0].bottom)/2-(lg.top+lg.bottom)/2)):0,col:vis[0]?getComputedStyle(vis[0]).color:'',sw:document.documentElement.scrollWidth,iw:innerWidth};});
        const home=await m();
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(400); const entry=await m();
        let back=null;const bk=q.locator('#welcomeBack232, .v232-back, button:has-text("처음 화면")').first();if(await bk.count()&&await bk.isVisible()){await bk.click();await q.waitForTimeout(400);back=await m();}
        r447.push({w,scheme,home,entry:entry&&entry.n,back:back&&back.n,e:e.length}); await c.close();
      }
      const pc=r=>r.w>=1025;
      const bad=r447.filter(r=>!r.home||r.e||r.entry!==0||(pc(r)?!(r.home.n===3&&r.home.names==='계산 방법>/guide,글 목록>/articles,소개·문의>/about'&&Math.abs(r.home.right-r.home.startRight)<=2&&r.home.dy<=2&&r.home.sw<=r.home.iw&&r.back===3&&(r.scheme==='dark'||r.home.col==='rgb(70, 82, 98)')):r.home.n!==0));
      ok(!bad.length, `v447 PC 첫 화면 머리줄 메뉴 실측 — 1264 · 1025 첫 화면 세 링크(오른쪽 끝 ${r447[0].home&&r447[0].home.right} = 시작 단추 ${r447[0].home&&r447[0].home.startRight}) · 입력 화면 숨김 · 처음 화면으로 오면 다시 보임 · 1024 · 390 숨김 · 다크 · 오류 없음`, JSON.stringify(r447));
    }
    // v448 — 결과 화면 등장 연출 실측(390 · 1264 · 390 움직임 줄이기): 매 프레임 예상 집값 글자 기록 → 「—」 또는 최종 금액뿐(중간 금액 0)
    //   연출 중 숫자 · 둘째 카드 투명도가 0에서 1로 · 1.1초 뒤 연출 끝 · 움직임 줄이기면 연출 없음 · 조건 바꿔 집값이 달라지면 다시 · 누르면 바로 끝 · 탭을 오가면 연출 없음  (v447: 연출 없음)
    {
      const r448=[];
      for(const [w,rm] of [[390,'no-preference'],[1264,'no-preference'],[390,'reduce']]){
        const c=await browser.newContext({viewport:{width:w,height:844},reducedMotion:rm});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.waitForTimeout(300);
        await q.evaluate(()=>{window.__rv=[];Object.assign(S,{cash:30000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});const t0=performance.now();showResult(false);
          (function tick(){const p=document.getElementById('easyPrice'),mp=p,cards=[...document.getElementById('viewAnswer').children].filter(x=>x.tagName!=='HEADER'&&x.getClientRects().length);
            window.__rv.push({txt:p?p.textContent:'',on:document.getElementById('viewAnswer').classList.contains('rv448-on'),op:mp?+getComputedStyle(mp).opacity:1,c2:cards[1]?+getComputedStyle(cards[1]).opacity:1});if(performance.now()-t0<1100)requestAnimationFrame(tick);})();});
        await q.waitForTimeout(1250);
        const log=await q.evaluate(()=>window.__rv), fin=await q.evaluate(()=>document.getElementById('easyPrice').textContent), endOn=await q.evaluate(()=>document.getElementById('viewAnswer').classList.contains('rv448-on'));
        const texts=[...new Set(log.map(l=>l.txt))].filter(t=>t!==fin&&t!=='—');
        const a={w,rm,frames:log.length,others:texts,on:log.filter(l=>l.on).length,minOp:Math.min(...log.map(l=>l.op)),minC2:Math.min(...log.map(l=>l.c2)),endOn,e:e.length};
        if(rm==='no-preference'){
          await q.evaluate(()=>{S.cash=25000;S.lockedPrice=null;showResult(true);}); await q.waitForTimeout(80); a.again=await q.evaluate(()=>document.getElementById('viewAnswer').classList.contains('rv448-on'));
          await q.mouse.click(5,400); a.afterTap=await q.evaluate(()=>document.getElementById('viewAnswer').classList.contains('rv448-on'));
          await q.evaluate(()=>window.yk208Navigate('deals')); await q.waitForTimeout(200); await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(80); a.tabBack=await q.evaluate(()=>document.getElementById('viewAnswer').classList.contains('rv448-on'));
        }
        r448.push(a); await c.close();
      }
      const bad=r448.filter(r=>r.e||r.others.length||r.endOn||(r.rm==='reduce'?(r.on!==0||r.minOp<1||r.minC2<1):!(r.on>=10&&r.minOp<0.2&&r.minC2<0.2&&r.again===true&&r.afterTap===false&&r.tabBack===false)));
      ok(!bad.length, `v448 결과 화면 등장 연출 실측 — 매 프레임 집값 글자는 「—」 · 최종 금액뿐(중간 금액 ${r448.map(r=>r.others.length).join('/')}개) · 연출 ${r448[0].on}프레임 · 1.25초 뒤 끝 · 움직임 줄이기 연출 0 · 집값 바뀌면 다시 · 누르면 끝 · 탭 오가면 없음`, JSON.stringify(r448));
    }
    // v449 — 차트 톤 개편 실측(390 밝게 · 1264 밝게 · 390 다크 · 390 움직임 줄이기, 합성 실거래 — 달마다 건수 · 금액이 다름):
    //   거래가 흐름을 열면 말풍선 글자 = 위 큰 글자(월 · 중간값) · 말풍선이 차트 칸 안 · 거래 건수 막대 수 = 거래 있는 달 수 · 강조 막대 = 고른 달
    //   최고/최저 = 월 중간값 최대/최소 · 왼쪽 화살표 8번 → 말풍선 · 강조 막대가 따라감 · 선 굵기 4 · 자금 막대 20px · 미니 분포 막대 = 공용 그러데이션
    //   화면에 들어오면 미니 분포 막대가 솟음(움직임 줄이기면 없음) · 누르면 끝 · 페이지 오류 없음  (v448: 말풍선 · 막대 없음)
    {
      const r449=[];
      const base=[33000,34000,33500,35000,36500,36000,38000,39500,41000,40000,42500,41500,43000,44500,43500,45000,47000,46000,48500,47500,49000,48000,50500,49500];
      for(const [w,scheme,rm] of [[390,'light','no-preference'],[1264,'light','no-preference'],[390,'dark','no-preference'],[390,'light','reduce']]){
        const c=await browser.newContext({viewport:{width:w,height:844},colorScheme:scheme,reducedMotion:rm});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const ymd=+u.searchParams.get('ymd'),y=Math.floor(ymd/100),m=ymd%100,i=(((y-2024)*12+m)%24+24)%24,n=[1,2,0,3,1,2,1,0,2,3,1,2,2,1,0,1,3,2,1,2,1,1,2,1][i],items=[];
            for(let k=0;k<n;k++)items.push({name:'합성단지',dong:'합성동',jibun:'1',areaM2:84,amountMan:base[i]+k*600-300,buildYear:2012,floor:3+k*4,y,m,d:5+k*9});
            items.push({name:'다른단지',dong:'합성동',jibun:'9',areaM2:59,amountMan:30000,buildYear:2015,floor:5,y,m,d:3});
            return route.fulfill({json:{ok:true,items,total:items.length}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.waitForTimeout(300);
        await q.evaluate(()=>{window.__rise449=0;new MutationObserver(ms=>{for(const x of ms)if(x.target.classList&&x.target.classList.contains('v449-rise'))window.__rise449++;}).observe(document.body,{subtree:true,attributes:true,attributeFilter:['class']});
          Object.assign(S,{cash:30000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(600);
        const a={w,scheme,rm};
        a.fbar=await q.evaluate(()=>{const b=document.querySelector('#fundingOverview .flow358 .f-bar');return b?Math.round(b.getBoundingClientRect().height):0;});
        await q.evaluate(()=>{const m=document.getElementById('mini363');if(m)m.scrollIntoView({block:'center'});}); await q.waitForTimeout(120);
        a.rise=await q.evaluate(()=>window.__rise449>0);
        a.miniFill=await q.evaluate(()=>{const r=document.querySelector('#mini363 svg rect[data-seg380="mu"]');return r?getComputedStyle(r).fill:'';});
        await q.mouse.click(5,5); a.riseAfterTap=await q.evaluate(()=>!!document.querySelector('.v449-rise'));
        await q.evaluate(()=>{const host=document.createElement('div');host.id='tr449';host.className='costbox dealbox open';host.innerHTML=trendBlockHtml({lawd:'11590',name:'합성단지',dong:'합성동',areaM2:84});document.getElementById('viewAnswer').prepend(host);});
        await q.locator('#tr449 [data-trend-open]').click(); await q.waitForSelector('#tr449 .tr-plot',{timeout:8000}).catch(()=>{}); await q.waitForTimeout(150);
        a.draw=await q.evaluate(()=>{const s=document.querySelector('#tr449 .tr-svg');return !!s&&s.classList.contains('v449-draw');});
        await q.waitForTimeout(1200);
        const m=()=>q.evaluate(()=>{const box=document.getElementById('tr449'),plot=box.querySelector('.tr-plot'),tip=box.querySelector('.tr-tip449');if(!plot||!tip)return null;
          const key=box.querySelector('.trend').getAttribute('data-trend-key'),st=TREND.view.get(key),snap=TREND.snap.get(key),series=trendSeries(trendMonthsFor(key,st.span),snap,st.area);
          const meds=series.rows.filter(r=>r.median!=null).map(r=>r.median),p=plot.getBoundingClientRect(),t=tip.getBoundingClientRect(),hd=box.querySelector('.tr-headline');
          const on=[...box.querySelectorAll('.tr-vol449.on')].map(v=>+v.getAttribute('data-i')),mm=[...box.querySelectorAll('.tr-mm449')].map(s=>({c:s.className,t:s.textContent,h:s.hidden}));
          return {tip:tip.textContent,head:hd.querySelector('p').firstChild.textContent.trim()+' · '+hd.querySelector('strong').textContent+hd.querySelector('small').textContent.replace('거래 ',''),
            inside:t.left>=p.left-1&&t.right<=p.right+1,vols:box.querySelectorAll('.tr-vol449').length,months:series.rows.filter(r=>r.deals.length).length,sel:st.sel==null?trendDefaultSel(series):st.sel,on,
            hi:trendWon(Math.max(...meds)).replace(/원$/,''),lo:trendWon(Math.min(...meds)).replace(/원$/,''),mm,
            line:getComputedStyle(box.querySelector('.tr-line')).strokeWidth,legend:/월 거래 건수/.test(box.querySelector('.tr-legend').textContent)};});
        a.t0=await m();
        await q.locator('#tr449 [data-trend-plot]').focus(); for(let k=0;k<8;k++)await q.keyboard.press('ArrowLeft'); await q.waitForTimeout(150);
        a.t1=await m(); a.e=e.length; r449.push(a); await c.close();
      }
      const tOk=t=>t&&t.tip===t.head&&t.inside&&t.vols===t.months&&t.vols>0&&t.on.length===1&&t.on[0]===t.sel&&t.line==='4px'&&t.legend
        &&t.mm.some(x=>/hi/.test(x.c)&&x.t==='최고 '+t.hi)&&t.mm.some(x=>/lo/.test(x.c)&&x.t==='최저 '+t.lo);
      const bad=r449.filter(r=>r.e||r.fbar!==20||!/v449-bar/.test(r.miniFill)||r.riseAfterTap||!tOk(r.t0)||!tOk(r.t1)||r.t1.sel!==r.t0.sel-8||(r.rm==='reduce'?(r.rise||r.draw):!(r.rise&&r.draw)));
      ok(!bad.length, `v449 차트 톤 개편 실측(합성 실거래) — 말풍선 「${r449[0].t1&&r449[0].t1.tip}」 = 위 큰 글자 · 칸 안 · 거래 건수 막대 ${r449[0].t0&&r449[0].t0.vols}개 = 거래 있는 달 · 고른 달 강조 · 최고/최저 · 화살표로 따라감 · 선 4 · 자금 막대 20px · 미니 분포 그러데이션 · 솟음/펼침(움직임 줄이기 없음) · 누르면 끝 · 390/1264/다크 오류 없음`, JSON.stringify(r449));
    }
    // v450 — 정갈한 화면 실측(390 밝게 · 1264 밝게 · 390 다크, 합성 실거래 · 비교함 1곳): 보이는 금액 칩 면 없음(투명) ·
    //   서울 25개 구 보기 · 비교함에 담기 · 네이버 · 지역 변경 = 흰 바탕(다크는 어두운 면) + 선 1px · 담김 = #F4F7FF(다크는 어두운 파랑) · 안쪽 테 없음 ·
    //   비교 탭으로 가면 제목에 초점이 가도 테두리 없음 · 칩 글자 대비 4.5 이상 · 페이지 오류 없음  (v449: 칩 면 #EDF2FF · 단추 #E6EBF3 · 담김 2px 테 · 제목 검은 테)
    {
      const r450=[];
      const lum=c=>{const m=String(c).match(/[\d.]+/g)||[0,0,0];const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(+m[0])+0.7152*f(+m[1])+0.0722*f(+m[2]);};
      const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
      for(const [w,scheme] of [[390,'light'],[1264,'light'],[390,'dark']]){
        const c=await browser.newContext({viewport:{width:w,height:844},colorScheme:scheme});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price')return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'합성단지'+i,dong:'합성동',jibun:String(i),areaM2:84,amountMan:36000+i*1000,buildYear:2010,floor:5,y:2026,m:11,d:1+i})),total:4}});
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await q.waitForTimeout(300);
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);cmpStore([{name:'합성단지3',dong:'합성동',lawd:'11590',areaM2:84,amountMan:39000,y:2026,m:11,d:3}].map(cmpSnap));cmpSync();});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(900);
        const m=()=>q.evaluate(()=>{const vis=s=>[...document.querySelectorAll(s)].filter(x=>x.getClientRects().length);
          const bgOf=x=>{let n=x;while(n){const b=getComputedStyle(n).backgroundColor;if(b!=='rgba(0, 0, 0, 0)'&&!/, 0\)$/.test(b))return b;n=n.parentElement;}return 'rgb(255, 255, 255)';};
          return {chips:vis('.budget-delta,.cmp-pill,li strong.is-within').map(x=>({bg:getComputedStyle(x).backgroundColor,col:getComputedStyle(x).color,under:bgOf(x.parentElement)})),
            btns:vis('#reachGo408,.cmp-btn:not([aria-pressed="true"]),.cmp-naver,.dd-region').map(x=>{const s=getComputedStyle(x);return {id:x.id||x.className,bg:s.backgroundColor,bw:s.borderTopWidth,bs:s.boxShadow};}),
            on:vis('.cmp-btn[aria-pressed="true"]').map(x=>{const s=getComputedStyle(x);return {bg:s.backgroundColor,bs:s.boxShadow,bw:s.borderTopWidth};})};});
        const home=await m();
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(900); const map=await m();
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(900); const cmp=await m();
        const title=await q.evaluate(()=>{const t=document.getElementById('cmpTitle');return {active:document.activeElement===t,outline:getComputedStyle(t).outlineStyle};});
        r450.push({w,scheme,home,map,cmp,title,e:e.length}); await c.close();
      }
      const all=r=>[r.home,r.map,r.cmp];
      const bad=r450.filter(r=>{const light=r.scheme==='light';const chips=all(r).flatMap(x=>x.chips),btns=all(r).flatMap(x=>x.btns),on=all(r).flatMap(x=>x.on);
        return r.e||!chips.length||!btns.length||!on.length||chips.some(c=>c.bg!=='rgba(0, 0, 0, 0)'||cr(c.col,c.under)<4.5)
          ||btns.some(b=>b.bw!=='1px'||b.bs!=='none'||(light?b.bg!=='rgb(255, 255, 255)':lum(b.bg)>0.1))
          ||on.some(o=>o.bs!=='none'||o.bw!=='1px'||(light?o.bg!=='rgb(244, 247, 255)':lum(o.bg)>0.1))||!r.title.active||r.title.outline!=='none';});
      ok(!bad.length, `v450 정갈한 화면 실측(합성 실거래) — 금액 칩 ${r450[0].home.chips.length+r450[0].map.chips.length+r450[0].cmp.chips.length}개 면 없음 · 대비 4.5+ · 단추 ${r450[0].home.btns.length+r450[0].map.btns.length+r450[0].cmp.btns.length}개 흰 바탕 + 1px 선 · 담김 옅은 면 · 비교 탭 제목 초점 테두리 없음 · 390/1264/다크 오류 없음`, JSON.stringify(r450).slice(0,3000));
    }
    // v451 — 겹침 정리 실측(합성 실거래 · 가짜 지도): ① 390×695 · 390×844 밝게 · 390×695 다크 — 아래 탭 배경 불투명(알파 1)
    //   ② 지도 보기로 들어오면 스크롤 없이 지도 칸 위 = 머리줄 아래 8(±4) · 지도 칸 아래 = 화면 끝(±2) · 가격 범위 칸은 지도 칸 아래쪽 절반 ·
    //      「비교표 보기」는 지도 칸 위 20px 안 · 단지/동네 시세 전환과 안 겹침 · 가로 넘침 없음 / ③ 입력 끝(소득 칸 Enter) → 계산하기 초점 · 테두리 없음 → Tab으로 다시 오면 테두리 solid
    {
      const r451=[];
      for(const [H,dark] of [[695,false],[844,false],[695,true]]){
        const c=await browser.newContext({viewport:{width:390,height:H},isMobile:true,hasTouch:true,colorScheme:dark?'dark':'light',reducedMotion:'reduce'});const q=await c.newPage();const er=[];q.on('pageerror',e=>er.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const l=u.searchParams.get('lawd')||'';return route.fulfill({json:{ok:true,items:Array.from({length:24},(_,i)=>({name:'검증'+l.slice(-3)+'단지'+(i%8),dong:['금호동2가','옥수동','행당동'][i%3],jibun:String(100+i%8),areaM2:[59,84,74][i%3],amountMan:150000+((i*37)%12)*6000,buildYear:2010,floor:5,y:2026,m:11,d:1+(i%27)})),total:24}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:160000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);
          cmpStore([{name:'검증200단지1',dong:'옥수동',lawd:'11200',areaM2:59,amountMan:235100,y:2026,m:11,d:3}].map(cmpSnap));if(typeof cmpSync==='function')cmpSync();});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
        const ov451=await q.evaluate(()=>{const e=document.querySelector('#savedHomes233 li strong.is-over');if(!e||!e.getClientRects().length)return null;const c=getComputedStyle(e);return {bg:c.backgroundColor,pl:c.paddingLeft,col:c.color};});
        const m=await q.evaluate(async()=>{const wait=ms=>new Promise(r=>setTimeout(r,ms));window.yk208Navigate('map');await wait(900);const mt=document.getElementById('dealMapTab');if(mt&&mt.getClientRects().length)mt.click();await wait(900);
          const R=e=>e?e.getBoundingClientRect():null;const nav=document.getElementById('v208Nav');const bg=getComputedStyle(nav).backgroundColor;const a=bg.startsWith('rgba')?+bg.split(',')[3].replace(')',''):1;
          const hb=R(document.querySelector('#app .appbar')).bottom,p=R(document.getElementById('dealMapPanel')),d=R(document.querySelector('#dealMapPanel .v443-dock')),t=R(document.querySelector('#dealMapPanel>.cmp-map-toolbar')),l=R(document.getElementById('dealMapLayer'));
          const ov=(x,y)=>x&&y&&x.left<y.right&&y.left<x.right&&x.top<y.bottom&&y.top<x.bottom;
          return {alpha:a,hb:Math.round(hb),pt:Math.round(p.top),pb:Math.round(p.bottom),h:innerHeight,dt:Math.round(d.top),tt:t?Math.round(t.top):-1,tov:ov(t,l),sw:document.documentElement.scrollWidth};});
        m.ov=ov451;m.ok=!!ov451&&ov451.bg==='rgba(0, 0, 0, 0)'&&ov451.pl==='0px'&&m.alpha===1&&Math.abs(m.pt-m.hb-8)<=4&&Math.abs(m.pb-m.h)<=2&&m.dt>=m.pt+(m.pb-m.pt)/2&&m.tt>=m.pt&&m.tt<=m.pt+20&&!m.tov&&m.sw<=390&&!er.length;m.H=H;m.dark=dark;m.er=er;r451.push(m);
        await c.close();
      }
      ok(r451.every(m=>m.ok), 'v451 아래 탭 불투명 · 휴대폰 지도 칸 = 머리줄 아래 ~ 화면 끝(들어오면 올림) · 가격 범위 칸 아래쪽 · 비교표 보기 지도 위 오른쪽(겹침 없음) · 담아 둔 집 높음 칩 면 없음 — 390×695 · 390×844 · 다크(합성 실거래 · 가짜 지도)', JSON.stringify(r451));
      const c2=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const p2=await c2.newPage();
      await p2.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await p2.goto('http://yeongkkeul.test/'); await p2.evaluate(()=>document.fonts.ready);
      await p2.locator('#welcomeStart232').click();
      await p2.getByRole('button',{name:'매수 지역'}).first().click(); await p2.getByRole('button',{name:'서울',exact:true}).first().click();
      await p2.locator('.pick330 [data-pick="11440"]').click(); await p2.locator('#qClose').click(); await p2.waitForTimeout(700);
      await p2.locator('#houseSeg [data-house="none"]').click(); await p2.waitForTimeout(800);
      await p2.keyboard.type('20000'); await p2.keyboard.press('Enter'); await p2.waitForTimeout(200);
      await p2.keyboard.type('7000'); await p2.keyboard.press('Enter'); await p2.waitForTimeout(700);
      await p2.locator('#debtNone').click(); await p2.waitForTimeout(800);
      await p2.locator('#main-income').focus(); await p2.keyboard.press('Backspace'); await p2.keyboard.type('0'); await p2.keyboard.press('Enter'); await p2.waitForTimeout(500);
      const o1=await p2.evaluate(()=>({f:document.activeElement&&document.activeElement.id,o:getComputedStyle(document.getElementById('ctaBtn')).outlineStyle}));
      await p2.keyboard.press('Shift+Tab'); await p2.keyboard.press('Tab'); await p2.waitForTimeout(100);
      const o2=await p2.evaluate(()=>({f:document.activeElement&&document.activeElement.id,o:getComputedStyle(document.getElementById('ctaBtn')).outlineStyle}));
      ok(o1.f==='ctaBtn'&&o1.o==='none'&&o2.f==='ctaBtn'&&o2.o==='solid', 'v451 입력 끝 → 계산하기 초점은 테두리 없음(두 겹으로 안 보임) · Tab으로 오면 테두리 그대로', JSON.stringify([o1,o2]));
      await c2.close();
    }
    // v453 — 홈 현금 줄 실측(320 · 390 밝게 · 390 다크 · 1264): 현금 줄 = 단추 · 꺾쇠 보임 · 현금 · 대출 · 집값 · 부대비용 금액 오른쪽 끝 같음 · 가로 넘침 없음 ·
    //   누르면 결과가 닫히고(내 조건) #main-cash 초점 · 칸이 머리줄 아래 ~ 아래 탭 위에 보임
    {
      const r453=[];
      for(const [W,dark] of [[320,false],[390,false],[390,true],[1264,false]]){
        const c=await browser.newContext({viewport:{width:W,height:W<960?844:900},isMobile:W<960,hasTouch:W<960,colorScheme:dark?'dark':'light',reducedMotion:'reduce'});const q=await c.newPage();const er=[];q.on('pageerror',e=>er.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:160000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForTimeout(700);
        const m=await q.evaluate(()=>{const g=s=>document.querySelector('#flow358 '+s);const cash=g('.f-cash');const a=getComputedStyle(cash.querySelector('.f-v'),'::after');
          return {tag:cash.tagName,chev:a.content==='""'&&a.borderRightWidth==='2px'&&a.display!=='none',rights:['.f-cash','.f-loan','.f-price','.f-cost'].map(s=>Math.round(g(s+' .f-v').getBoundingClientRect().right)),sw:document.documentElement.scrollWidth,vw:innerWidth};});
        await q.locator('#flow358 .f-cash').click(); await q.waitForTimeout(500);
        const a=await q.evaluate(()=>{const c=document.getElementById('main-cash');const r=c.getBoundingClientRect();const nav=document.getElementById('v208Nav');const nt=nav&&nav.getClientRects().length?nav.getBoundingClientRect().top:innerHeight;const hb=document.querySelector('#app .appbar').getBoundingClientRect().bottom;
          return {focus:document.activeElement&&document.activeElement.id,res:document.getElementById('result').hidden,top:Math.round(r.top),bottom:Math.round(r.bottom),hb:Math.round(hb),nt:Math.round(nt)};});
        m.a=a;m.W=W;m.dark=dark;m.er=er;
        m.ok=m.tag==='BUTTON'&&m.chev&&Math.max(...m.rights)-Math.min(...m.rights)<=1&&m.sw<=m.vw&&a.focus==='main-cash'&&a.res&&a.top>=a.hb&&(W>=960||a.bottom<=a.nt)&&!er.length;
        r453.push(m); await c.close();
      }
      ok(r453.every(m=>m.ok), 'v453 홈 현금 줄 단추 · 꺾쇠 · 네 줄 금액 오른쪽 끝 같음 · 누르면 내 조건 현금 칸 초점(보이는 자리) — 320 · 390 · 다크 · 1264', JSON.stringify(r453));
    }
    // v454 — 읽기 다듬기 실측(합성 실거래 · 비교함 2곳 · 준공연도/세대수 없음): 390 밝게 · 320 밝게 · 390 다크 —
    //   ① 사면 줄 글자 = dealAfford 문장(그대로) · 세 칸 · 390은 세 칸 같은 줄 · 값 16px · 이름표 #5F6B7D(다크 제외) · 가로 넘침 없음
    //   ② 홈 · 실거래 · 비교에서 보이는 글자 13px 미만 = 담아 둔 집 번호 동그라미뿐 · 대표 거래 보조 줄 14px / ③ 비교표 「준공연도」 「세대수」 줄 숨김 · 「전용면적」 줄 보임
    {
      const r454=[];
      for(const [W,dark] of [[390,false],[320,false],[390,true]]){
        const c=await browser.newContext({viewport:{width:W,height:844},isMobile:true,hasTouch:true,colorScheme:dark?'dark':'light',reducedMotion:'reduce'});const q=await c.newPage();const er=[];q.on('pageerror',e=>er.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){const ymd=+u.searchParams.get('ymd');const m=ymd%100;return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5,6,7].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:[59,84,84,74,59,84,114,84][i],amountMan:[31000,36000,38000,39500,42000,45000,52000,35000][i]+(m%3)*300,buildYear:2010+i,floor:5+i,y:Math.floor(ymd/100),m,d:1+i})),total:8}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({status:404,json:{}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:8000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(900);
        await q.evaluate(()=>{cmpStore([{name:'검증단지3',dong:'검증동',lawd:'11590',areaM2:74,amountMan:39500,y:2026,m:11,d:3},{name:'검증단지1',dong:'검증동',lawd:'11590',areaM2:84,amountMan:36000,y:2026,m:11,d:2}].map(cmpSnap));if(typeof cmpSync==='function')cmpSync();});
        await q.waitForTimeout(600);
        const small=()=>q.evaluate(()=>{const out=[];const w=document.createTreeWalker(document.getElementById('app'),NodeFilter.SHOW_TEXT);let n;while(n=w.nextNode()){if(!n.textContent.trim())continue;const e=n.parentElement;if(!e.getClientRects().length)continue;const b=e.getBoundingClientRect();if(b.width<2||b.height<2)continue;const cs=getComputedStyle(e);if(cs.visibility==='hidden'||+cs.opacity===0||cs.clipPath.startsWith('inset(50%')||cs.clip==='rect(0px, 0px, 0px, 0px)')continue;const fs=parseFloat(cs.fontSize);if(fs>0&&fs<13&&!e.closest('.sh233-number,svg,.sr-only,#reportCard,#cmpReportCard'))out.push(fs+':'+n.textContent.trim().slice(0,10));}return out;});
        const m=await q.evaluate(()=>{const f=document.getElementById('heroFit408'),rows=window.__ykHeroRows(DEAL.lastPrice),x=rows[0],a=x?dealAfford(x.amountMan,x.lawd):null;
          const bal=a?(a.gap>0?'현금 '+formatWon(a.gap*10000)+' 부족':a.gap<0?'현금 '+formatWon(-a.gap*10000)+' 여유':'추가 현금 0원'):'';
          const want=a?(x.name+' 거래가로 사면 필요한 현금 '+formatWon(a.C*10000)+' · '+bal+' · 월 '+formatWon(a.M*10000)):'';
          const cells=[...f.querySelectorAll('.v454-cell')];const tops=cells.map(c=>Math.round(c.getBoundingClientRect().top));
          const sub=document.querySelector('#heroDeals .hd-sub');
          return {text:f.textContent.replace(/\s+/g,' ').trim()===want.replace(/\s+/g,' ').trim(),fit:f.classList.contains('v454-fit'),cells:cells.length,nw:f.querySelectorAll('.nw416').length,oneRow:new Set(tops).size===1,
            val:cells.map(c=>getComputedStyle(c.querySelector('strong')).fontSize),lab:cells.map(c=>getComputedStyle(c.querySelector('i')).color),sub:sub?getComputedStyle(sub).fontSize:'-',sw:document.documentElement.scrollWidth};});
        m.smallHome=await small();
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(900); m.smallMap=await small();
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(900); m.smallCmp=await small();
        m.rows=await q.evaluate(()=>{const vis=t=>{const k=[...document.querySelectorAll('#cmpBody tr.cmp-k')].find(r=>r.textContent.includes(t));return k?!!k.getClientRects().length&&!!k.nextElementSibling.getClientRects().length:null;};return {y:vis('준공연도'),u:vis('세대수'),a:vis('전용면적')};});
        m.W=W;m.dark=dark;m.er=er;
        m.ok=m.text&&m.fit&&m.cells===3&&m.nw===3&&(W<360||m.oneRow)&&m.val.every(v=>v==='16px')&&(dark||m.lab.every(v=>v==='rgb(95, 107, 125)'))&&m.sub==='14px'&&m.sw<=W&&!m.smallHome.length&&!m.smallMap.length&&!m.smallCmp.length&&m.rows.y===false&&m.rows.u===false&&m.rows.a===true&&!er.length;
        r454.push(m); await c.close();
      }
      ok(r454.every(m=>m.ok), 'v454 읽기 다듬기 — 사면 줄 글자 그대로 · 세 칸(390 한 줄) · 값 16px · 이름표 #5F6B7D · 13px 미만 글자 없음(홈 · 실거래 · 비교) · 대표 거래 보조 줄 14px · 비교표 미확인 줄 숨김 · 넘침 없음 — 390 · 320 · 다크(합성 실거래)', JSON.stringify(r454));
    }
    // v436 — 입력 화면 진행 막대 실측(390 · 1264 다크 · 390 밝음, 2/5 입력): 다크 트랙은 바탕보다 밝고 대비 1.15 이상 · 채움은 트랙과 3 이상 · 바탕과 3 이상 / 밝은 모드는 원래 색
    //   (v435: 다크 트랙 #0B0F14 — 바탕 #13171C보다 어두워 대비 1.07 → 0%일 때 막대가 안 보임)
    {
      const lum=c=>{const m=String(c).match(/[\d.]+/g);const f=x=>{x/=255;return x<=0.04045?x/12.92:Math.pow((x+0.055)/1.055,2.4);};return 0.2126*f(+m[0])+0.7152*f(+m[1])+0.0722*f(+m[2]);};
      const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
      const res=[];
      for(const [w,scheme] of [[390,'dark'],[1264,'dark'],[390,'light']]){
        const c=await browser.newContext({viewport:{width:w,height:844},colorScheme:scheme});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.waitForSelector('#welcomeStart232',{state:'visible'}); await q.locator('#welcomeStart232').click(); await q.waitForTimeout(400);
        await q.evaluate(()=>{S.sgg='11590';S.houseStatus='none';if(typeof syncCta==='function')syncCta();}); await q.waitForTimeout(300);
        const m=await q.evaluate(()=>{const t=document.querySelector('#entryProgress233 .ep233-track'),i=t&&t.querySelector('i');if(!t||!t.getClientRects().length)return null;
          let n=t.parentElement,bg='';while(n){const v=getComputedStyle(n).backgroundColor;if(v!=='rgba(0, 0, 0, 0)'&&v!=='transparent'){bg=v;break;}n=n.parentElement;}
          return {track:getComputedStyle(t).backgroundColor,fill:getComputedStyle(i).backgroundColor,bg,fw:Math.round(i.getBoundingClientRect().width),tw:Math.round(t.getBoundingClientRect().width),h:Math.round(t.getBoundingClientRect().height)};});
        if(m){m.tb=+cr(m.track,m.bg).toFixed(2);m.ft=+cr(m.fill,m.track).toFixed(2);m.fb=+cr(m.fill,m.bg).toFixed(2);m.lighter=lum(m.track)>lum(m.bg);}
        res.push({w,scheme,m,e:e.length}); await c.close();
      }
      const bad=res.filter(r=>!r.m||r.e||r.m.h!==4||Math.abs(r.m.fw-r.m.tw*0.4)>2||(r.scheme==='dark'?!(r.m.lighter&&r.m.tb>=1.15&&r.m.ft>=3&&r.m.fb>=3):!(r.m.track==='rgb(225, 229, 235)'&&r.m.fill==='rgb(36, 88, 255)')));
      ok(!bad.length, `v436 입력 진행 막대 실측 — 다크 트랙 바탕보다 밝게(대비 ${res[0].m&&res[0].m.tb}) · 채움/트랙 ${res[0].m&&res[0].m.ft} · 채움/바탕 ${res[0].m&&res[0].m.fb} · 밝은 모드 원래 색 · 2/5 = 40%`, JSON.stringify(res));
    }
    // v437 — 지도 단지 시트 지키기 실측(가짜 지도 · 합성 실거래 390): 시트를 연 뒤 ① 주변 지역(합성 108건)을 불러와 다시 그려도 시트 그대로 · 같은 단지 말풍선이 다시 고른 상태
    //   ② 목록 필터가 바뀌어도 그 단지가 남으면 그대로 · ③ 필터로 그 단지가 빠지면 닫힘 · ④ ±% 단추(처음 범위)는 지금처럼 닫힘  (v436: ①에서 닫힘)
    {
      const c=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname==='/api/apt-price'){const base=u.searchParams.get('lawd')==='11590'?0:100;return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5].map(i=>({name:'검증단지'+(base+i),dong:'검증동',jibun:String(i+1),areaM2:84,amountMan:[21000,22000,23000,24000,25000,26000][i],buildYear:[2024,2023,2010,2009,2008,2007][i],floor:5,y:2026,m:11,d:1+i})),total:6}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
      await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(400);
      if(await q.locator('#dealMapTab').isVisible().catch(()=>false)) await q.locator('#dealMapTab').click();
      await q.waitForFunction(()=>window.__fakeMap&&document.querySelectorAll('#dealMap .yk-map-label').length>=4,null,{timeout:8000}).catch(()=>{}); await q.waitForTimeout(400);
      const r=await q.evaluate(async()=>{const wait=ms=>new Promise(res=>setTimeout(res,ms)),m=window.__fakeMap,det=document.getElementById('dealMapDetail');if(!m)return {err:'no map'};
        const open=()=>{const h=det.querySelector('.yk-sheet-head h3');return !det.hidden&&h?h.textContent.trim():'';};const act=()=>{const a=document.querySelector('#dealMap .yk-map-label.is-active');return a&&a.__ykDeal?a.__ykDeal.name:'';};
        const key=n=>{const d=DEAL.items.find(x=>x.name===n);return d?dealSameKey(d):'';};
        m.zoom=17;m._idle();await wait(300);window.__ykMap.focusKey(key('검증단지1'));await wait(400);const o={s0:open(),a0:act()};
        await window.__ykMapExplore({s:37.47,w:126.90,n:37.53,e:127.00});await wait(900);o.extra=(DEAL.mapExtra||[]).length;o.s1=open();o.a1=act();
        DEAL.onlyNew=true;DEAL.newYears=5;paintDeals(DEAL.lastPrice);await wait(900);o.s2=open();o.a2=act();
        DEAL.newYears=2;paintDeals(DEAL.lastPrice);await wait(900);o.s3=open();
        DEAL.onlyNew=false;paintDeals(DEAL.lastPrice);await wait(900);window.__ykMap.focusKey(key('검증단지1'));await wait(400);o.s4a=open();window.__ykMap.setRange(30,true);await wait(900);o.s4=open();
        return o;});
      await c.close();
      const g=r&&!r.err&&r.s0==='검증단지1'&&r.a0==='검증단지1'&&r.extra>0&&r.s1==='검증단지1'&&r.a1==='검증단지1'&&r.s2==='검증단지1'&&r.a2==='검증단지1'&&r.s3===''&&r.s4a==='검증단지1'&&r.s4===''&&!e.length;
      ok(g, `v437 지도 단지 시트 지키기 실측 — 주변 지역(${r&&r.extra}건) 불러와 다시 그려도 시트 · 고른 말풍선 그대로 · 필터 바뀌어도 남으면 그대로 · 빠지면 닫힘 · ±%면 닫힘`, JSON.stringify({r,e}));
    }
    // v440 — 「내 조건」 파란 카드 실측(390 · 1264 밝음 · 390 다크): 비교함 3곳 · 바뀐 게 없을 때 목록 칸(구분선)이 안 보이고 값 아래 여백 24px 이하 /
    //   현금을 바꾸면 「지난 계산 ○○보다 −」 · 비교함 줄 · 구분선이 보임 / 비교함이 비면 목록 칸 없음  (v439: 바뀐 게 없을 때 줄 0개인 목록 칸 · 구분선 · 값 아래 43px)
    {
      const res=[];
      for(const [w,scheme,items] of [[390,'light',3],[1264,'light',3],[390,'dark',3],[390,'light',0]]){
        const c=await browser.newContext({viewport:{width:w,height:844},isMobile:w<960,hasTouch:w<960,colorScheme:scheme});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(n=>{const mk=(nm,a,l)=>({k:nm+'|검증동|'+l,name:nm,dong:'검증동',lawd:l,areaM2:84.9,amountMan:a,y:2026,m:10,d:1});
          localStorage.setItem(CMP_KEY,JSON.stringify([mk('검증A',150000,'11200'),mk('검증B',167000,'11500'),mk('검증C',230000,'11170')].slice(0,n)));
          Object.assign(S,{cash:180000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'first',debtMonthly:0,lockedPrice:null,compareCodes:['11500','11170']});showResult(false);},items);
        await q.waitForTimeout(700); await q.evaluate(()=>window.yk208Navigate('conditions')); await q.waitForTimeout(600);
        const m=()=>q.evaluate(()=>{const box=document.getElementById('condPreview');if(!box||box.hidden)return null;const ul=box.querySelector('.cp-cmp'),d=box.querySelector('.cp-d');
          const vis=x=>x&&x.getClientRects().length>0&&getComputedStyle(x).display!=='none';
          return {ul:vis(ul),li:[...ul.querySelectorAll('li')].filter(vis).length,d:vis(d)?d.textContent.trim():'',below:Math.round(box.getBoundingClientRect().bottom-box.querySelector('.cp-v').getBoundingClientRect().bottom)};});
        const same=await m();
        await q.evaluate(()=>{S.cash=150000;if(typeof syncCta==='function')syncCta();document.dispatchEvent(new Event('input'));}); await q.waitForTimeout(900);
        const changed=await m(); res.push({w,scheme,items,same,changed,e:e.length}); await c.close();
      }
      const bad=res.filter(r=>!r.same||!r.changed||r.e||r.same.ul||r.same.below>24||!/^지난 계산 .+보다 −/.test(r.changed.d)||(r.items?!(r.changed.ul&&r.changed.li>=1):r.changed.ul));
      ok(!bad.length, `v440 내 조건 카드 실측 — 바뀐 게 없으면 빈 목록 칸 · 구분선 없음(값 아래 ${res[0].same&&res[0].same.below}px) · 바꾸면 「지난 계산 …보다 −」 · 비교함 줄 · 비교함 비면 목록 칸 없음`, JSON.stringify(res));
    }
    // v396 — 실거래 탭 고르기 단추 실측(320 · 390 · 1264 · 지도 보기 + 목록 보기): 고른 것 모두 rgb(36, 88, 255) · 700 / 안 고른 것 rgb(70, 82, 98) · 600 /
    //   글자 14(쪽 탭 「내 지역 | 서울 25개 구」만 16) / 붙은 단추 틀 둘 다 rgb(228, 232, 241) / 모서리 10 · 14 · 999 · 0 밖 없음 / 필터 흰 면 · 높이 = 정렬 줄 / 분포 접기 줄 14 · 600 · 먹색
    {
      for(const width of [320,390,1264]){
        const c396=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c396.newPage();const e396=[];q.on('pageerror',e=>e396.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(1200); await q.evaluate(()=>{const p=document.getElementById('dealMapPanel');if(p)p.hidden=false;}); await q.mouse.move(1,1); await q.waitForTimeout(200);
        const scan=()=>q.evaluate(()=>{const out=[];for(const b of document.querySelectorAll('#seg357 button,#viewDeals #sortSeg button,#viewDeals .sortseg button,#viewDeals .deal-switch button,#dealMapRange button,#dealMapLayer button')){if(!b.getClientRects().length)continue;const c=getComputedStyle(b);
            const on=b.classList.contains('is-on')||b.getAttribute('aria-pressed')==='true'||b.getAttribute('aria-selected')==='true';out.push({g:b.closest('#seg357')?'tab':'pick',on,col:c.color,fw:c.fontWeight,fs:c.fontSize,r:c.borderTopLeftRadius,t:b.textContent.trim().slice(0,6)});}
          const tracks=[...document.querySelectorAll('#viewDeals .sortseg,#viewDeals .deal-switch')].filter(e=>e.getClientRects().length).map(e=>getComputedStyle(e).backgroundColor);
          const f=document.getElementById('dealFilterBtn'),tools=f&&f.closest('.deal-tools');const fold=[...document.querySelectorAll('#v208DistributionToggle,#dealDistribution .dd-method>summary')].filter(e=>e.getClientRects().length).map(e=>{const c=getComputedStyle(e);return c.fontSize+'|'+c.fontWeight+'|'+c.color;});
          return {out,tracks,filt:f&&f.getClientRects().length?getComputedStyle(f).backgroundColor+'|'+Math.round(f.getBoundingClientRect().height-tools.getBoundingClientRect().height):'none',fold};});
        const a=await scan(); if(await q.locator('#dealListTab').isVisible())await q.locator('#dealListTab').click(); await q.waitForTimeout(400); const b=await scan();
        const all=[...a.out,...b.out];const R=new Set(['0px','10px','14px','999px']);
        const good=all.length>=10 && all.every(x=>(x.on?(x.col==='rgb(36, 88, 255)'&&x.fw==='700'):(x.col==='rgb(70, 82, 98)'&&x.fw==='600')) && x.fs===(x.g==='tab'?'16px':'14px') && R.has(x.r))
          && all.some(x=>x.t.startsWith('±')) && [...a.tracks,...b.tracks].length>=2 && [...a.tracks,...b.tracks].every(t=>t==='rgb(228, 232, 241)')
          && [a.filt,b.filt].every(v=>v==='rgb(255, 255, 255)|0') && [...a.fold,...b.fold].length>=1 && [...a.fold,...b.fold].every(v=>v==='14px|600|rgb(25, 35, 50)');
        ok(good && !e396.length, `v396 ${width}px 실거래 고르기 단추 — 고름 파랑 700 · 안 고름 #465262 600 · 글자 14(쪽 탭 16) · 붙은 틀 한 색 · 모서리 스케일 · 필터 흰 면 같은 높이 · 분포 접기 줄 = 결과 접기 줄`,
           JSON.stringify({a,b,e396}).slice(0,3000));
        await c396.close();
      }
    }
    // v397 — 버튼 실측(320 · 390 · 1264): 주 버튼 5곳(시작 · 다음 · 계산하기 · 결과 보기 · 시트 완료) 54 · 17/700 · 모서리 14 · 켜짐 #2458FF / 꺼짐 #E0E5EC 하나(다음 · 계산하기) /
    //   작은 파란 버튼(실거래 보기 · 단지 찾아보기) 44 · 14/600 · 14 · #2458FF / 보조 버튼(이미지 저장 · 결과 공유 · 지역 변경 · 필터) 먹색 14/600 · 모서리 14
    {
      for(const width of [320,390,1264]){
        const c397=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c397.newPage();const e397=[];q.on('pageerror',e=>e397.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const look=async sel=>{await q.mouse.move(1,1);await q.waitForTimeout(250);return q.evaluate(sel=>{const e=document.querySelector(sel);if(!e||!e.getClientRects().length)return null;const c=getComputedStyle(e);return {bg:c.backgroundColor,col:c.color,f:c.fontSize+'/'+c.fontWeight,r:c.borderTopLeftRadius,h:Math.round(e.getBoundingClientRect().height),dis:!!e.disabled};},sel);};
        const L={};
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); L.start=await look('#welcomeStart232');
        await q.locator('#welcomeStart232').click(); L.nextOff=await look('#stepNext353');
        await q.evaluate(()=>{S.sgg='11590';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); L.nextOn=await look('#stepNext353');
        await q.locator('#stepNext353').click(); await q.waitForTimeout(300); L.ctaOff=await look('#ctaBtn');
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(300);
        L.market=await look('#marketOpen'); L.save=await look('#outSave'); L.copy=await look('#outCopy');
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(800); L.region=await look('#viewDeals .dd-region'); L.filter=await look('#dealFilterBtn');
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(400); L.find=await look('#cmpBody .v208-primary');
        await q.evaluate(()=>window.yk208Navigate('conditions')); await q.waitForTimeout(400); L.ctaOn=await look('#ctaBtn');
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(300); await q.evaluate(()=>openQ(2,'region')); await q.waitForTimeout(400); L.sheet=await look('#qClose');
        const B='rgb(36, 88, 255)',W='rgb(255, 255, 255)',main=x=>x&&x.h===54&&x.f==='17px/700'&&x.r==='14px',on=x=>main(x)&&!x.dis&&x.bg===B&&x.col===W,off=x=>main(x)&&x.dis&&x.bg==='rgb(224, 229, 236)';
        const small=x=>x&&x.h===44&&x.f==='14px/600'&&x.r==='14px'&&x.bg===B&&x.col===W,sub=x=>x&&x.f==='14px/600'&&x.r==='14px'&&x.col==='rgb(25, 35, 50)';
        ok(on(L.start)&&off(L.nextOff)&&on(L.nextOn)&&off(L.ctaOff)&&on(L.ctaOn)&&on(L.sheet)&&small(L.market)&&small(L.find)&&[L.save,L.copy,L.region,L.filter].every(sub)&&!e397.length,
           `v397 ${width}px 버튼 — 주 버튼 54 · 17/700 · 14 · 켜짐 파랑 · 꺼짐 회색 하나 · 작은 파란 버튼 44 · 14/600 · 보조 버튼 먹색 14/600 · 모서리 14`, JSON.stringify({L,e397}));
        await c397.close();
      }
    }
    // v398 — 비교 빈 화면 실측(390 · 1264): 「1 · 2 · 3」 칸 3개 선 없음 · 면 rgb(241, 244, 248) · 비교 화면 전체에 점선(dashed) 0개
    {
      for(const width of [390,1264]){
        const c398=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c398.newPage();const e398=[];q.on('pageerror',e=>e398.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
        await q.evaluate(()=>window.yk208Navigate('compare')); await q.waitForTimeout(400);
        const r=await q.evaluate(()=>{const sl=[...document.querySelectorAll('#cmpBody .hc-empty-slots span')].filter(e=>e.getClientRects().length).map(e=>{const c=getComputedStyle(e);return c.borderTopStyle+'|'+c.borderTopWidth+'|'+c.backgroundColor;});
          const dashed=[...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&['Top','Right','Bottom','Left'].some(sd=>getComputedStyle(e)['border'+sd+'Style']==='dashed'&&getComputedStyle(e)['border'+sd+'Width']!=='0px')).map(e=>e.id||String(e.className).split(' ')[0]);return {sl,dashed};});
        ok(r.sl.length===3 && r.sl.every(x=>/^(none|solid)\|0px\|rgb\(241, 244, 248\)$/.test(x)) && !r.dashed.length && !e398.length, `v398 ${width}px 비교 빈 칸 — 선 없음 · 면 #F1F4F8 · 점선 0`, JSON.stringify({r,e398}));
        await c398.close();
      }
    }
    // v399 — 탭 막대 자리 실측: 1264 · 1440 → 머리줄 안(위 64px 안) · 오른쪽 끝 = 내용 오른쪽 끝(±1) · 그림자 · 면 없음 · 단추 44 가로(아이콘 왼쪽 · 이름 오른쪽) · 고른 탭 흰 면 + 파랑 700 · 로고와 안 겹침 · 스크롤해도 그 자리 /
    //   1024 · 390 → 화면 아래 그대로(아래 끝 100px 안) · 고른 탭 글자 #2458FF
    {
      for(const width of [390,1024,1264,1440]){
        const c399=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960});const q=await c399.newPage();const e399=[];q.on('pageerror',e=>e399.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500); await q.mouse.move(1,1);
        const m=()=>q.evaluate(()=>{const n=document.getElementById('v208Nav'),r=n.getBoundingClientRect(),c=getComputedStyle(n),cur=n.querySelector('button[aria-current="page"]'),b=n.querySelector('button'),sv=b.querySelector('svg').getBoundingClientRect(),sp=b.querySelector('span').getBoundingClientRect();
          const row=document.querySelector('.appbar .barrow1').getBoundingClientRect(),logo=document.querySelector('.appbar').getBoundingClientRect();
          return {top:Math.round(r.top),bottom:Math.round(r.bottom),right:Math.round(r.right),rowR:Math.round(row.right),sh:c.boxShadow,bg:c.backgroundColor,bh:Math.round(b.getBoundingClientRect().height),side:sv.right<=sp.left+1,cur:getComputedStyle(cur).color+'|'+getComputedStyle(cur).backgroundColor+'|'+getComputedStyle(cur).fontWeight,left:Math.round(r.left),vh:innerHeight};});
        const a=await m(); await q.evaluate(()=>scrollTo(0,600)); await q.waitForTimeout(250); const b=await m();
        const wide=width>=1025;
        const good=wide ? (a.top>=0&&a.bottom<=64&&Math.abs(a.right-a.rowR)<=1&&a.sh==='none'&&a.bg==='rgba(0, 0, 0, 0)'&&a.bh===44&&a.side&&a.cur==='rgb(36, 88, 255)|rgb(255, 255, 255)|700'&&a.left>=a.rowR-560&&b.top===a.top)
                        : (a.bottom>=a.vh-100&&/^rgb\(36, 88, 255\)\|/.test(a.cur));
        ok(good && !e399.length, `v399 ${width}px 탭 막대 — ${wide?'머리줄 오른쪽 가로 탭 · 내용 오른쪽 끝 · 그림자 없음 · 고른 탭 흰 면 파랑 · 스크롤 그대로':'화면 아래 그대로 · 고른 탭 글자 #2458FF'}`, JSON.stringify({a,b,e399}));
        await c399.close();
      }
    }
    // v400 — 「쓰는 곳」 막대 실측(390): 집값 막대 · 범례 rgb(70, 82, 98) · 부대비용 막대 · 범례 rgb(185, 194, 208) · 「오는 곳」 막대 색 그대로 · 화면에 남색 #1B3A8C 0곳
    {
      const c400=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true});const q=await c400.newPage();
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/');
      await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(500);
      const r=await q.evaluate(()=>{const bg=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).backgroundColor:'none';};
        const navy=[...document.querySelectorAll('#viewAnswer *')].filter(e=>e.getClientRects().length&&getComputedStyle(e).backgroundColor==='rgb(27, 58, 140)').length;
        return {p:bg('#flow358 .f-bar .p'),x:bg('#flow358 .f-bar .x'),pk:bg('#flow358 .f-price .f-k i'),xk:bg('#flow358 .f-cost .f-k i'),c:bg('#flow358 .f-bar .c'),l:bg('#flow358 .f-bar .l'),navy};});
      /* v404 — 막대가 광택 그러데이션(background-image)이 되어 색은 그림에서 읽음 · 집값 #465262(거의 검정으로 보임 · 오너 「검은색 막대 수정」) → #7D8AA0 · 부대비용 → #C8D0DB · 점(범례)과 같은 색 */
      const gi=await q.evaluate(()=>{const g=s=>{const e=document.querySelector(s);return e?getComputedStyle(e).backgroundImage:'';};return {p:g('#flow358 .f-bar .p'),x:g('#flow358 .f-bar .x'),c:g('#flow358 .f-bar .c'),l:g('#flow358 .f-bar .l')};});
      /* v415 — 지출(옛 쓰는 곳) 회색 → 로즈 레드(오너 「빨강계열은 어때?」 · 권장안): 집값 #E5486A · 부대비용 #F6B3C2. 「점 = 막대 색」 · 파랑 · 남색/먹색 없음은 그대로 */
      ok(gi.p.includes('rgb(229, 72, 106)')&&r.pk==='rgb(229, 72, 106)'&&gi.x.includes('rgb(246, 179, 194)')&&r.xk==='rgb(246, 179, 194)'&&gi.c.includes('rgb(36, 88, 255)')&&gi.l.includes('rgb(147, 174, 255)')&&r.navy===0&&!/rgb\(70, 82, 98\)|rgb\(125, 138, 160\)/.test(gi.p), 'v400·v404·v415 390px 지출 막대 — 집값 #E5486A · 부대비용 #F6B3C2(점과 같은 색) · 자금 파랑 · 남색 · 먹색 · 회색 막대 없음', JSON.stringify({r,gi}));
      await c400.close();
    }
    // v401 — 다크 모드 실측(320 · 390 · 1264 · colorScheme dark): 바탕 · 카드가 어두움(카드가 바탕보다 밝음) · 글자 대비 WCAG(4.5 / 큰 글자 3) 미달 0 —
    //   첫 화면 · 입력 1·2단계 · 홈 · 실거래(지도 · 목록) · 비교 · 내 조건 · 지역 시트 · 부대비용 시트 /
    //   스위치: 켬 막대 파랑 · 끈 막대 #3A3F47 · 손잡이 #F2F4F7 / <html class="yk-light">면 밝은 바탕으로 돌아옴 / html2canvas 감싸기가 복제본에 yk-light /
    //   밝은 모드(390)에서는 다크 규칙이 안 걸림(바탕 #F1F4F8 · 카드 #FFF)
    {
      /* v403 안내 페이지 검사도 씀 — 블록 밖에서도 보이게 */ globalThis.SCAN401=`(()=>{const parse=s=>{const m=s.match(/rgba?\\(([^)]+)\\)/);if(!m)return null;const v=m[1].split(/[ ,\\/]+/).filter(Boolean).map(Number);return {r:v[0],g:v[1],b:v[2],a:v[3]===undefined?1:v[3]};};
        const lum=c=>{const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)};return 0.2126*f(c.r)+0.7152*f(c.g)+0.0722*f(c.b)};
        const blend=(t,b)=>({r:t.r*t.a+b.r*(1-t.a),g:t.g*t.a+b.g*(1-t.a),b:t.b*t.a+b.b*(1-t.a),a:1});
        function bgOf(el){const st=[];let e=el;while(e&&e.nodeType===1){const cs=getComputedStyle(e);if(cs.backgroundImage!=='none'&&!/^url/.test(cs.backgroundImage))return null;const c=parse(cs.backgroundColor);if(c&&c.a>0){st.push(c);if(c.a>=0.999)break;}e=e.parentElement;}
          let c=parse(getComputedStyle(document.documentElement).backgroundColor);if(!c||c.a<1)c={r:255,g:255,b:255,a:1};for(let i=st.length-1;i>=0;i--)c=blend(st[i],c);return c;}
        const out=[],seen=new Set(),w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;
        while((n=w.nextNode())){const t=n.textContent.trim();if(!t)continue;const el=n.parentElement;if(!el||seen.has(el))continue;seen.add(el);
          if(el.closest('svg,[aria-hidden="true"],#dealMap,.reach328-map,script,style,noscript,[hidden],button:disabled,.ep233-heading'))continue;
          const pe=el.parentElement;if(pe&&pe.querySelector(':scope>input:disabled'))continue;   /* 꺼진 입력칸에 딸린 글자(부대비용 끈 줄의 「만원」)는 WCAG 예외 */
          const r=el.getBoundingClientRect();if(r.width<2||r.height<2)continue;const cs=getComputedStyle(el);if(cs.visibility!=='visible'||+cs.opacity<0.5)continue;
          const fg=parse(cs.color),bg=bgOf(el);if(!bg||!fg)continue;const f=fg.a<1?blend(fg,bg):fg;const L1=lum(f),L2=lum(bg);const ratio=(Math.max(L1,L2)+0.05)/(Math.min(L1,L2)+0.05);
          const px=parseFloat(cs.fontSize),bold=+cs.fontWeight>=700;const need=(px>=24||(px>=18.66&&bold))?3:4.5;if(ratio<need)out.push((el.id||String(el.className).split(' ')[0]||el.tagName)+':'+t.slice(0,10)+':'+ratio.toFixed(2));}
        return out;})()`;
      const bad={};
      for(const width of [320,390,1264]){
        const c401=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:'dark'});const q=await c401.newPage();const e401=[];q.on('pageerror',e=>e401.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000,23000,21000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:6}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const scan=async k=>{await q.mouse.move(1,1);await q.waitForTimeout(450);const r=await q.evaluate(SCAN401);if(r.length)bad[width+':'+k]=r;};
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await scan('첫');
        const base=await q.evaluate(()=>({bg:getComputedStyle(document.body).backgroundColor}));
        await q.locator('#welcomeStart232').click(); await scan('입력1');
        await q.evaluate(()=>{S.sgg='11590';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.locator('#stepNext353').click(); await scan('입력2');
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await scan('홈');
        const card=await q.evaluate(()=>{const lum=s=>{const v=s.match(/[\d.]+/g).map(Number);const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)};return 0.2126*f(v[0])+0.7152*f(v[1])+0.0722*f(v[2]);};
          const b=getComputedStyle(document.body).backgroundColor,c=getComputedStyle(document.getElementById('payTile')).backgroundColor;return {b,c,lb:lum(b),lc:lum(c)};});
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(900); await scan('실거래');
        if(await q.locator('#dealListTab').isVisible().catch(()=>false)){ await q.locator('#dealListTab').click(); await scan('목록'); }
        await q.evaluate(()=>window.yk208Navigate('compare')); await scan('비교');
        await q.evaluate(()=>window.yk208Navigate('conditions')); await scan('내조건');
        const sw1=await q.evaluate(()=>{const i=document.getElementById('mainNoLoan');if(!i)return null;const off=getComputedStyle(i).backgroundColor,knob=getComputedStyle(i,'::before').backgroundColor;i.click();const on=getComputedStyle(document.getElementById('mainNoLoan')).backgroundColor;document.getElementById('mainNoLoan').click();return {off,on,knob};});
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(300); await q.evaluate(()=>openQ(2,'region')); await scan('지역시트');
        await q.evaluate(()=>closeSheet('q')); await q.waitForTimeout(300); await q.locator('#flow358 .f-cost').click(); await scan('비용시트');
        const sw2=await q.evaluate(()=>[...document.querySelectorAll('.sw')].filter(e=>e.getClientRects().length).map(e=>(e.classList.contains('on')?'on':'off')+'|'+getComputedStyle(e,'::before').backgroundColor+'|'+getComputedStyle(e,'::after').backgroundColor));
        const light=await q.evaluate(()=>{document.documentElement.classList.add('yk-light');const b=getComputedStyle(document.body).backgroundColor;document.documentElement.classList.remove('yk-light');return b;});
        const cap=await q.evaluate(async()=>{let seen=null;window.html2canvas=function(el,opts){const d=document.implementation.createHTMLDocument('x');if(opts&&typeof opts.onclone==='function')opts.onclone(d);seen=d.documentElement.className;return Promise.resolve(null);};await window.html2canvas(document.body,{});return seen;});
        const good=card.lb<0.03&&card.lc>card.lb&&card.lc<0.06&&base.bg===card.b&&sw1&&sw1.on==='rgb(31, 91, 255)'&&sw1.off==='rgb(58, 63, 71)'&&sw1.knob==='rgb(242, 244, 247)'
          &&sw2.length>=4&&sw2.every(x=>x.startsWith('on|rgb(31, 91, 255)|')||x.startsWith('off|rgb(58, 63, 71)|'))&&sw2.every(x=>x.endsWith('|rgb(242, 244, 247)'))&&light==='rgb(241, 244, 248)'&&cap==='yk-light'&&!e401.length;
        ok(good && !Object.keys(bad).some(k=>k.startsWith(width+':')), `v401 ${width}px 다크 — 바탕 · 카드 어두움 · 글자 대비 미달 0(화면 9곳) · 스위치 켬 파랑 · 끔 #3A3F47 · 손잡이 흰색 · yk-light면 밝게 · 저장 복제본 yk-light`,
           JSON.stringify({card,sw1,sw2,light,cap,bad,e401}).slice(0,3000));
        await c401.close();
      }
      // v402 — 밝은 화면 글자 대비 미달 0(320 · 390 · 1264 · 같은 9곳) — v401 다크와 같은 훑기
      const bad402={};
      for(const width of [320,390,1264]){
        const c402=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:'light'});const q=await c402.newPage();
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000,23000,21000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:6}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const scan=async k=>{await q.mouse.move(1,1);await q.waitForTimeout(450);const r=await q.evaluate(SCAN401);if(r.length)bad402[width+':'+k]=r;};
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready); await scan('첫');
        await q.locator('#welcomeStart232').click(); await scan('입력1');
        await q.evaluate(()=>{S.sgg='11590';S.sido='서울특별시';S.group='seoul';S.houseStatus='none';renderAnswered();syncCta();}); await q.locator('#stepNext353').click(); await scan('입력2');
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await scan('홈');
        await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(900); await scan('실거래');
        if(await q.locator('#dealListTab').isVisible().catch(()=>false)){ await q.locator('#dealListTab').click(); await scan('목록'); }
        await q.evaluate(()=>window.yk208Navigate('compare')); await scan('비교');
        await q.evaluate(()=>window.yk208Navigate('conditions')); await scan('내조건');
        await q.evaluate(()=>window.yk208Navigate('home')); await q.waitForTimeout(300); await q.evaluate(()=>openQ(2,'region')); await scan('지역시트');
        await q.evaluate(()=>closeSheet('q')); await q.waitForTimeout(300); await q.locator('#flow358 .f-cost').click(); await scan('비용시트');
        ok(!Object.keys(bad402).some(k=>k.startsWith(width+':')), `v402 ${width}px 밝은 화면 글자 대비 미달 0(화면 9곳)`, JSON.stringify(bad402).slice(0,2000));
        await c402.close();
      }
      const c401l=await browser.newContext({viewport:{width:390,height:900},isMobile:true,hasTouch:true,colorScheme:'light'});const ql=await c401l.newPage();
      await ql.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await ql.goto('http://yeongkkeul.test/'); await ql.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await ql.waitForTimeout(400);
      const lt=await ql.evaluate(()=>({b:getComputedStyle(document.body).backgroundColor,c:getComputedStyle(document.getElementById('payTile')).backgroundColor,ink:getComputedStyle(document.querySelector('.v232-result-heading h2')).color}));
      ok(lt.b==='rgb(241, 244, 248)'&&lt.c==='rgb(255, 255, 255)'&&lt.ink==='rgb(25, 35, 50)', 'v401 390px 밝은 모드 — 다크 규칙 안 걸림(바탕 #F1F4F8 · 카드 #FFF · 제목 먹색)', JSON.stringify(lt));
      await c401l.close();
    }
    // v403 — 안내 페이지 15개 실측(밝게 · 다크 × 390 · 1264): 글자 대비 미달 0 · 다크면 바탕이 어두움(밝기 0.05 미만) · 밝게면 바탕 밝음 · JS 오류 없음
    {
      const G403=['about','articles','budget-examples','buying-costs','couple-income','dsr-income-table','existing-debt','guide','loan-limit','price-band-cap','privacy','rate-type','regulated-area','room-deduction','newlywed-first-home','first-job-budget','cash-rich-low-income','rate-change-budget','switch-home-timing','couple-credit-case','seoul-apt-deals-202610','switch-home'];
      for(const scheme of ['light','dark']) for(const width of [390,1264]){
        const c403=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c403.newPage();const e403=[];q.on('pageerror',e=>e403.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();
          let file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!fs.existsSync(file)&&fs.existsSync(file+'.html'))file+='.html';
          if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        const bad={},bgs={};
        for(const g of G403){ await q.goto('http://yeongkkeul.test/'+g); await q.evaluate(()=>document.fonts.ready); await q.waitForTimeout(120);
          const r=await q.evaluate(SCAN401); if(r.length) bad[g]=r.slice(0,4);
          bgs[g]=await q.evaluate(()=>{const v=getComputedStyle(document.body).backgroundColor;const c=v.match(/[\d.]+/g).map(Number);const a=c[3]===undefined?1:c[3];const h=a<0.5?getComputedStyle(document.documentElement).backgroundColor.match(/[\d.]+/g).map(Number):c;
            const f=x=>{x/=255;return x<=0.03928?x/12.92:Math.pow((x+0.055)/1.055,2.4)};return +(0.2126*f(h[0])+0.7152*f(h[1])+0.0722*f(h[2])).toFixed(3);}); }
        const bgOK=Object.values(bgs).every(L=>scheme==='dark'?L<0.05:L>0.8);
        ok(!Object.keys(bad).length && bgOK && !e403.length, `v403 ${scheme==='dark'?'다크':'밝게'} ${width}px 안내 페이지 15개 — 글자 대비 미달 0 · 바탕 ${scheme==='dark'?'어두움':'밝음'}`, JSON.stringify({bad,bgs,e403}).slice(0,2500));
        await c403.close();
      }
    }
    // v404 — D2 실측(320 · 390 · 1264 밝게 + 390 다크): 「쓰는 곳」 집값 · 부대비용 비율 = round(집값/(집값+부대비용)×100) · 합 100 /
    //   범례 4줄: 아이콘 32(그림) + 점 8(막대와 같은 색) + 금액 오른쪽 · 칸 머리 아이콘 36 / 결과 4장 · 실거래 카드 그림자 있음 / 파란 카드 바탕색 #2458FF + 그러데이션 + 집 아이콘 / 다크면 그림자 검정
    {
      for(const [width,scheme] of [[320,'light'],[390,'light'],[1264,'light'],[390,'dark']]){
        const c404=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c404.newPage();const e404=[];q.on('pageerror',e=>e404.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/');
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(400);
        const r=await q.evaluate(()=>{const man=t=>{t=String(t||'').replace(/,/g,'');let v=0,m=t.match(/(\d+(?:\.\d+)?)\s*억/),k=t.match(/(\d+)\s*만/);if(m)v+=parseFloat(m[1])*10000;if(k)v+=+k[1];return v;};
          const val=s=>{const e=document.querySelector(s+' .f-v');return e?e.firstChild.textContent.trim():'';},pc=s=>{const e=document.querySelector(s+' .f-v em');return e?e.textContent.trim():'';};
          const P=man(val('#flow358 .f-price')),C=man(val('#flow358 .f-cost')),n=Math.round(P/(P+C)*100);
          const rows=['.f-cash','.f-loan','.f-price','.f-cost'].map(s=>{const k=document.querySelector('#flow358 '+s+' .f-k'),i=k.querySelector('i'),b=getComputedStyle(k,'::before');return {ic:b.width+'|'+b.backgroundImage.slice(0,4),dot:Math.round(i.getBoundingClientRect().width)+'|'+getComputedStyle(i).backgroundColor};});
          const bars={'.f-cash':'rgb(36, 88, 255)','.f-loan':'rgb(157, 180, 255)','.f-price':'rgb(229, 72, 106)','.f-cost':'rgb(246, 179, 194)'};   /* v415 — 지출 로즈 레드 */
          const sh=['fundingOverview','payTile','easyMarket','more341'].map(id=>getComputedStyle(document.getElementById(id)).boxShadow);
          const h=document.querySelector('#fundingOverview>.rhead'),hc=getComputedStyle(h),hb=getComputedStyle(h,'::before');
          const heads=[...document.querySelectorAll('#flow358 .f-step,#payTile>.ans-k,#easyMarket>.m358')].map(e=>getComputedStyle(e,'::before').width);
          return {pp:pc('#flow358 .f-price'),cp:pc('#flow358 .f-cost'),n,rows,dotOK:rows.every((x,k)=>x.dot===(innerWidth<360?'0|':'8|')+Object.values(bars)[k]) /* v405 — 좁은 화면(≤359px)은 금액 · 괄호 비율을 한 줄에 넣으려고 점을 감춤(색은 그대로) */,icOK:rows.every(x=>x.ic==='32px|url('),sh,hero:hc.backgroundColor+'|'+hc.backgroundImage.slice(0,15)+'|'+hb.backgroundImage.slice(0,4)+'|'+hb.width,heads,card:getComputedStyle(document.getElementById('fundingOverview')).backgroundColor,xbar:getComputedStyle(document.querySelector('#flow358 .f-bar .x')).backgroundImage};});
        const light=scheme==='light';
        /* v404 — 다크에서 점 4개가 카드 바탕과 대비 1.8 이상(부대비용 점 #C8D0DB가 일반 규칙으로 #04070B가 되어 사라졌던 것) · 부대비용 막대 결 rgb(102,112,128)→rgb(92,101,115) */
        const lum=t=>{const m=String(t).match(/[\d.]+/g)||[0,0,0];const f=v=>{v/=255;return v<=0.03928?v/12.92:Math.pow((v+0.055)/1.055,2.4);};return 0.2126*f(+m[0])+0.7152*f(+m[1])+0.0722*f(+m[2]);};
        const cr=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+0.05)/(Math.min(x,y)+0.05);};
        const darkOK=light || (r.rows.every(x=>cr(x.dot.split('|')[1],r.card)>=1.8) && r.rows[3].dot==='8|rgb(164, 74, 98)' && /rgb\(176, 85, 112\).*rgb\(164, 74, 98\)/.test(r.xbar) /* v415 — 다크 부대비용 로즈 #A44A62(집값 #E5486A보다 어두움) */);
        const shOK=r.sh.every(s=>s!=='none' && (light ? /rgba\(16, 24, 40/.test(s) : /rgba\(0, 0, 0/.test(s) && !/rgba\(16, 24, 40/.test(s)));
        const good=r.pp===r.n+'%' && r.cp===(100-r.n)+'%' && (light?r.dotOK:true) && r.icOK && shOK && r.hero.startsWith('rgb(36, 88, 255)|radial-gradient|url(|72px') && r.heads.length===4 && r.heads.every(x=>x==='36px') && darkOK && !e404.length;
        ok(good, `v404 ${width}px ${light?'밝게':'다크'} D2 — 쓰는 곳 비율(합 100) · 목록 줄 아이콘 32 + 점(막대 색) · 칸 머리 아이콘 36 · 카드 그림자${light?'':' 검정 · 점 4개 카드와 대비 1.8+'} · 파란 카드 그러데이션 + 집`, JSON.stringify({r,e404}).slice(0,2500));
        await c404.close();
      }
    }
    // v405 — 실측: 현금 30억 · 2억 · 3천 × 320 · 390 · 1264 — 목록 4줄이 모두 한 줄(높이 50 이하 · 넘침 없음) · 비율이 금액 옆 「(95%)」 · 부대비용 0이면 괄호 없음 /
    //   결과 아래: 이미지 저장 · 결과 공유 그림자 + 같은 글자색 · 더 알아보기 머리 아이콘 36 · 줄 아이콘 32 4개(그림) / 다크 390: 단추 그림자 검정
    {
      for(const [width,scheme] of [[320,'light'],[390,'light'],[1264,'light'],[390,'dark']]){
        const c405=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c405.newPage();const e405=[];q.on('pageerror',e=>e405.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/');
        const cases=[];
        for(const [cash,income] of [[300000,20000],[20000,7000],[3000,6000]]){
          await q.evaluate(([cash,income])=>{Object.assign(S,{cash,income,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);},[cash,income]);
          await q.waitForTimeout(300);
          cases.push(await q.evaluate(()=>[...document.querySelectorAll('#flow358 .f-leg>*')].map(r=>{const em=r.querySelector('.f-v em');const b=getComputedStyle(em,'::before').content;const v=r.querySelector('.f-v'),k=r.querySelector('.f-k');
            return {h:Math.round(r.getBoundingClientRect().height),one:Math.abs(v.getBoundingClientRect().top-k.getBoundingClientRect().top)<14,over:r.scrollWidth>r.clientWidth+1,em:em.textContent.trim(),inl:getComputedStyle(em).display,paren:b,hid:getComputedStyle(em).display==='none'};})));
        }
        const bot=await q.evaluate(()=>{const g=['outSave','outCopy'].map(id=>{const e=document.getElementById(id);return {sh:getComputedStyle(e).boxShadow,c:getComputedStyle(e.querySelector('b')).color};});
          const h=getComputedStyle(document.querySelector('#more341>h2'),'::before');
          const rows=[['#relatedReadLink','::before'],['#more341 .external-links>summary','::before'],['#more341 .result-notes321>summary','::before'],['#restartBtn','::before']].map(([s,pe])=>{const c=getComputedStyle(document.querySelector(s),pe);return c.width+'|'+c.backgroundImage.slice(0,4);});
          return {g,h:h.width+'|'+h.backgroundImage.slice(0,4),rows};});
        const light=scheme==='light';
        const flowOK=cases.every(rs=>rs.length===4 && rs.every(x=>x.h<=50 && x.one && !x.over && (x.em==='' ? x.hid : (/^\d+%$/.test(x.em) && x.inl==='inline' && x.paren==='"("'))));
        const botOK=bot.g.every(x=>x.sh!=='none' && (light ? /rgba\(16, 24, 40/.test(x.sh) : /rgba\(0, 0, 0/.test(x.sh))) && bot.g[0].c===bot.g[1].c && bot.h==='36px|url(' && bot.rows.every(x=>x==='32px|url(');
        ok(flowOK && botOK && !e405.length, `v405 ${width}px ${light?'밝게':'다크'} — 목록 줄 한 줄 · 「금액 (비율%)」(현금 30억 · 2억 · 3천) · 결과 아래 단추 그림자 · 같은 글자색 · 더 알아보기 아이콘 36 + 줄 아이콘 32 ×4`, JSON.stringify({cases,bot,e405}).slice(0,2500));
        await c405.close();
      }
    }
    // v406 — 실측(320 · 390 · 1264 밝게 + 390 다크): 첫 화면 그림 카드 = 파란 바탕 + 그러데이션 · 「내 예산」 칸 흰색 · 나머지 24칸 유리(흰 16%, 다크에서도 같음) ·
    //   동전/은행 아이콘이 카드 안이고 어느 칸과도 겹치지 않음 · 그림 글자 ≥ 13px · 자금 글 줄 책 아이콘 32 / 실거래 지역 머리 핀 36 · 25개 구 머리 입체 타일 36 · 지도 범례 점 8 둥글게
    {
      for(const [width,scheme] of [[320,'light'],[390,'light'],[1264,'light'],[390,'dark']]){
        const c406=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c406.newPage();const e406=[];q.on('pageerror',e=>e406.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,26000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:4}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        const w=await q.evaluate(()=>{const sc=document.querySelector('#welcome232 .welcome232-scene'),cs=getComputedStyle(sc),sv=sc.querySelector('svg'),R=sc.getBoundingClientRect();
          const tiles=[...sv.querySelectorAll('rect[width="40"]')],fills=tiles.map(r=>getComputedStyle(r).fill);
          const hi=tiles.filter(r=>r.getAttribute('fill')==='#2458FF').map(r=>getComputedStyle(r).fill);
          const pse=['::before','::after'].map(pe=>{const c=getComputedStyle(sc,pe);const l=R.left+parseFloat(c.left),tp=R.top+parseFloat(c.top),wd=parseFloat(c.width),ht=parseFloat(c.height);return {img:c.backgroundImage.slice(0,4),box:[l,tp,l+wd,tp+ht]};});
          const tb=tiles.map(r=>{const b=r.getBoundingClientRect();return [b.left,b.top,b.right,b.bottom];});
          const hit=pse.some(p=>tb.some(b=>p.box[0]<b[2]-1&&p.box[2]>b[0]+1&&p.box[1]<b[3]-1&&p.box[3]>b[1]+1));
          const inside=pse.every(p=>p.box[0]>=R.left-1&&p.box[2]<=R.right+1&&p.box[1]>=R.top-1&&p.box[3]<=R.bottom+1);
          const t=sv.querySelector('text'),k=sv.getBoundingClientRect().width/sv.viewBox.baseVal.width;
          const rd=getComputedStyle(document.querySelector('#welcome232 .v305-reads>a'),'::before');
          return {bg:cs.backgroundColor+'|'+cs.backgroundImage.slice(0,15),glass:fills.filter(f=>f==='rgba(255, 255, 255, 0.16)').length,hi,pse:pse.map(p=>p.img),hit,inside,txt:Math.round(parseFloat(t.getAttribute('font-size'))*k*10)/10,h:Math.round(R.height),reads:rd.width+'|'+rd.backgroundImage.slice(0,4)};});
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(150);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);window.yk208Navigate('map');});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
        const d=await q.evaluate(()=>{const sm=document.querySelector('#viewDeals .dd-head small'),c=sm?getComputedStyle(sm):null;
          const lg=[...document.querySelectorAll('#dealMapLegend i')].map(i=>getComputedStyle(i).borderRadius+'|'+getComputedStyle(i).width);
          window.__yk357&&window.__yk357.show('reach',{query:false});
          const sy=document.querySelector('#reach328Title .section-symbol'),sc=sy?getComputedStyle(sy):null;
          return {pin:c?c.backgroundImage.slice(0,4)+'|'+c.paddingLeft:'none',lg,sym:sc?sc.width+'|'+sc.backgroundImage.slice(0,4)+'|'+(sy.querySelector('svg')?getComputedStyle(sy.querySelector('svg')).display:'-'):'none'};});
        const good=w.bg.startsWith('rgb(36, 88, 255)|radial-gradient') && w.glass===24 && w.hi.length===1 && w.hi[0]==='rgb(255, 255, 255)' && w.pse.every(x=>x==='url(') && !w.hit && w.inside && w.txt>=13 && w.h===224 && w.reads==='32px|url('
          && d.pin==='url(|46px' && d.lg.length===3 && d.lg.every(x=>x==='50%|8px') && d.sym==='36px|url(|none' && !e406.length;
        ok(good, `v406 ${width}px ${scheme==='light'?'밝게':'다크'} — 첫 화면 파란 그림 카드(유리 24칸 · 흰 「내 예산」 · 동전/은행 칸과 안 겹침 · 글자 13+) · 자금 글 책 32 · 실거래 핀 36 · 25개 구 타일 36 · 범례 둥근 점 8`, JSON.stringify({w,d,e406}).slice(0,2500));
        await c406.close();
      }
    }
    // v407 — 실측(320 · 390 · 1264 밝게 + 390 다크): 주택 보유 세 선택지 아이콘 36(그림 3가지 서로 다름) · 비교 빈 화면 표시 64 그림(선 아이콘 감춤) · 시트 금액 칸(현금 · 기존 대출) 숫자 왼쪽 = 입력 화면 금액 칸과 같은 맞춤
    {
      for(const [width,scheme] of [[320,'light'],[390,'light'],[1264,'light'],[390,'dark']]){
        const c407=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c407.newPage();const e407=[];q.on('pageerror',e=>e407.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(200);
        const crowsAlign=await q.evaluate(()=>{const e=document.querySelector('#crows .inline-money-field input');return e?getComputedStyle(e).textAlign:'left';});
        await q.evaluate(()=>{S.sgg='11590';S.sido='서울특별시';S.group='seoul';openQ(1,'house');}); await q.waitForTimeout(350);
        const hs=await q.evaluate(()=>[...document.querySelectorAll('#qSheet #houseSeg [data-house]')].map(b=>{const c=getComputedStyle(b,'::before');return c.width+'|'+c.backgroundImage.slice(0,4)+'|'+c.backgroundImage.length+'|'+c.backgroundImage.slice(-80);}));
        await q.evaluate(()=>closeSheet('q')); await q.waitForTimeout(350);
        const al=[];
        for(const [st,md] of [[0,'region'],[2,'debt']]){ await q.evaluate(([st,md])=>openQ(st,md),[st,md]); await q.waitForTimeout(350);
          al.push(await q.evaluate(()=>{const e=document.querySelector('#qSheet :is(.single-money-field,.mfield) input');return e?getComputedStyle(e).textAlign:'none';}));
          await q.evaluate(()=>closeSheet('q')); await q.waitForTimeout(350); }
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);window.yk208Navigate('compare');}); await q.waitForTimeout(400);
        const mk=await q.evaluate(()=>{const m=document.querySelector('#viewCompare .v208-empty-mark');if(!m)return 'none';const c=getComputedStyle(m),sv=m.querySelector('svg');return Math.round(m.getBoundingClientRect().width)+'|'+c.backgroundImage.slice(0,4)+'|'+(sv?getComputedStyle(sv).display:'-');});
        const good=hs.length===3 && hs.every(x=>x.startsWith('36px|url(')) && new Set(hs).size===3 && al.length===2 && al.every(a=>a==='left'||a==='start') && (crowsAlign==='left'||crowsAlign==='start') && mk==='64|url(|none' && !e407.length;
        ok(good, `v407 ${width}px ${scheme==='light'?'밝게':'다크'} — 주택 보유 입체 아이콘 36 ×3(모두 다름) · 시트 금액 칸 왼쪽 맞춤(입력 화면과 같음) · 비교 빈 화면 입체 아이콘 64`, JSON.stringify({hs:hs.map(x=>x.slice(0,20)),al,crowsAlign,mk,e407}));
        await c407.close();
      }
    }
    // v408 — 실측(320 · 390 · 1264 밝게 + 390 다크): 홈 대표 거래 1~3줄(모두 예상 집값 이하 · 집 아이콘 36 · 「N만원 낮음」 알약) ·
    //   「사면」 한 줄 = 첫 거래 dealAfford 값(필요한 현금 · 여유/부족 · 월) · 「서울 25개 구 보기」 → 실거래 탭 25개 구(조회 전 상태 · 실거래 조회 늘지 않음) ·
    //   v409: ⑤ 카드 없음 · PC는 「저장 · 공유」 줄이 왼쪽 칸 자금 흐름 바로 아래 · 외부 사이트 두 줄 아이콘 32
    {
      for(const [width,scheme] of [[320,'light'],[390,'light'],[1264,'light'],[390,'dark']]){
        const c408=await browser.newContext({viewport:{width,height:900},isMobile:width<960,hasTouch:width<960,colorScheme:scheme});const q=await c408.newPage();const e408=[];q.on('pageerror',e=>e408.push(e.message));
        let calls=0;
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){calls++;return route.fulfill({json:{ok:true,items:[0,1,2,3,4].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,21000,23000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:5}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(600);
        const h=await q.evaluate(()=>{const hd=document.getElementById('heroDeals'),rows=window.__ykHeroRows(DEAL.lastPrice);
          const lis=[...hd.querySelectorAll('li[data-key]')].map(li=>{const b=getComputedStyle(li,'::before');return {ic:b.width+'|'+b.backgroundImage.slice(0,4),chip:(li.querySelector('.budget-delta')||{}).textContent||''};});
          const x=rows[0],f=x?dealAfford(x.amountMan,x.lawd):null,fit=document.getElementById('heroFit408');
          const bal=f?(f.gap>0?'현금 '+formatWon(f.gap*10000)+' 부족':f.gap<0?'현금 '+formatWon(-f.gap*10000)+' 여유':'추가 현금 0원'):'';
          const want=f?(x.name+' 거래가로 사면 필요한 현금 '+formatWon(f.C*10000)+' · '+bal+' · 월 '+formatWon(f.M*10000)):'';
          const under=rows.every(r=>dealFits(r,DEAL.lastPrice));
          const fo=document.getElementById('fundingOverview').getBoundingClientRect(),sv=document.querySelector('#viewNext>.card').getBoundingClientRect();
          const ext=['outNaver','outHogang'].map(id=>{const c=getComputedStyle(document.getElementById(id),'::before');return c.width+'|'+c.backgroundImage.slice(0,4);});
          return {disp:getComputedStyle(hd).display,n:lis.length,lis,under,fit:fit&&!fit.hidden?fit.textContent.trim():'',want,go:!!document.getElementById('reachGo408')?.getClientRects().length,noTune:!document.getElementById('tune408'),pcSave:Math.abs(sv.left-fo.left)<=1&&sv.top>=fo.bottom&&sv.top-fo.bottom<=20,ext};});
        const before=calls;
        await q.evaluate(()=>window.scrollTo(0,0)); if(await q.locator('#reachGo408').count()){ await q.locator('#reachGo408').click(); await q.waitForTimeout(600); }
        const r=await q.evaluate(()=>({tab:document.getElementById('app').dataset.v208Tab||'',reach:!!document.getElementById('reach328').getClientRects().length,go:!!document.getElementById('reach328Go').getClientRects().length,body:!!document.getElementById('reach328Body').getClientRects().length}));
        const good=h.disp==='block' && h.n>=1 && h.n<=3 && h.lis.every(x=>x.ic==='36px|url(' && /\d.*(낮음|같음)$/.test(x.chip)) && h.under && h.fit===h.want && h.want.length>0 && h.go
          && h.noTune && (width>=1025 ? h.pcSave : true) && h.ext.every(x=>x==='32px|url(') && r.reach && r.go && !r.body && calls===before && !e408.length;
        ok(good, `v408 ${width}px ${scheme==='light'?'밝게':'다크'} — 홈 대표 거래(예상 집값 이하 · 아이콘 36 · 알약) · 「사면」 한 줄 = dealAfford · 25개 구 단추 → 조회 전 25개 구(조회 0회 추가) · ⑤ 카드 없음(v409)${width>=1025?' · 저장 줄 자금 흐름 아래':''} · 외부 사이트 아이콘`, JSON.stringify({h,r,calls,before,e408}).slice(0,2500));
        await c408.close();
      }
    }
    // v410 — 실측: 「이미지 저장」 그림(ykCardCanvas)을 밝게 · 다크에서 그려 머리 그러데이션(오른쪽 위가 왼쪽 아래보다 밝음) · 입체 집(머리 오른쪽에 흰 픽셀) ·
    //   거래 줄 아이콘 칸 바탕 = 옅은 파랑(다크에서도 — 가상 요소 색을 원래 문서에서 읽는 문제) · 알약 / 안내 페이지 390: 머리 아이콘 32 · 글 목록 흰 카드 그림자 · 파란 상자
    {
      const shots410={};
      for(const scheme of ['light','dark']){
        const c410=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme});const q=await c410.newPage();const e410=[];q.on('pageerror',e=>e410.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price')return route.fulfill({json:{ok:true,items:[0,1,2,3,4].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,22000,30000,21000,23000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:5}});
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
        shots410[scheme]=await q.evaluate(async()=>{renderReport(LASTVIEW);await ensureHtml2canvas();await document.fonts.ready;const card=document.getElementById('reportCard');
          const cv=await ykCardCanvas(card,'full');const k=cv.width/card.getBoundingClientRect().width;const g=cv.getContext('2d');
          const px=(x,y)=>Array.from(g.getImageData(Math.round(x*k),Math.round(y*k),1,1).data).slice(0,3);
          const R=card.getBoundingClientRect(),top=card.querySelector('.report-top').getBoundingClientRect(),d=card.querySelector('.report-deals .d'),dr=d?d.getBoundingClientRect():null;
          const tr=px(top.right-R.left-6,top.top-R.top+6),bl=px(top.left-R.left+6,top.bottom-R.top-6);
          let white=0;for(let x=top.right-R.left-84;x<top.right-R.left-20;x+=2)for(let y=top.bottom-R.top-82;y<top.bottom-R.top-18;y+=2){const p=px(x,y);if(p[0]>235&&p[1]>235&&p[2]>235)white++;}
          const tile=dr?px(dr.left-R.left+3,dr.top-R.top+dr.height/2):[0,0,0];
          const chip=card.querySelector('.report-deals .budget-delta');
          const cc=document.getElementById('cmpReportCard');let cmp=null;
          if(cc && typeof window.__cmpReportHtml==='function'){cc.innerHTML=window.__cmpReportHtml([{name:'검증단지A',dong:'검증동',lawd:'11590',jibun:'1',areaM2:84,amountMan:22000,buildYear:2012,y:2026,m:10,d:3},{name:'검증단지B',dong:'검증동',lawd:'11590',jibun:'2',areaM2:59,amountMan:21000,buildYear:2011,y:2026,m:9,d:21}]);
            const cv2=await html2canvas(cc,{backgroundColor:null,scale:2,useCORS:true});const k2=cv2.width/cc.getBoundingClientRect().width,g2=cv2.getContext('2d'),C=cc.getBoundingClientRect(),T=cc.querySelector('.cs-top').getBoundingClientRect();
            const p2=(x,y)=>Array.from(g2.getImageData(Math.round(x*k2),Math.round(y*k2),1,1).data).slice(0,3);
            cmp={tr:p2(T.right-C.left-6,T.top-C.top+6),bl:p2(T.left-C.left+6,T.bottom-C.top-6)};}
          return {tr,bl,white,tile,cmp,chip:chip?getComputedStyle(chip).backgroundColor:'',rows:card.querySelectorAll('.report-deals .d').length};});
        await c410.close();
      }
      const okShot=s=>s && s.rows>=1 && (s.tr[0]+s.tr[1]+s.tr[2])>(s.bl[0]+s.bl[1]+s.bl[2])+60 && s.white>=20 && s.tile[2]>=240 && s.tile[0]>=225 && s.tile[0]<=245 && s.cmp && (s.cmp.tr[0]+s.cmp.tr[1]+s.cmp.tr[2])>(s.cmp.bl[0]+s.cmp.bl[1]+s.cmp.bl[2])+60;
      ok(okShot(shots410.light) && okShot(shots410.dark), 'v410·v411 이미지 저장 그림 — 머리 그러데이션 · 입체 집 · 거래 줄 아이콘 칸 옅은 파랑 · (v411) 단지 비교 그림 머리 그러데이션(밝게 · 다크 모두 — 다크에서도 그림은 밝게)', JSON.stringify(shots410));
      const g410=await browser.newContext({viewport:{width:390,height:844}});const gq=await g410.newPage();
      await gq.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();let pn=u.pathname==='/'?'/index.html':u.pathname;if(!path.extname(pn))pn+='.html';const file=path.resolve(ROOT,'.'+pn);if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      const gres={};
      for(const pg of ['articles','guide','loan-limit','privacy']){ await gq.goto('http://yeongkkeul.test/'+pg); gres[pg]=await gq.evaluate(()=>{const e=document.querySelector('main .eyebrow'),b=e?getComputedStyle(e,'::before'):null;const li=document.querySelector('main .list li'),as=document.querySelector('main aside.start');
        const fig=[...document.querySelectorAll('main .yk-fig .fr:nth-child(2) .track .on')].map(x=>getComputedStyle(x).backgroundImage.slice(0,40));
        return {eb:b?b.width+'|'+b.backgroundImage.slice(0,4):'none',li:li?getComputedStyle(li).backgroundColor+'|'+(getComputedStyle(li).boxShadow!=='none'):'-',as:as?getComputedStyle(as).backgroundImage.slice(0,15):'-',fig};}); }
      await g410.close();
      const gOK=Object.entries(gres).every(([k,r])=>r.eb===(k==='privacy'?'none':'32px|url(')) /* 개인정보처리방침은 머리 작은 제목(eyebrow)이 없음 */ && gres.articles.li==='rgb(255, 255, 255)|true' && gres.articles.as==='radial-gradient' && gres.guide.fig.length===1 && /rgb\(236, 106, 134\)/.test(gres.guide.fig[0]) /* v415 — 계산기 지출 로즈 레드와 같음(윗결 #EC6A86) */;
      ok(gOK, 'v410 안내 페이지 390px — 머리 아이콘 32 · 글 목록 흰 카드 + 그림자 · 「처음 읽는 분께」 파란 그러데이션 · 계산 방법 예시 「지출」 막대 로즈 레드(계산기와 같음 · v415)', JSON.stringify(gres));
    }
    // v412 — 실측: 「비교」 탭 390 밝게 · 다크 — 요약 카드 그러데이션 + 동전 · 표 그림자(테두리 0) · 단지 머리 위 띠 0 · 묶음 머리 아이콘 28 · 여유 알약 · 네이버 돋보기 20 · 현금 최소 칸 파란 테
    {
      const r412={};
      for(const scheme of ['light','dark']){
        const c412=await browser.newContext({viewport:{width:390,height:844},colorScheme:scheme});const q=await c412.newPage();const e412=[];q.on('pageerror',e=>e412.push(e.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.addInitScript(v=>{try{localStorage.setItem('yk-compare-v1',v);}catch(e){}},JSON.stringify([{k:'a412',name:'검증단지A',dong:'검증동',lawd:'11590',areaM2:84,amountMan:90000,y:2026,m:10,d:3,floor:5,buildYear:2012},{k:'b412',name:'검증단지B',dong:'검증동',lawd:'11590',areaM2:59,amountMan:70000,y:2026,m:10,d:9,floor:7,buildYear:2015}]));
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForTimeout(400); await q.locator('[data-v208-tab="compare"]').click(); await q.waitForTimeout(600);
        r412[scheme]=await q.evaluate(()=>{const $=s=>document.querySelector('#viewCompare '+s);const cs=(e,p)=>e?getComputedStyle(e,p||null):null;
          const lead=$('#cmpBody>.cmp-lead'),la=cs(lead,'::after'),sc=$('#cmpBody>.v253-compare-scroll'),card=$('.cmp-card'),least=$('.cmp-card.is-least'),g=$('tr.cmp-group .cmp-label256'),gb=cs(g,'::before'),pill=$('.cmp-pill'),nv=$('a.cmp-naver'),nb=cs(nv,'::before');
          return {lead:lead?cs(lead).backgroundImage.slice(0,15)+'|'+la.width+'|'+la.backgroundImage.slice(0,4):'-',sc:sc?(cs(sc).boxShadow!=='none')+'|'+cs(sc).borderTopWidth:'-',top:card?cs(card).borderTopWidth:'-',
            least:least?cs(least).boxShadow.indexOf('inset')>=0:false,g:gb?gb.width+'|'+gb.backgroundImage.slice(0,4):'-',pill:pill?cs(pill).backgroundColor+'|'+cs(pill).fontWeight:'-',nv:nb?nb.width+'|'+nb.backgroundImage.slice(0,4):'-',
            pillTxt:pill?cs(pill).color:'',pillCls:pill?pill.className:''};});
        r412[scheme].err=e412.length; await c412.close();
      }
      const good=s=>s && s.lead==='radial-gradient|52px|url(' && s.sc==='true|0px' && s.top==='0px' && s.least && s.g==='28px|url(' && /\|700$/.test(s.pill) && s.nv==='20px|url(' && !s.err;
      ok(good(r412.light) && good(r412.dark) && r412.light.pill.startsWith('rgba(0, 0, 0, 0)') && r412.light.pillTxt===(/is-short/.test(r412.light.pillCls)?'rgb(194, 65, 12)':'rgb(36, 88, 255)') /* v450 — 오너 시안 선택(12.13): 알약 면 → 글자만. 여유 파랑 / 부족 주황은 글자 색으로 잠금 */, 'v412 비교 탭 390px 밝게 · 다크 — 파란 요약 카드 + 동전 52 · 표 그림자(테두리 0) · 단지 머리 위 띠 0 · 현금 최소 칸 파란 테 · 묶음 머리 아이콘 28 · 여유 파랑 / 부족 주황 알약 · 네이버 돋보기 20', JSON.stringify(r412));
    }
    // v413 — 실측: ① 조회 실패 → 홈 대표 거래 자리표시 숨김 · 실거래 탭(지도 보기)에 「다시 불러오기」 → 누르면 다시 조회 / ② 성공 → 필터 칩 테 0 · 흰 바탕 · 비교함 담기 아이콘 · 네이버 돋보기 · 담아 둔 집 그림자 + 아이콘 36 · 부대비용 막대 회색 · 지도 상세 시트 단추 / ③ 다크 「금리가 달라지면」 글자 = 밝은 회색(파랑 아님)
    {
      const res413={};
      for(const mode of ['fail','ok','dark']){
        const c413=await browser.newContext({viewport:{width:390,height:844},colorScheme:mode==='dark'?'dark':'light'});const q=await c413.newPage();const e413=[];q.on('pageerror',e=>e413.push(e.message));let calls413=0;
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
          if(u.pathname==='/api/apt-price'){calls413++; if(mode==='fail') return route.fulfill({json:{ok:false,reason:'gateway-04',items:[]}}); return route.fulfill({json:{ok:true,items:[0,1,2,3,4].map(i=>({name:'검증단지'+i,dong:'검증동',jibun:String(i),areaM2:84,amountMan:[15000,18000,19000,21000,23000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:5}});}
          if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        if(mode==='ok') await q.addInitScript(v=>{try{localStorage.setItem('yk-compare-v1',v);}catch(e){}},JSON.stringify([{k:'a413',name:'검증단지A',dong:'검증동',lawd:'11590',areaM2:84,amountMan:18000,y:2026,m:10,d:3,floor:5,buildYear:2012},{k:'b413',name:'검증단지B',dong:'검증동',lawd:'11590',areaM2:59,amountMan:30000,y:2026,m:10,d:9,floor:7,buildYear:2015}]));
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
        await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(600);
        if(mode==='fail'){
          const hd=await q.evaluate(()=>{const h=document.getElementById('heroDeals');return {hidden:h.hidden,disp:getComputedStyle(h).display,status:DEAL.status};});
          await q.evaluate(()=>window.yk208Navigate('map')); await q.waitForTimeout(800);
          const mt=q.locator('#dealMapTab'); if(await mt.isVisible().catch(()=>false)){await mt.click();await q.waitForTimeout(400);}
          const vis=await q.evaluate(()=>{const b=document.querySelector('#dealDistribution .retry413');return b?!!b.getClientRects().length&&getComputedStyle(b).backgroundColor:false;});
          const before=calls413; if(vis) await q.locator('#dealDistribution .retry413').click(); await q.waitForTimeout(800);
          res413.fail={hd,vis,more:calls413-before};
        } else if(mode==='ok'){
          res413.ok=await q.evaluate(async()=>{const cs=(e,p)=>e?getComputedStyle(e,p||null):null;const out={};
            const sh=document.getElementById('savedHomes233');out.sh=sh?(cs(sh).boxShadow!=='none')+'|'+cs(sh).borderTopWidth+'|'+cs(sh.querySelector('header h2'),'::before').width:'-';
            openSheet('why',true);await new Promise(r=>setTimeout(r,300));const bi=document.querySelector('#whySheet .v288-costbar .bar i');out.bar=bi?cs(bi).backgroundColor:'-';closeSheet('why');
            window.yk208Navigate('map');await new Promise(r=>setTimeout(r,900));const lt=document.getElementById('dealListTab');if(lt&&lt.getClientRects().length){lt.click();await new Promise(r=>setTimeout(r,400));}
            const fb=document.getElementById('dealFilterBtn');if(fb)fb.click();await new Promise(r=>setTimeout(r,300));
            const ch=document.getElementById('dealNew');out.chip=ch?cs(ch).borderTopColor+'|'+cs(ch).backgroundColor:'-';
            const d=document.querySelector('#dealList button.deal');if(d){d.click();await new Promise(r=>setTimeout(r,400));}
            const cb=document.querySelector('#dealList .cmp-save .cmp-btn');out.cmp=cb?cs(cb,'::before').width+'|'+cs(cb,'::before').backgroundImage.slice(0,4)+'|'+cs(cb).borderTopWidth+'|'+cs(cb.querySelector('i')).display:'-';
            const nv=document.querySelector('#dealList a.deal-naver');out.nv=nv?cs(nv,'::before').width+'|'+cs(nv,'::before').backgroundImage.slice(0,4):'-';
            const md=document.getElementById('dealMapDetail');if(md){const g=document.createElement('button');g.className='yk-sheet-go';g.textContent='검증';md.appendChild(g);out.go=cs(g).backgroundColor+'|'+cs(g).borderTopWidth;g.remove();}else out.go='-';
            return out;});
        } else {
          res413.dark=await q.evaluate(()=>{const k=document.querySelector('#rateToggle .k');return k?getComputedStyle(k).color:'-';});
        }
        res413[mode+'Err']=e413.length; await c413.close();
      }
      const f=res413.fail||{}, o=res413.ok||{}; const dk=(res413.dark||'').match(/\d+/g)||[];
      ok(f.hd && f.hd.hidden && f.hd.disp==='none' && f.vis==='rgb(36, 88, 255)' && f.more>=1 && !res413.failErr, 'v413 조회 실패 — 홈 대표 거래 자리표시 숨김 · 실거래 탭 지도 보기에서도 「다시 불러오기」 · 누르면 다시 조회', JSON.stringify(f));
      ok(o.sh==='true|0px|36px' && o.bar==='rgb(229, 72, 106)' /* v415 — 부대비용 막대도 지출 로즈 레드(같은 개념 한 색) */ && /rgba\(0, 0, 0, 0\)\|rgb\(255, 255, 255\)/.test(o.chip) && o.cmp==='22px|url(|1px|none' /* v450 — 비교함 담기 흰 바탕 + 1px 선(오너 시안 선택) */ && o.nv==='20px|url(' && o.go==='rgb(230, 235, 243)|0px' /* v414 — 카드 안 보조 단추 #E6EBF3 */ && !res413.okErr
         && dk.length>=3 && +dk[0]>200 && +dk[1]>200 && Math.abs(+dk[2]-+dk[0])<40, 'v413 390px — 담아 둔 집 그림자 + 아이콘 36 · 부대비용 막대 로즈(v415) · 필터 칩 테 없음 흰 바탕 · 비교함 담기 아이콘(☆ 숨김) · 네이버 돋보기 · 지도 상세 시트 단추 흰 바탕 + 1px 선(v450) · 다크 「금리가 달라지면」 밝은 회색', JSON.stringify(res413));
    }
    // v414 — 실측(390 밝게): 지역 비교 칩 · 지역 시트 비교 칩 고른 상태 = 파란 안쪽 테 2px / 카드 안 보조 단추 회색 면 / 지도 상세 시트 — 이 가격으로 사면 면 · 알약 · 막대 8px · 거래가 흐름 건수 줄 바꿈 / 같은 자리에 알약 4개 → 2 · 3번째는 위아래로 비키고 4번째는 숨김 · 서로 안 겹침
    {
      const c414=await browser.newContext({viewport:{width:390,height:844}});const q=await c414.newPage();const e414=[];q.on('pageerror',e=>e414.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname==='oapi.map.naver.com')return route.fulfill({contentType:'text/javascript',body:FAKE_NAVER_338});if(u.hostname!=='yeongkkeul.test')return route.abort();
        if(u.pathname==='/api/apt-price'){return route.fulfill({json:{ok:true,items:[0,1,2,3,4,5,6,7].map(i=>({name:'검증단지'+(i%4),dong:['상도동','흑석동','사당동','대방동'][i%4],jibun:String(101+i%4),areaM2:84,amountMan:[15000,18000,19000,21000,16000,17000,20000,22000][i],buildYear:2015,floor:5,y:2026,m:11,d:1+i})),total:8}});}
        if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:false,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:20000,income:7000,sgg:'11590',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);});
      await q.waitForFunction(()=>DEAL.status!=='loading',null,{timeout:10000}).catch(()=>{}); await q.waitForTimeout(500);
      const r414=await q.evaluate(async()=>{const cs=(e,p)=>e?getComputedStyle(e,p||null):null;const out={};const wait=ms=>new Promise(r=>setTimeout(r,ms));
        window.yk208Navigate('map');await wait(1000);
        const rb=document.querySelector('[data-dd-region]');if(rb){rb.click();await wait(300);}
        const on=document.querySelector('#dealRegions .chip.is-on'),off=document.querySelector('#dealRegions .chip:not(.is-on)');out.regOn=on?cs(on).boxShadow+'|'+cs(on).backgroundColor:'-';out.regOff=off?cs(off).backgroundColor:'-';
        if(rb) rb.click();
        const mt=document.getElementById('dealMapTab');if(mt&&mt.getClientRects().length){mt.click();await wait(700);}
        const lab=[...document.querySelectorAll('#dealMap .yk-map-label')].find(b=>b.__ykDeal);const d=lab?lab.__ykDeal:null;if(d&&window.__ykMap&&window.__ykMap.focusKey){window.__ykMap.focusKey(dealSameKey(d));await wait(700);}
        const md=document.getElementById('dealMapDetail');
        if(md&&!md.hidden){const t=md.querySelector('[data-trend-open]');if(t){t.click();await wait(400);}
          const af=md.querySelector('.deal-afford'),bd=md.querySelector('.budget-delta'),wb=md.querySelector('.wf362 .wf-bar'),lb=md.querySelector('.yk-area li>b'),cb=md.querySelector('.cmp-save .cmp-btn');
          out.af=af?cs(af).backgroundColor+'|'+cs(af).borderTopWidth:'-';out.bd=bd?cs(bd).backgroundColor:'-';out.wb=wb?cs(wb).height:'-';out.lb=lb?cs(lb).display:'-';out.cb=cb?cs(cb).backgroundColor:'-';
          const cl=md.querySelector('.yk-sheet-close');if(cl)cl.click();await wait(300);} else out.md='closed';
        window.__ykMap.setLayer('area');await wait(400);
        const v=[...document.querySelectorAll('#dealMap .yk-map-group')].filter(b=>!b.hidden&&b.getClientRects().length);out.n=v.length;
        if(v.length>=4){for(let i=1;i<v.length;i++){v[i].style.left=v[0].style.left;v[i].style.top=v[0].style.top;}await wait(400);
          const vis=v.filter(b=>!b.classList.contains('is-crowd412'));out.visCss=v.filter(b=>getComputedStyle(b).visibility==='hidden').length;out.hid=v.filter(b=>b.classList.contains('is-crowd412')).length;
          const R=vis.map(b=>b.getBoundingClientRect());let ov=0;for(let i=0;i<R.length;i++)for(let j=i+1;j<R.length;j++){const a=R[i],c=R[j];if(a.left<c.right&&a.right>c.left&&a.top<c.bottom&&a.bottom>c.top)ov++;}out.ov=ov;out.vis=vis.length;
          window.__fakeMap._place();await wait(400);out.after=v.filter(b=>b.classList.contains('is-crowd412')).length;}
        return out;});
      await q.evaluate(()=>{openQ(2,'region');}); await q.waitForTimeout(400);
      const pick=async t=>q.evaluate(t=>{const e=[...document.querySelectorAll('#qSheet button.chip')].find(x=>x.textContent.trim().endsWith(t));if(e)e.click();return !!e;},t);
      await q.evaluate(()=>{const z=[...document.querySelectorAll('#qSheet .zonecard')].find(x=>x.textContent.trim()==='서울');if(z&&!z.classList.contains('is-on'))z.click();}); await q.waitForTimeout(300);
      await pick('성동구'); await q.waitForTimeout(300);
      r414.sheet=await q.evaluate(()=>{const c=document.querySelector('#qSheet .chip.is-cmp330'),o=document.querySelector('#qSheet .chip:not(.is-cmp330):not(.is-base330)');return (c?getComputedStyle(c).boxShadow:'-')+'|'+(o?getComputedStyle(o).backgroundColor:'-');});
      await c414.close();
      const SEL='rgb(36, 88, 255) 0px 0px 0px 2px inset';
      ok(r414.regOn.startsWith(SEL) && r414.regOn.endsWith('rgb(229, 237, 255)') && r414.regOff==='rgb(230, 235, 243)' && r414.sheet.startsWith(SEL) && r414.sheet.endsWith('rgb(230, 235, 243)')
         && r414.af==='rgb(246, 248, 252)|0px' && r414.bd==='rgba(0, 0, 0, 0)' /* v450 — 금액 알약 면 → 글자만 */ && r414.wb==='8px' && r414.lb==='block' && r414.cb==='rgb(255, 255, 255)' /* v450 — 카드 안 보조 단추 회색 면 → 흰 바탕 + 1px 선 */
         && r414.n>=4 && r414.vis===3 && r414.hid===r414.n-3 && r414.visCss>=r414.hid && r414.ov===0 && r414.after===0 && !e414.length,
         'v414 390px — 지역 비교 칩 · 지역 시트 비교 칩 고른 상태 파란 테 2px · 안 고른 칩 회색 면 #E6EBF3 · 지도 상세 시트(면 · 알약 · 막대 8px · 건수 줄 바꿈 · 비교함 담기 흰 바탕 + 1px 선(v450)) · 같은 자리에 알약 N개 → 3개(제자리 · 아래 · 위)만 두고 나머지 숨김 · 겹침 0 · 제자리면 숨김 없음', JSON.stringify(r414)+' '+e414.join('|'));
    }
    // v415 — 실측(390 터치 · 320 · 마우스 화면): ⑦ 1단계를 마치는 누름(무주택 · 지역을 나중에 「선택 완료」) 안에서 키보드 칸 초점 → 2단계 현금 칸 초점 · ✕로 닫으면 안 넘김 · 마우스 화면은 키보드 칸 안 씀
    //   ② 자금 · 지출 + 두 제목 밑 합계(같은 금액 = 총 필요 금액) ③ 지출 로즈 ⑤ 주담대 줄 단추 → 계산 기준 펼침/접힘 · 접힌 줄 감춤 ⑥ 「모두 쓰는 기준」 감춤 ④ 대표 거래 · 비교표 단지 머리 집 한 채 ① 비교표 알약 한 줄 · 「만」
    {
      const r415={};
      const items415=[{name:'검증단지가',dong:'검증동',jibun:'1',areaM2:84,amountMan:52000,buildYear:2010,floor:10,y:2026,m:10,d:20},{name:'검증단지나',dong:'검증동',jibun:'2',areaM2:59,amountMan:39000,buildYear:2015,floor:5,y:2026,m:10,d:12}];
      const cmp415=[{k:'a415',name:'검증단지A',dong:'검증동',lawd:'11590',areaM2:84,amountMan:42000,y:2026,m:10,d:3,floor:5,buildYear:2012},{k:'b415',name:'검증단지B',dong:'검증동',lawd:'11590',areaM2:59,amountMan:61000,y:2026,m:10,d:9,floor:7,buildYear:2015},{k:'c415',name:'검증단지C',dong:'검증동',lawd:'11590',areaM2:74,amountMan:31500,y:2026,m:9,d:21,floor:12,buildYear:2008}];
      const mk415=async(width,touch)=>{const c=await browser.newContext({viewport:{width,height:844},isMobile:touch,hasTouch:touch});const q=await c.newPage();const e=[];q.on('pageerror',x=>e.push(x.message));
        await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:items415,total:items415.length}});
          const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
        await q.addInitScript(v=>{try{localStorage.setItem('yk-compare-v1',v);}catch(x){}},JSON.stringify(cmp415));
        await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
        await q.evaluate(()=>{window.__f415=[];document.addEventListener('focusin',x=>window.__f415.push(x.target.id||x.target.tagName),true);});
        await q.locator('#welcomeStart232').click(); await q.waitForTimeout(300); return {c,q,e};};
      const region415=async(q,close=true)=>{await q.locator('#crows [data-mode="region"]').click();await q.waitForTimeout(450);await q.locator('#qSheet button',{hasText:'서울'}).first().click();await q.waitForTimeout(350);await q.locator('#qSheet button',{hasText:'성동구'}).first().click();await q.waitForTimeout(250);
        if(close){await q.locator('#qClose').click();await q.waitForTimeout(650);}};
      const st415=q=>q.evaluate(()=>({stage:window.__yk353.stage(),act:document.activeElement.id,f:window.__f415.join(',')}));
      { // A 지역 → 주택 시트 → 무주택
        const {c,q,e}=await mk415(390,true); await region415(q); await q.locator('#qSheet [data-house="none"]').first().tap(); await q.waitForTimeout(40);
        r415.aNow=await q.evaluate(()=>document.activeElement.id); await q.waitForTimeout(800); r415.a=await st415(q); r415.aErr=e.length;
        // ② ③ ⑤ ⑥ ④ 결과
        await q.evaluate(()=>{Object.assign(S,{cash:30000,income:8000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(1200);
        const T=()=>q.evaluate(()=>{const f=document.getElementById('flow358'),st=[...f.querySelectorAll(':scope>.f-step')].map(x=>x.textContent.trim()),j=f.querySelector(':scope>.f-join'),j2=f.querySelector(':scope>.f-join2'),lb=f.querySelector('.f-loan'),lt=document.getElementById('limitToggle'),box=document.getElementById('limitBox');
          const hero=document.getElementById('heroAmount').textContent.replace(/\s+/g,''),t1=j.querySelector('.f-total').textContent.replace(/\s+/g,''),t2=j2?j2.querySelector('.f-total').textContent.replace(/\s+/g,''):'';
          const bg=s=>getComputedStyle(document.querySelector(s)).backgroundImage, house=getComputedStyle(f.querySelector('.f-price .f-k'),'::before').backgroundImage, hd=document.querySelector('#heroDeals .hd-list li');
          return {st:st.join('|'),order:j.previousElementSibling.textContent.trim()+'>'+(j2&&j2.previousElementSibling.textContent.trim()),tot:t1===hero&&t2===hero&&/\d/.test(hero),
            p:bg('#flow358 .f-bar .p').includes('rgb(229, 72, 106)'),x:bg('#flow358 .f-bar .x').includes('rgb(246, 179, 194)'),
            lb:lb.tagName+'|'+lb.getAttribute('aria-expanded')+'|'+lb.getAttribute('aria-controls'),ltVis:!!lt.getClientRects().length,boxOpen:box.classList.contains('open'),note:!!document.getElementById('cashRemainderNote').getClientRects().length,
            hd:hd?getComputedStyle(hd,'::before').backgroundImage===house:'none'};});
        r415.closed=await T(); const lb415=async()=>{const b=q.locator('#flow358 button.f-loan'); if(await b.count()) await b.click(); else await q.locator('#flow358 .f-loan').click({timeout:3000}).catch(()=>{});};   /* 단추가 없으면(v414) 실패로 적고 멈추지 않음 */
        await lb415(); await q.waitForTimeout(400); r415.open=await T(); await lb415(); await q.waitForTimeout(300); r415.again=await T();
        await q.evaluate(()=>{S.noLoan=true;showResult(false);}); await q.waitForTimeout(600);
        r415.noLoan=await q.evaluate(()=>({lb:document.querySelector('#flow358 .f-loan').hidden,cls:document.getElementById('easyBalance').classList.contains('lb415')}));
        await q.evaluate(()=>{S.noLoan=false;Object.assign(S,{cash:20000,income:7000,sgg:'11590'});showResult(false);}); await q.waitForTimeout(500);
        await q.locator('[data-v208-tab="compare"]').click(); await q.waitForTimeout(700);
        r415.cmp=await q.evaluate(()=>{const ps=[...document.querySelectorAll('#cmpBody .cmp-pill,#cmpBody td .budget-delta')].filter(p=>p.getClientRects().length);const lh=p=>parseFloat(getComputedStyle(p).lineHeight);
          const house=getComputedStyle(document.documentElement).getPropertyValue('--ic-house').trim().slice(0,400);const g=[...document.querySelectorAll('#cmpBody tr.cmp-group .cmp-label256')].map(x=>getComputedStyle(x,'::before').backgroundImage.slice(0,400)===house?'house':'other');
          return {n:ps.length,one:ps.every(p=>p.getBoundingClientRect().height<=lh(p)+6),txt:ps.map(p=>p.textContent.trim()).join('|'),g};});
        r415.err=e.length; await c.close();
      }
      { // C 주택 먼저 → 지역을 나중에 「선택 완료」(v414는 「다음」을 눌러야 했음)
        const {c,q}=await mk415(390,true); await q.locator('#crows [data-mode="house"]').click(); await q.waitForTimeout(450); await q.locator('#qSheet [data-house="none"]').first().tap(); await q.waitForTimeout(900);
        await region415(q); await q.waitForTimeout(300); r415.c=await st415(q); await c.close();
      }
      { // D ✕로 닫음 — 넘기지 않음 · 키보드 칸 안 씀
        const {c,q}=await mk415(390,true); await region415(q,false); await q.locator('#qSheet [aria-label*="닫기"]').first().click(); await q.waitForTimeout(1300); r415.d=await st415(q); await c.close();
      }
      { // E 마우스 화면 — 키보드 칸 안 씀(v353 그대로 현금 칸)
        const {c,q}=await mk415(1264,false); await region415(q); await q.locator('#qSheet [data-house="none"]').first().click(); await q.waitForTimeout(900); r415.e=await st415(q); await c.close();
      }
      const R=r415, closedOK=/^\d?자금\|\d?지출$/.test(R.closed.st) && /^\d?자금>\d?지출$/.test(R.closed.order) /* 번호 동그라미(감춤)는 글자에 남음 */ && R.closed.tot && R.closed.p && R.closed.x && R.closed.lb==='BUTTON|false|limitBox' && !R.closed.ltVis && !R.closed.boxOpen && !R.closed.note && R.closed.hd===true;
      /* v416 — 누름 직후(40ms)에 이미 현금 칸 초점 = 같은 누름 안(아이폰 키보드 조건) · 보이지 않는 칸 없음 */
      ok(R.aNow==='main-cash' && R.a.stage===2 && R.a.act==='main-cash' && R.c.stage===2 && R.c.act==='main-cash' && R.d.stage===1 && !/main-cash/.test(R.d.f) && R.e.stage===2 && R.e.act==='main-cash' && !/kbProxy415/.test(R.a.f+R.c.f+R.e.f) && !R.aErr,
         'v415·v416 390px — 1단계를 마치는 누름 안에서 바로 2단계 · 현금 칸 초점(무주택 · 지역 나중 「선택 완료」 · 마우스 화면) · ✕는 안 넘김', JSON.stringify({a:R.a,aNow:R.aNow,c:R.c,d:R.d,e:R.e}));
      ok(closedOK && R.open.lb==='BUTTON|true|limitBox' && R.open.ltVis && R.open.boxOpen && R.again.lb==='BUTTON|false|limitBox' && !R.again.ltVis && R.noLoan.lb && !R.noLoan.cls
         && R.cmp.n>=6 && R.cmp.one && /만 부족/.test(R.cmp.txt) && /만 높음/.test(R.cmp.txt) && !/만원 (부족|여유|높음|낮음)/.test(R.cmp.txt) && R.cmp.g.join('|')==='other|house' /* 구입 자금 = 동전 · 단지 정보 = 집 한 채 */ && !R.err,
         'v415 390px — 「자금 · 지출」 · 두 제목 밑 합계 = 총 필요 금액 · 지출 로즈 · 주담대 줄 단추로 계산 기준 펼침/접힘(접힌 줄 감춤 · 대출 없으면 감추지 않음) · 「모두 쓰는 기준」 감춤 · 대표 거래 집 한 채 · 비교표 알약 한 줄 「만」 · 단지 머리 아이콘 ≠ 동전', JSON.stringify({closed:R.closed,open:R.open,again:R.again,noLoan:R.noLoan,cmp:R.cmp}).slice(0,2500));
    }
    // v416 — 실측(390): 홈 실거래 카드(큰 숫자 · 그래프 112 · 그러데이션 · 요약 문장에 비율 없음 · 대표 거래 목록 줄 모양 · 평 · 동 범위 덩어리 · 「사면」 줄 덩어리) · 지출 · 실거래 머리 아이콘 · 실거래 목록 이름 · 비교 탭 사족 · 무주택 아이콘
    {
      const items416=[{name:'래미안 옥수 리버젠',dong:'옥수동',jibun:'1',areaM2:84.8,amountMan:285000,buildYear:2010,floor:10,y:2026,m:10,d:20},{name:'옥수파크힐스101동~116동',dong:'옥수동',jibun:'2',areaM2:84.5,amountMan:284500,buildYear:2016,floor:5,y:2026,m:10,d:12},{name:'한남하이츠',dong:'옥수동',jibun:'4',areaM2:87.7,amountMan:280000,buildYear:1986,floor:3,y:2026,m:9,d:8},{name:'금호대우',dong:'금호동',jibun:'5',areaM2:59.9,amountMan:160000,buildYear:2000,floor:3,y:2026,m:9,d:8},{name:'금호자이',dong:'금호동',jibun:'7',areaM2:84,amountMan:330000,buildYear:2000,floor:3,y:2026,m:9,d:8}];
      const c416=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c416.newPage();const e416=[];q.on('pageerror',e=>e416.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:items416,total:items416.length}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.addInitScript(v=>{try{localStorage.setItem('yk-compare-v1',v);}catch(x){}},JSON.stringify([{k:'a416',name:'검증단지A',dong:'검증동',lawd:'11200',areaM2:84,amountMan:285000,y:2026,m:10,d:3,floor:5,buildYear:2012},{k:'b416',name:'검증단지B',dong:'검증동',lawd:'11200',areaM2:59,amountMan:261000,y:2026,m:10,d:9,floor:7,buildYear:2015}]));
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:290000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(1600);
      const r=await q.evaluate(()=>{const v=n=>getComputedStyle(document.documentElement).getPropertyValue('--ic-'+n).trim().slice(0,300),bi=(e,p)=>e?getComputedStyle(e,p||null).backgroundImage.slice(0,300):'';
        const steps=document.querySelectorAll('#flow358>.f-step'),hd=document.getElementById('heroDeals'),lis=[...hd.querySelectorAll('li[data-key]')];
        const rows=lis.map(li=>{const n=li.querySelector('.hd-nm').getBoundingClientRect(),a=li.querySelector('.hd-amt').getBoundingClientRect(),sb=li.querySelector('.hd-sub').getBoundingClientRect(),g=li.querySelector('.hd-budget-gap').getBoundingClientRect();
          return {sameRow:Math.abs(n.top-a.top)<8,subBelow:sb.top>=Math.max(n.bottom,a.bottom)-2,gapBelow:g.top>=sb.bottom-2,ic:getComputedStyle(li,'::before').content,py:/\d+평/.test(li.querySelector('.hd-sub').textContent),nm:li.querySelector('.hd-nm-t').innerHTML};});
        const st=document.getElementById('stat416'),ctx=document.getElementById('heroContext'),sv=document.querySelector('#mini363 svg'),fit=document.getElementById('heroFit408');
        return {bills:bi(steps[1],'::before')===v('bills'),chart:bi(document.querySelector('#easyMarket .m358'),'::before')===v('chart'),sub:getComputedStyle(hd,'::before').content,rows,
          stat:st&&!st.hidden?st.innerText.replace(/\s+/g,' '):'',ctx:ctx.innerText,svgH:sv?Math.round(sv.getBoundingClientRect().height):0,grad:sv?!!sv.querySelector('rect[fill="url(#u416)"]'):false,
          fit:fit?fit.querySelectorAll('.nw416').length:0,note:(document.querySelector('.sh233-note')||{}).textContent||''};});
      /* v418 — 「사면」 줄을 지우고 늦게 다시 만들어도 덩어리 처리가 붙는지(처음 관찰 대상에 없던 요소) */
      r.fitLate=await q.evaluate(async()=>{const f=document.getElementById('heroFit408');if(!f)return -1;const html=f.innerHTML.replace(/<span class="nw416">([^<]*)<\/span>/g,'$1').replace(/ class="nw416"/g,'');const par=f.parentNode,nx=f.nextSibling;f.remove();delete f.dataset.fit416;await new Promise(r=>setTimeout(r,150));const g=document.createElement('p');g.id='heroFit408';g.className='hero-fit408';g.innerHTML=html;par.insertBefore(g,nx);await new Promise(r=>setTimeout(r,300));return g.querySelectorAll('.nw416').length;});
      await q.locator('[data-v208-tab="map"]').click(); await q.waitForTimeout(1000);
      const lst=await q.evaluate(()=>[...document.querySelectorAll('#dealList .deal .nm')].map(n=>n.innerHTML).join('|'));
      await q.locator('[data-v208-tab="compare"]').click(); await q.waitForTimeout(800);
      const cmp=await q.evaluate(()=>({lead:(()=>{const e=document.querySelector('#cmpBody>.cmp-lead>small');return e?getComputedStyle(e).display:'none';})(),sm:[...document.querySelectorAll('#cmpBody .cmp-label256 small')].map(x=>x.textContent.trim()).join('|'),note:(document.querySelector('#cmpBody .cmp-note')||{}).textContent||''}));
      await c416.close();
      const R=r, rowsOK=R.rows.length>=3 && R.rows.every(x=>x.sameRow&&x.subBelow&&x.gapBelow&&(x.ic==='none'||x.ic==='normal')&&x.py) && R.rows.some(x=>/^옥수파크힐스$/.test(x.nm.replace(/<[^>]+>/g,'').trim())) /* v417 — 동 범위는 떼고 아파트 이름만 */;
      ok(R.bills && R.chart && (R.sub==='none'||R.sub==='normal') && rowsOK && /^\d+% 거래가 내 예상 집값 이하$/.test(R.stat) && !/예상 집값 이하/.test(R.ctx) && /최근 3개월/.test(R.ctx) && R.svgH===112 && R.grad && R.fit>=2 && R.fitLate>=2 && !/부대비용은 비교표에서/.test(R.note) && /막대/.test(R.note)
         && /(^|\|)옥수파크힐스(\||$)/.test(lst.replace(/<[^>]+>/g,'')) && !/\d{2,4}동/.test(lst.replace(/<[^>]+>/g,'')) && cmp.lead==='none' && /^부대비용 포함(\||$)/.test(cmp.sm) && !/내 현금과 비교/.test(cmp.sm) && !/담을 때의 실거래입니다/.test(cmp.note) && /참고용 예상치/.test(cmp.note) && !e416.length,
         'v416 390px — 지출 5만원권 · 실거래 그래프 아이콘 · 큰 숫자 「N% 거래가 내 예상 집값 이하」 · 요약 문장은 범위 · 기간만 · 그래프 112 · 그러데이션 · 대표 거래 = 이름 ··· 거래가 / 지역 · 평 / 알약(소제목 · 아이콘 없음) · (v417) 동 범위 뗀 아파트 이름(홈 · 목록) · 「사면」 줄 덩어리 · 사족 4곳 감춤(법적 안내 그대로)', JSON.stringify({R,lst:lst.slice(0,300),cmp}).slice(0,2500));
    }
    // v417 — 실측(390): 홈 · 담아 둔 집 · 비교함 줄 · 실거래 목록 · 비교 탭에서 보이는 글자에 「101동」 류가 없음 · 이름 칸 title은 원래 이름 · 비교함 저장 이름은 그대로
    {
      const it417=[{name:'옥수파크힐스101동~116동',dong:'옥수동',jibun:'2',areaM2:84.5,amountMan:284500,buildYear:2016,floor:5,y:2026,m:10,d:12},{name:'금호자이(101동)',dong:'금호동',jibun:'7',areaM2:84,amountMan:280000,buildYear:2000,floor:3,y:2026,m:9,d:8},{name:'래미안 옥수 리버젠',dong:'옥수동',jibun:'1',areaM2:84.8,amountMan:285000,buildYear:2010,floor:10,y:2026,m:10,d:20}];
      const c417=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c417.newPage();const e417=[];q.on('pageerror',e=>e417.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:it417,total:it417.length}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.addInitScript(v=>{try{localStorage.setItem('yk-compare-v1',v);}catch(x){}},JSON.stringify([{k:'a417',name:'옥수파크힐스101동~116동',dong:'옥수동',lawd:'11200',areaM2:84.5,amountMan:284500,y:2026,m:10,d:3,floor:5,buildYear:2016},{k:'b417',name:'래미안 옥수 리버젠',dong:'옥수동',lawd:'11200',areaM2:84.8,amountMan:285000,y:2026,m:10,d:9,floor:7,buildYear:2010}]));
      await q.goto('http://yeongkkeul.test/'); await q.evaluate(()=>document.fonts.ready);
      await q.evaluate(()=>{Object.assign(S,{cash:290000,income:30000,sgg:'11200',sido:'서울특별시',group:'seoul',houseStatus:'none',debtMonthly:0,lockedPrice:null});showResult(false);}); await q.waitForTimeout(1600);
      const vis=()=>q.evaluate(()=>{const out=[];const w=document.createTreeWalker(document.body,NodeFilter.SHOW_TEXT);let n;while((n=w.nextNode())){const p=n.parentElement;if(!p||/SCRIPT|STYLE/.test(p.nodeName)||!p.getClientRects().length)continue;if(/[가-힣A-Za-z)]\d{2,4}동|\(\d{2,4}동|\d{2,4}동\s*~/.test(n.nodeValue))out.push(n.nodeValue.trim().slice(0,40));}return out;});
      const r={home:await vis(),title:await q.evaluate(()=>{const t=[...document.querySelectorAll('#heroDeals .hd-nm[title],#heroDeals .hd-nm-t[title]')].map(e=>e.title).join('|');return t;}),names:await q.evaluate(()=>[...document.querySelectorAll('#heroDeals .hd-nm-t')].map(e=>e.textContent.replace(/\u200b/g,'').trim()).join('|'))};
      await q.locator('button[data-v208-tab="map"]').click(); await q.waitForTimeout(1000); r.list=await vis();
      await q.locator('button[data-v208-tab="compare"]').click(); await q.waitForTimeout(900); r.cmp=await vis();
      r.store=await q.evaluate(()=>{try{return JSON.parse(localStorage.getItem('yk-compare-v1'))[0].name;}catch(x){return '';}});
      await c417.close();
      ok(!r.home.length && !r.list.length && !r.cmp.length && /옥수파크힐스101동~116동/.test(r.title) && /(^|\|)옥수파크힐스(\||$)/.test(r.names) && /(^|\|)금호자이(\||$)/.test(r.names) && r.store==='옥수파크힐스101동~116동' && !e417.length,
         'v417 390px — 홈 · 실거래 목록 · 비교 탭에 보이는 단지 이름에 동 번호 없음 · title은 원래 이름 · 비교함 저장 이름 그대로', JSON.stringify(r).slice(0,1500));
    }
    // v419 — 실측: 문서를 다 읽기 전(첫 화면 요소가 처음 붙는 순간)에는 머리줄 밖이 감춰져 있고, 다 읽은 뒤에는 보임 · JS가 꺼지면 처음부터 보임
    {
      const c419=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c419.newPage();const e419=[];q.on('pageerror',e=>e419.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.addInitScript(()=>{window.__b419=null;const mo=new MutationObserver(()=>{const app=document.getElementById('app');if(!app||window.__b419)return;const kid=[...app.children].find(c=>!c.classList.contains('appbar'));const bar=app.querySelector('.appbar');
        if(kid&&bar){window.__b419={kid:getComputedStyle(kid).visibility,bar:getComputedStyle(bar).visibility,cls:document.documentElement.className};mo.disconnect();}});mo.observe(document,{childList:true,subtree:true});});
      await q.goto('http://yeongkkeul.test/'); await q.waitForTimeout(400);
      const r=await q.evaluate(()=>({early:window.__b419,done:document.documentElement.classList.contains('yk-boot-done'),now:getComputedStyle(document.getElementById('welcomeStart232')).visibility}));
      await c419.close();
      const c2=await browser.newContext({viewport:{width:390,height:844},javaScriptEnabled:false});const q2=await c2.newPage();
      await q2.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q2.goto('http://yeongkkeul.test/'); const nojs=await q2.evaluate(()=>{const app=document.getElementById('app');const kid=[...app.children].find(c=>!c.classList.contains('appbar'));return {cls:document.documentElement.className,vis:getComputedStyle(kid).visibility};}); await c2.close();
      ok(r.early && r.early.kid==='hidden' && r.early.bar==='visible' && /yk-boot/.test(r.early.cls) && !/yk-boot-done/.test(r.early.cls) && r.done && r.now==='visible' && !/yk-boot/.test(nojs.cls) && nojs.vis==='visible' && !e419.length,
         'v419 390px — 다 읽기 전 머리줄 밖 감춤(머리줄은 보임) · 다 읽은 뒤 첫 화면 보임 · JS 꺼짐이면 처음부터 보임', JSON.stringify({r,nojs}));
    }
    // v421 — 실측: 첫 화면 → 지역 → 무주택 → 현금 · 소득 → 대출 없음 → 결과 → 실거래 → 비교 동안 GA로 가는 사건 순서 · 값(금액 · 지역 코드)이 실리지 않음
    {
      const it421=[{name:'검증단지',dong:'옥수동',jibun:'1',areaM2:84,amountMan:40000,buildYear:2010,floor:5,y:2026,m:10,d:1}];
      const c421=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c421.newPage();const e421=[];q.on('pageerror',e=>e421.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:it421,total:1}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      /* GA 머리 스크립트가 gtag를 dataLayer.push로 만듦 → dataLayer에서 event만 읽음 */
      await q.goto('http://yeongkkeul.test/'); await q.waitForTimeout(300);
      await q.locator('#welcomeStart232').click(); await q.waitForTimeout(300);
      await q.locator('#crows [data-mode="region"]').click(); await q.waitForTimeout(400); await q.locator('#qSheet button',{hasText:'서울'}).first().click(); await q.waitForTimeout(300); await q.locator('#qSheet button',{hasText:'성동구'}).first().click(); await q.waitForTimeout(200); await q.locator('#qClose').click(); await q.waitForTimeout(600);
      await q.locator('#qSheet [data-house="none"]').first().click(); await q.waitForTimeout(700);
      await q.locator('#main-cash').fill('31234'); await q.locator('#main-income').fill('8765'); await q.waitForTimeout(200);
      await q.locator('#crows [data-mode="debt"]').click(); await q.waitForTimeout(400); await q.locator('#debtNone').click(); await q.waitForTimeout(500);
      await q.locator('#ctaBtn').click(); await q.waitForTimeout(1200);
      await q.locator('button[data-v208-tab="map"]').click(); await q.waitForTimeout(800); await q.locator('button[data-v208-tab="compare"]').click(); await q.waitForTimeout(500);
      const ev=await q.evaluate(()=>(window.dataLayer||[]).filter(x=>x&&x[0]==='event').map(x=>[x[1],JSON.stringify(x[2]||{})])); await c421.close();
      const names=ev.map(e=>e[0]+(e[1]!=='{}'?e[1]:'')).join(' ');
      const want=['flow_start','flow_stage{"stage":1}','flow_field{"field":"region"}','flow_stage{"stage":2}','flow_field{"field":"house"}','flow_field{"field":"cash"}','flow_field{"field":"income"}','flow_field{"field":"debt"}','result_view','tab_view{"tab":"map"}','tab_view{"tab":"compare"}'];
      let pos=0, inOrder=true; for(const w of want){ const i=names.indexOf(w,pos); if(i<0){inOrder=false;break;} pos=i; }
      ok(inOrder && !/31234|8765|11200|성동|검증단지/.test(names) && !e421.length, 'v421 390px — 흐름 사건이 순서대로(시작 → 1단계 → 지역 → 2단계 → 주택 → 현금 → 소득 → 대출 → 결과 → 실거래 → 비교) · 금액 · 지역 코드 · 단지 이름 안 실림', names.slice(0,900));
    }
    // v422 — 사례 글 4편의 숫자를 지금 엔진으로 다시 계산해 글 문구와 대조(정책 수치가 바뀌면 여기서 걸림) · 첫 화면 「자주 묻는 질문」 펼침
    {
      const c422=await browser.newContext({viewport:{width:390,height:844},isMobile:true,hasTouch:true});const q=await c422.newPage();const e422=[];q.on('pageerror',e=>e422.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        let file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!fs.existsSync(file)&&fs.existsSync(file+'.html'))file+='.html';if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.waitForTimeout(300);
      const got=await q.evaluate(V=>{const base={cash:null,income:null,noLoan:false,mciCovered:false,loanCap:null,houseStatus:'none',ownCount:1,disposePlan:false,debtMonthly:0,lockedPrice:null,interior:0};
        const keep={S:JSON.parse(JSON.stringify(S)),D:JSON.parse(JSON.stringify(D)),sim:SIM_RATE};const out={};
        for(const [name,cs] of Object.entries(V.cases)){Object.assign(S,base,cs.S);Object.assign(D,cs.D||{rate:RATE_DEFAULT,years:30,rateType:'variable',fixedYears:0});SIM_RATE=null;
          const c=ctx();const price=solveMaxPrice(man(S.cash),c);const r=calcCosts({...c,price});
          out[name]={price,loan:r.mortgageLoan,ltv:r.limits.LTV,dsr:r.limits.DSR,cut:r.roomCut,tax:r.tax,broker:r.brokerFee,total:r.totalNeeded,monthly:monthlyPaymentCalc(r.mortgageLoan,simRate(),D.years)};}
        Object.assign(S,keep.S);Object.assign(D,keep.D);SIM_RATE=keep.sim;return out;},V422);
      const krw=n=>{if(n===0)return '0원';const e=Math.floor(n/10000),r=n%10000;return e&&r?`${e}억 ${r.toLocaleString('en-US')}만원`:e?`${e}억원`:`${r.toLocaleString('en-US')}만원`;};
      const fm=(v,f)=>f==='T'?(v>=10000?Math.floor(v/100)*100:Math.floor(v/10)*10):f==='R'?Math.floor(v+0.5):Math.ceil(v-1e-9);
      const diff=V422.expect.filter(([pg,cs,fd,f,txt])=>krw(fm(got[cs][fd]/1e4,f))!==txt).map(([pg,cs,fd,f,txt])=>`${pg}:${cs}.${fd} 글 ${txt} ≠ 엔진 ${krw(fm(got[cs][fd]/1e4,f))}`);
      ok(!diff.length && Object.keys(got).length===Object.keys(V422.cases).length, 'v422 사례 글 숫자 '+V422.expect.length+'개 = 지금 계산 엔진 결과(사례 '+Object.keys(V422.cases).length+'개 재계산)', diff.slice(0,6).join(' | '));
      const f0=await q.evaluate(()=>{const d=document.getElementById('faq422');const r=d.getBoundingClientRect();return {open:d.open,vis:getComputedStyle(d).visibility,h:Math.round(r.height),bodyV:d.querySelector('.faq422-b').checkVisibility()};});
      await q.locator('#faq422 > summary').click(); await q.waitForTimeout(200);
      const f1=await q.evaluate(()=>{const d=document.getElementById('faq422');return {open:d.open,h:Math.round(d.getBoundingClientRect().height),sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth,ev:(window.dataLayer||[]).filter(x=>x&&x[0]==='event'&&x[1]==='faq_open').length};});
      await q.setViewportSize({width:320,height:700}); await q.waitForTimeout(150);
      const f2=await q.evaluate(()=>({sw:document.documentElement.scrollWidth,cw:document.documentElement.clientWidth}));
      await c422.close();
      ok(!f0.open && f0.h>=44 && f0.h<=64 && f0.bodyV===false && f1.open && f1.h>600 && f1.ev===1 && f1.sw<=f1.cw && f2.sw<=f2.cw && !e422.length,
         'v422 390px — 자주 묻는 질문 처음엔 접힘(한 줄 44~64px) · 누르면 펼침 · 펼침 사건 1번 · 390 · 320 가로 넘침 없음', JSON.stringify({f0,f1,f2,e422}));
    }
    // v423 — 사례 글 2편 숫자 = 지금 엔진 · 배우자 신용대출 월 104만원 = 계산기의 debtBulletParts(잔액 5,000 · 이자 20)
    {
      const c423=await browser.newContext({viewport:{width:390,height:844}});const q=await c423.newPage();const e423=[];q.on('pageerror',e=>e423.push(e.message));
      await q.route('**/*',async route=>{const u=new URL(route.request().url());if(u.hostname!=='yeongkkeul.test')return route.abort();if(u.pathname.startsWith('/api/'))return route.fulfill({json:{ok:true,items:[],total:0}});
        const file=path.resolve(ROOT,'.'+(u.pathname==='/'?'/index.html':u.pathname));if(!file.startsWith(ROOT+path.sep)||!fs.existsSync(file))return route.fulfill({status:404,body:''});return route.fulfill({path:file});});
      await q.goto('http://yeongkkeul.test/'); await q.waitForTimeout(300);
      const got=await q.evaluate(V=>{const base={cash:null,income:null,noLoan:false,mciCovered:false,loanCap:null,houseStatus:'none',ownCount:1,disposePlan:false,debtMonthly:0,lockedPrice:null,interior:0};
        const keep={S:JSON.parse(JSON.stringify(S)),D:JSON.parse(JSON.stringify(D)),sim:SIM_RATE};const out={};
        for(const [name,cs] of Object.entries(V.cases)){Object.assign(S,base,cs.S);Object.assign(D,cs.D||{rate:RATE_DEFAULT,years:30,rateType:'variable',fixedYears:0});SIM_RATE=null;
          const c=ctx();const price=solveMaxPrice(man(S.cash),c);const r=calcCosts({...c,price});
          out[name]={price,loan:r.mortgageLoan,ltv:r.limits.LTV,dsr:r.limits.DSR,cut:r.roomCut,tax:r.tax,broker:r.brokerFee,total:r.totalNeeded,monthly:monthlyPaymentCalc(r.mortgageLoan,simRate(),D.years)};}
        Object.assign(S,keep.S);Object.assign(D,keep.D);SIM_RATE=keep.sim;return {out,bullet:debtBulletParts({bulletBal:5000,bulletInt:20}).monthly};},V423);
      await c423.close();
      const krw=n=>{if(n===0)return '0원';const e=Math.floor(n/10000),r=n%10000;return e&&r?`${e}억 ${r.toLocaleString('en-US')}만원`:e?`${e}억원`:`${r.toLocaleString('en-US')}만원`;};
      const fm=(v,f)=>f==='T'?(v>=10000?Math.floor(v/100)*100:Math.floor(v/10)*10):f==='R'?Math.floor(v+0.5):Math.ceil(v-1e-9);
      const diff=V423.expect.filter(([pg,cs,fd,f,txt])=>krw(fm(got.out[cs][fd]/1e4,f))!==txt).map(([pg,cs,fd,f,txt])=>`${pg}:${cs}.${fd} 글 ${txt} ≠ 엔진 ${krw(fm(got.out[cs][fd]/1e4,f))}`);
      const c6=V423.cases.c6b&&V423.cases.c6b.S.debtMonthly;
      ok(!diff.length && got.bullet===104 && c6===got.bullet && !e423.length, 'v423 사례 글 숫자 '+V423.expect.length+'개 = 지금 계산 엔진 결과 · 신용대출 월 104만원 = debtBulletParts', diff.slice(0,6).join(' | ')+' bullet='+got.bullet);
    }
    ok(!errors.length,'v321 브라우저 JavaScript 실행 오류 없음',errors.join('\n'));
  }finally{await browser.close();}
}

console.log(`\n${pass}개 통과 · ${fail}개 실패`);
process.exit(fail ? 1 : 0);
