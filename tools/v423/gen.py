# v423 — 사례 글 2편(갈아타기 · 배우자 신용대출) 생성기. 도우미는 tools/v422/gen.py와 같음. 숫자는 모두 엔진 결과(tools/v422/engine.mjs + tools/v423/cases.json).
# 다시 만들 때(정책 수치가 바뀌어 tests/check.mjs 「v423 사례 글 숫자」가 실패하면):
#   1) node tools/v422/engine.mjs <저장소> tools/v423/cases.json > /tmp/out.json   (YK_PLAYWRIGHT_PATH · YK_CHROMIUM_PATH 와 같은 경로를 엔진 파일 안에서 고쳐 씀)
#   2) python3 -I tools/v423/gen.py <저장소> /tmp/out.json /tmp/expect.json      → 사례 글 2편을 덮어씀
#   2-1) node tools/dark.mjs  (다크 덩어리 다시 생성)
#   3) tests/check.mjs 의 `const V423 = …` 를 /tmp/expect.json 내용으로 바꾸고, 글의 설명 문장(「LTV가 먼저 닿습니다」 등)이 새 숫자와 맞는지 사람이 읽는다(assert가 일부를 막음).
import json, math, re, sys, html as H
ROOT, OUT, EXP = sys.argv[1], sys.argv[2], sys.argv[3]
R = {c['name']: c for c in json.load(open(OUT))}
EXPECT = []   # [page, case, field, fmt, text]
PAGE = ['']

def raw(case, field):
    c = R[case]
    if field == 'price': v = c['price']
    elif field == 'monthly': v = c['monthly']
    else:
        key = {'loan':'mortgageLoan','ltv':'limits.LTV','dsr':'limits.DSR','cut':'roomCut','tax':'tax','broker':'brokerFee','total':'totalNeeded'}[field]
        v = c['costs'][key]
    return v / 1e4   # 만원

def krw(n):
    n = int(n)
    if n == 0: return '0원'
    e, r = divmod(n, 10000)
    if e and r: return f'{e}억 {r:,}만원'
    if e: return f'{e}억원'
    return f'{r:,}만원'

def fmt(v, f):
    if f == 'T':   # 표: 1억 이상 100만 아래 버림, 1억 미만 10만 아래 버림
        n = math.floor(v / 100) * 100 if v >= 10000 else math.floor(v / 10) * 10
    elif f == 'R': n = math.floor(v + 0.5)       # 따라가기: 만원 반올림
    elif f == 'M': n = math.ceil(v - 1e-9)       # 월 상환액: 만원 아래 올림
    return n

def F(case, field, f='T', pre=''):
    n = fmt(raw(case, field), f)
    t = (pre + krw(n))
    EXPECT.append([PAGE[0], case, field, f, krw(n)])
    return t

def N(case, field, f='T'):
    return fmt(raw(case, field), f)

def basis(case):
    return {'LTV':'LTV','DSR':'DSR'}.get(R[case]['costs']['binding'], R[case]['costs']['binding'])

tpl = open(f'{ROOT}/budget-examples.html', encoding='utf-8').read()
HEAD_END = tpl.index('</head>') + len('</head>')
head_tpl = tpl[:HEAD_END]
dark = tpl[tpl.index('<style id="v401-dark">'):]

COND_BASE = '''<li>은행 주택담보대출 · 원리금균등상환 30년 · 기존 대출 없음 · 정책대출(디딤돌·보금자리론 등) 제외</li>
<li>한도 계산용 스트레스 금리: 수도권 3.0%p · 그 외 지역 0.75%p(변동금리 기준)</li>
<li>방공제(소액임차보증금) 차감 · 보증보험(MCI·MCG) 미가입{mci}</li>
<li>중개보수 상한요율(부가세 포함) · 법무사·등기비 65만원 · 인테리어·이사비 제외 · 전용 85㎡ 이하 · 생애최초 취득세 감면 미반영</li>'''
NOTICE = '<p class="notice">영끌계산기는 입력한 조건으로 계산한 참고용 예상 금액을 보여 주는 도구입니다. 대출을 주선·알선·중개하거나 대출상품을 연결하지 않습니다. 실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</p>\n<a class="cta" href="/">내 조건으로 계산하기 →</a></main>\n<footer><p>업데이트 2026.12.01 · 운영 noahchoi · <a href="mailto:myhomerealprice@gmail.com">myhomerealprice@gmail.com</a></p><nav aria-label="바닥 안내"><a href="/about">서비스 소개</a><a href="/privacy">개인정보처리방침</a></nav></footer>'
HEADER = '<body><header><a class="site-brand" href="/" aria-label="영끌계산기 계산기로 가기"><span class="site-mark" aria-hidden="true"></span><strong>영끌계산기</strong></a><nav aria-label="사이트 안내"><a href="/">계산기</a><a href="/guide">계산 방법</a><a href="/articles">글 목록</a><a href="/about">소개·문의</a></nav></header><main>\n\n'
SRC_LTV = '<p class="src">출처: 국토교통부 보도참고자료 「투기과열지구 및 조정대상지역 추가 지정」(2026.6.30) 참고1 「규제지역 지정효과」 · 확인일 2026.8.19. 수도권 비규제지역 비율: 금융위원회 보도자료 「수도권 중심의 가계부채 관리 강화 방안」(2025.6.27) · 확인일 2026.10.27. 집값 구간별 상한: 관계부처 합동 「10·15 주택시장 안정화 대책」(2025.10.15) · 확인일 2026.8.6.</p>'
SRC_DSR = '<p class="src">출처: 금융위원회 보도자료 「3단계 스트레스 DSR 시행방안 확정·발표」(2025.5.20 · 7.1 시행) · 관계부처 합동 「10·15 주택시장 안정화 대책」(2025.10.15) — 수도권·규제지역 주담대 스트레스 금리 3.0% · 금융위원회 스트레스 DSR 행정지도 변경(2026.6.18 예고 · 은행연합회 2026.6.30 발표) — 지방 0.75%p 2026년 말까지 · 확인일 2026.10.27.</p>'
SRC_ROOM = '<p class="src">출처: 주택임대차보호법 시행령 제10조 제1항 · 「주택관련 담보대출 등에 대한 리스크관리 세부기준」 제1장 2호 나목 · 4호(국가법령정보센터 별표 원문) · 확인일 2026.11.01.</p>'
SRC_COST = '<p class="src">출처: 지방세법 제11조·제13조의2 및 시행령 · 지방세특례제한법 제36조의3(생애최초 주택 취득세 감면) · 확인일 2026.9.16. 중개보수: 공인중개사법 시행규칙 별표1 및 서울특별시 주택 중개보수 등에 관한 조례 · 확인일 2026.8.5.</p>'
SRC_RATE = '<p class="src">출처: 금융위원회 보도자료 「3단계 스트레스 DSR 시행방안 확정·발표」(2025.5.20) &lt;표3&gt; 혼합형·주기형 주담대의 스트레스 금리 적용비율 · 확인일 2026.10.27. 금리 수준: 은행연합회 소비자포털 가계대출금리 비교공시.</p>'

def page(slug, eyebrow, h1, desc, lead, body, related):
    title = f'{h1} | 영끌계산기'
    h = head_tpl
    h = re.sub(r'<title>[^<]*</title>', '<title>' + H.escape(title, quote=False) + '</title>', h, 1)
    h = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{H.escape(desc)}">', h, 1)
    h = h.replace('https://www.myhome-price.com/budget-examples', f'https://www.myhome-price.com/{slug}')
    h = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{H.escape(title)}">', h, 1)
    h = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{H.escape(desc)}">', h, 1)
    ld = {"@context":"https://schema.org","@type":"Article","headline":h1,"description":desc,"inLanguage":"ko-KR","mainEntityOfPage":f"https://www.myhome-price.com/{slug}","image":"https://www.myhome-price.com/og-image.png","author":{"@type":"Organization","name":"영끌계산기","url":"https://www.myhome-price.com/about"},"publisher":{"@type":"Organization","name":"영끌계산기","url":"https://www.myhome-price.com/"},"dateModified":"2026-12-01","datePublished":"2026-12-01"}
    h = re.sub(r'<script type="application/ld\+json">[\s\S]*?</script>', '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(',',':')) + '</script>', h, 1)
    rel = '<section class="related"><h2>함께 읽기</h2>' + ''.join(f'<a href="/{s}">{t}</a>' for s, t in related) + '</section>'
    out = h + HEADER + f'<p class="eyebrow">{eyebrow}</p>\n<h1>{h1}</h1>\n<p class="lead">{lead}</p>\n<p class="meta">작성 2026.12.01 · 정책 기준일 2026년 8월 13일</p>\n\n' + body + '\n\n' + rel + '\n\n' + NOTICE + dark
    open(f'{ROOT}/{slug}.html', 'w', encoding='utf-8').write(out)
    assert 'budget-examples' not in h, slug

def row(cells, labels):
    tds = ''.join((f'<td>{c}</td>' if i == 0 else f'<td class="num" data-label="{labels[i]}">{c}</td>') for i, c in enumerate(cells))
    return f'<tr>{tds}</tr>'

def table(heads, rows, compact=False):
    th = ''.join((f'<th>{x}</th>' if i == 0 else f'<th class="num">{x}</th>') for i, x in enumerate(heads))
    return f'<div class="scroll"><table class="stack{" compact" if compact else ""}"><thead><tr>{th}</tr></thead><tbody>\n' + '\n'.join(row(r, heads) for r in rows) + '\n</tbody></table></div>'

def cell(case, extra=True):
    s = f'<b>{F(case,"price")}</b>'
    if extra: s += f'<br><span class="meta">대출 {F(case,"loan")} · {basis(case)}</span>'
    return f'<span>{s}</span>'

SRC_SWITCH = '<p class="src">출처: 금융위원회 보도자료 「수도권 중심의 가계부채 관리 강화 방안」(2025.6.27 · 6.28 시행) — 수도권·규제지역 1주택자 추가 구입 LTV 0%, 처분조건부 6개월 약정, 6개월 전입 의무 · 국토교통부 보도참고자료 「투기과열지구 및 조정대상지역 추가 지정」(2026.6.30) 참고1 — 규제지역 무주택·처분조건부 40% · 확인일 2026.10.27.</p>'
SRC_SWTAX = '<p class="src">출처: 지방세법 제11조 · 제13조의2(주택 취득 등 중과) · 지방세법 시행령 제28조의5(일시적 2주택) · 확인일 2026.8.23.</p>'
SRC_COUPLE = '<p class="src">출처: 금융감독원 「은행업감독업무시행세칙」 &lt;별표18&gt; 주택관련 담보대출 등에 대한 리스크관리 세부기준 제2장 9.(연소득의 산정) 나목·라목 · 확인일 2026.10.31. 금융위원회 「가계부채 관리 강화방안 주요 Q&amp;A」(2021.10.26) — 일시상환 신용대출 DSR 산정만기 5년 · 금융위원회 「3단계 스트레스 DSR 시행방안」 — 신용대출은 잔액 1억원 초과 시에만 스트레스 금리 적용 · 확인일 2026.9.16.</p>'
COND_NODEBT = COND_BASE.replace(' · 기존 대출 없음', '')
TITLES = {
 'switch-home-timing': '1주택자 갈아타기 — 먼저 팔까, 사고 나서 팔까',
 'couple-credit-case': '맞벌이인데 배우자에게 신용대출이 있다면 — 합산·단독·먼저 갚기 비교',
}
def T_(c, f='price'): return N(c, f, 'T')

# ───────────── 5. 갈아타기 ─────────────
PAGE[0] = 'switch-home-timing'
assert R['s5b']['costs']['mortgageLoan'] == 0 and R['s5gb']['costs']['mortgageLoan'] == 0
assert R['s5a']['costs']['binding'] == 'LTV' and all(R[k]['costs']['binding'] == 'DSR' for k in ('s5n7','s5n9','s5n11','s5ga'))
assert R['s5n7']['costs']['mortgageLoan'] == R['s5n9']['costs']['mortgageLoan'] == R['s5n11']['costs']['mortgageLoan']
assert R['s5n11']['price'] < 150000 * 1e4   # 15억 아래 — 구간 상한 6억 안 닿음
tax_b = N('s5b','tax','T'); assert 0.075 < raw('s5b','tax') / raw('s5b','price') < 0.09   # 8% + 지방교육세
b5 = f'''<section id="assume"><h2>계산 조건</h2>
<p>서울에 집이 한 채 있는 사람이 같은 서울에서 집을 옮기는 경우입니다. 새 집을 언제 사느냐(지금 집을 팔기 전인지 후인지)에 따라 대출 비율과 취득세가 달라집니다.</p>
<ul>
<li>지역: 서울(규제지역) · 지금 집 1채 · 연 소득 9,000만원 · 변동금리 연 5.4%</li>
<li>잔금 때 쓸 수 있는 현금(예금 등): 4억원 — 지금 집을 판 돈은 따로 셈</li>
{COND_BASE.format(mci='')}
</ul>
<p>집값과 대출은 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다. 월 상환액은 만원 아래를 올려 적었습니다.</p></section>

<section id="answer"><h2>1. 세 가지 순서</h2>
{table(['순서','살 수 있는 집값','취득세'], [['팔지 않고 산다(2주택)', cell('s5b'), F('s5b','tax')], ['사고 나서 6개월 안에 판다(처분조건부)', cell('s5a'), F('s5a','tax')], ['먼저 팔고 산다(무주택 · 현금 9억원)', cell('s5n9'), F('s5n9','tax')]])}
<p>같은 사람인데 순서에 따라 살 수 있는 집값이 {F('s5b','price')}에서 {F('s5n9','price')}까지 달라집니다. 「먼저 팔고 산다」는 지금 집을 팔아 손에 남는 돈을 5억원으로 놓고, 잔금 현금 4억원과 합친 9억원으로 계산했습니다. 남는 돈은 매매가에서 지금 집의 대출 상환, 세금, 중개보수 등을 뺀 금액이라 사람마다 다릅니다(4번에서 바꿔 봅니다).</p></section>

<section id="keep"><h2>2. 팔지 않고 사면 — 대출 0원 · 취득세 8%</h2>
<p>1주택자가 지금 집을 팔지 않고 서울에서 한 채를 더 사면 집값 기준 비율(LTV)이 0%라 주택담보대출을 받을 수 없습니다. 새 집을 산 뒤 2주택이 되고 서울은 조정대상지역이라 취득세도 8%(지방교육세 별도)로 무거워집니다.</p>
<p>그래서 잔금 현금 4억원으로 살 수 있는 집값은 {F('s5b','price')}이고, 취득세만 {F('s5b','tax')}입니다. 집값의 8% 남짓이 세금으로 나가는 셈입니다.</p>
{SRC_SWITCH}
{SRC_SWTAX}</section>

<section id="dispose"><h2>3. 사고 나서 6개월 안에 판다 — 무주택자와 같은 40%</h2>
{table(['기준','계산','한도'], [['집값 기준(LTV)', f'집값 × 40%(규제지역 처분조건부)', F('s5a','ltv')], ['소득 기준(DSR)', '연 소득의 40%를 연 8.4%·30년으로 갚는 원금', F('s5a','dsr')], ['집값 구간별 상한', '집값 15억원 이하', '6억원'], ['대출', '가장 작은 한도 − 방공제 5,500만원', '<b>'+F('s5a','loan')+'</b>']])}
<p>대출받은 날부터 6개월 안에 지금 집을 팔기로 약정하면(처분조건부 1주택자) 무주택자와 같은 40%가 적용되고, 취득세도 1주택 세율(1~3%)로 계산합니다. 살 수 있는 집값은 {F('s5a','price')}, 취득세는 {F('s5a','tax')}입니다.</p>
<p>이 순서에서는 집값 기준 한도({F('s5a','ltv')})가 소득 기준({F('s5a','dsr')})보다 훨씬 작아, 소득이 9,000만원이어도 대출은 {F('s5a','loan')}에 그칩니다. 지금 집을 판 돈은 새 집 잔금일 뒤에 들어오므로 잔금에는 쓸 수 없다고 보고 계산했습니다. 매달 갚는 돈은 약 {F('s5a','monthly','M')}입니다.</p>
<p>수도권·규제지역에서 대출로 집을 사면 6개월 안에 새 집으로 전입해야 합니다. 처분으로 보는 시점과 증빙은 금융회사 약정을 따릅니다.</p></section>

<section id="sellfirst"><h2>4. 먼저 판다 — 판 돈이 얼마 남느냐에 따라</h2>
<p>지금 집을 먼저 팔면 새 집을 살 때는 무주택입니다. 판 돈을 잔금에 쓸 수 있어 현금이 커집니다. 손에 남는 돈을 3억원 · 5억원 · 7억원으로 바꿨습니다.</p>
{table(['판 돈 + 잔금 현금','살 수 있는 집값','월 상환액'], [['3억원 + 4억원 = 7억원', cell('s5n7'), F('s5n7','monthly','M')], ['5억원 + 4억원 = 9억원', cell('s5n9'), F('s5n9','monthly','M')], ['7억원 + 4억원 = 11억원', cell('s5n11'), F('s5n11','monthly','M')]])}
<p>세 경우 모두 소득 기준(DSR)이 한도를 정해 대출은 {F('s5n9','loan')}으로 같습니다. 현금이 2억원 늘 때마다 집값은 그보다 조금 덜 오르는데, 늘어난 집값에 취득세(9억원 초과는 3%)와 중개보수가 붙기 때문입니다. 세 경우 모두 집값이 15억원 아래라 구간별 상한(6억원)은 닿지 않습니다.</p>
<p>먼저 팔면 새 집에 들어가기 전까지 따로 살 곳이 필요할 수 있고, 반대로 사고 나서 팔면 6개월 안에 팔리지 않을 때의 약정 조건을 확인해야 합니다. 이 글의 계산은 두 경우의 비용(임시 거주비, 약정 위반 시 조치)을 넣지 않았습니다.</p></section>

<section id="gyeonggi"><h2>5. 새 집이 수도권 비규제지역이라면 — 고양 덕양구</h2>
{table(['순서','살 수 있는 집값','취득세'], [['팔지 않고 산다(2주택)', cell('s5gb'), F('s5gb','tax')], ['사고 나서 6개월 안에 판다', cell('s5ga'), F('s5ga','tax')]])}
<p>수도권 비규제지역도 1주택자가 집을 팔지 않고 사면 집값 기준 비율이 0%라 대출이 없습니다. 다만 조정대상지역이 아니라 2주택이 되어도 취득세는 1주택 세율로 계산되어 {F('s5gb','tax')}입니다.</p>
<p>6개월 안에 팔기로 하면 비율이 70%로 올라, 이번에는 소득 기준(DSR)이 한도를 정합니다. 대출 {F('s5ga','loan')}, 살 수 있는 집값 {F('s5ga','price')}으로 서울 처분조건부({F('s5a','price')})보다 높습니다.</p>
{SRC_LTV}
{SRC_DSR}</section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>지금 집을 팔 때의 양도소득세(일시적 2주택 특례 등)는 이 계산에 넣지 않았습니다. 국세청이나 세무 전문가에게 확인이 필요합니다.</li>
<li>취득세 일시적 2주택(3년 안에 종전 집 처분)과 대출 처분조건부(6개월)는 기한이 다릅니다. 자세한 내용은 갈아타기 해설 글에 있습니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('switch-home-timing', '사례로 보는 계산', TITLES['switch-home-timing'],
     '서울 1주택자(잔금 현금 4억원·연 소득 9,000만원)가 집을 갈아탈 때, 팔지 않고 사기·처분조건부로 사기·먼저 팔고 사기에 따라 살 수 있는 집값과 대출·취득세가 어떻게 달라지는지 계산기와 같은 엔진으로 계산했습니다.',
     '집이 한 채 있는 사람이 집을 옮길 때는 「먼저 팔지, 사고 나서 팔지」에 따라 대출 비율과 취득세가 모두 바뀝니다. 같은 사람을 세 가지 순서로 계산했습니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b5, [('switch-home','1주택자가 집을 갈아탈 때'),('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('buying-costs','집값 말고 드는 돈 — 취득세·중개보수·등기비'),('regulated-area','규제지역은 어디인가 — 서울 25개 구·경기 15곳'),('cash-rich-low-income','현금은 많은데 소득이 적을 때 — 소득 기준이 대출을 정하는 구간')])

# ───────────── 6. 배우자 신용대출 ─────────────
PAGE[0] = 'couple-credit-case'
assert R['c6b']['costs']['existingAnnual'] == 104 * 12 * 1e4 and R['c6d']['costs']['existingAnnual'] == 20 * 12 * 1e4
assert R['c6b']['costs']['binding'] == 'DSR' and R['c6a']['costs']['binding'] == 'DSR' and R['c6c']['costs']['binding'] == 'LTV'
assert R['c6f']['costs']['mortgageLoan'] == 0
assert N('c6b','dsr','R') == 30103
up_pay = T_('c6c') - T_('c6b'); up_couple = T_('c6b') - T_('c6a'); over = T_('c6d') - T_('c6b')
mo_b, mo_c = N('c6b','monthly','M'), N('c6c','monthly','M')
b6 = f'''<section id="assume"><h2>계산 조건</h2>
<p>서울에서 첫 집을 사는 맞벌이 부부입니다. 배우자에게 이자만 내고 있는 신용대출이 있습니다. 소득을 합칠지, 한 사람 소득으로만 신청할지, 신용대출을 먼저 갚을지에 따라 결과를 비교했습니다.</p>
<ul>
<li>지역: 서울 · 생애최초 · 모아둔 현금 3억원 · 변동금리 연 5.4%</li>
<li>본인 연 소득 6,000만원 · 기존 대출 없음 / 배우자 연 소득 4,000만원 · 신용대출 잔액 5,000만원(만기일시상환 · 이자 월 20만원)</li>
{COND_NODEBT.format(mci='')}
</ul>
<p>집값과 대출은 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다. 3번 따라가기는 만원 아래를 반올림했고, 월 상환액은 만원 아래를 올려 적었습니다.</p></section>

<section id="credit"><h2>1. 배우자 신용대출은 DSR에 월 104만원으로 들어갑니다</h2>
<p>이자만 내는 신용대출도 DSR을 계산할 때는 원금을 5년(60개월)에 나눠 갚는 것으로 봅니다. 5,000만원 ÷ 60개월은 약 83만원이고, 영끌계산기는 만원 단위로 올려 84만원으로 봅니다. 여기에 실제 이자 20만원을 더한 <strong>월 104만원, 연 1,248만원</strong>이 기존 대출 상환액이 됩니다.</p>
<p>실제로 매달 나가는 돈은 이자 20만원뿐이지만, 한도 계산에는 그 다섯 배 넘는 금액이 들어갑니다. 소득을 합쳐 신청하면 배우자 명의 대출도 함께 넣어야 합니다.</p>
{SRC_COUPLE}</section>

<section id="answer"><h2>2. 네 가지 방법</h2>
{table(['방법','넣은 값','살 수 있는 집값'], [['본인 단독', '소득 6,000만원 · 대출 없음', cell('c6a')], ['배우자 단독', '소득 4,000만원 · 월 104만원', cell('c6f')], ['부부 합산', '소득 1억원 · 월 104만원', cell('c6b')], ['합산 · 신용대출을 현금으로 먼저 갚음', '현금 2억 5,000만원 · 소득 1억원 · 대출 없음', cell('c6c')]], compact=True)}
<p>합산하면 본인 단독보다 {krw(up_couple)} 높습니다. 배우자 소득 4,000만원이 더해지지만 신용대출 연 1,248만원이 함께 빠지기 때문에, 늘어나는 폭이 소득만큼 크지는 않습니다. 배우자 단독으로는 소득 기준 한도가 방공제보다 작아 대출이 0원입니다.</p>
<h3>신용대출을 먼저 갚으면 현금이 줄어도 집값이 오릅니다</h3>
<p>모아둔 현금 중 5,000만원으로 신용대출을 갚고 남은 2억 5,000만원으로 계산하면 살 수 있는 집값은 {F('c6c','price')}입니다. 갚지 않았을 때({F('c6b','price')})보다 {krw(up_pay)} 높습니다. 소득 기준 한도가 {F('c6b','dsr')}에서 {F('c6c','dsr')}으로 늘어, 한도를 정하는 기준이 소득(DSR)에서 집값(LTV)으로 바뀌었습니다.</p>
<p>신용대출을 중도에 갚을 때의 수수료와, 갚은 뒤 다시 쓸 수 있는지(마이너스통장 한도 유지 여부 등)는 금융회사마다 다릅니다.</p></section>

<section id="walk"><h2>3. 부부 합산 한도를 따라가 보면</h2>
{table(['단계','계산','금액'], [['1년 원리금 상한', '연 소득 1억원 × 40%', '4,000만원'], ['배우자 신용대출', '월 104만원 × 12개월', '1,248만원'], ['새 주택담보대출에 쓸 수 있는 몫', '4,000만원 − 1,248만원', '2,752만원'], ['소득 기준 한도', '연 2,752만원을 연 8.4%·30년으로 갚는 원금', F('c6b','dsr','R')], ['대출', '소득 기준 한도 − 방공제 5,500만원', '<b>'+F('c6b','loan','R')+'</b>']])}
<p>집값 기준 한도({F('c6b','ltv','R')})는 이보다 커서 쓰이지 않습니다. 한도 계산 금리 8.4%는 실제 금리 5.4%에 스트레스 금리 3.0%p를 더한 값입니다. 신용대출은 잔액이 1억원 이하라 스트레스 금리가 붙지 않습니다.</p>
{SRC_DSR}</section>

<section id="wrong"><h2>4. 이자만 넣으면 한도가 실제보다 크게 나옵니다</h2>
{table(['넣은 기존 대출','살 수 있는 집값'], [['월 104만원(원금 5년 + 이자)', cell('c6b')], ['월 20만원(이자만)', cell('c6d')], ['참고: 배우자 대출이 없을 때', cell('c6e')]])}
<p>배우자 신용대출을 매달 내는 이자 20만원으로만 넣으면 집값이 {F('c6d','price')}으로, 규정대로 넣었을 때보다 {krw(over)} 높게 나옵니다. 영끌계산기에서는 기존 대출의 「이자만 내는 신용대출·마이너스통장이 있나요?」에 잔액과 이자를 넣으면 월 104만원으로 계산합니다.</p></section>

<section id="pay"><h2>5. 매달 나가는 돈</h2>
<p>부부 합산으로 신용대출을 그대로 두면 주택담보대출 월 상환액 약 {F('c6b','monthly','M')}에 신용대출 이자 20만원이 더해져 매달 약 {mo_b + 20}만원이 나갑니다. 신용대출을 먼저 갚으면 주택담보대출이 커져 월 상환액이 약 {F('c6c','monthly','M')}입니다. 실제 금리 5.4%·30년 원리금균등 기준이며, 신용대출 만기에 원금을 갚는 돈은 넣지 않았습니다.</p></section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>합산하는 배우자 소득은 증빙소득·신고소득으로 한정되고, 소득 종류별 인정 방식은 금융회사 심사 기준을 따릅니다.</li>
<li>마이너스통장은 쓴 금액이 아니라 한도 금액을 기준으로 DSR에 들어갑니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('couple-credit-case', '사례로 보는 계산', TITLES['couple-credit-case'],
     '서울 생애최초 맞벌이 부부(현금 3억원·본인 6,000만원·배우자 4,000만원, 배우자 신용대출 5,000만원)가 소득 합산·단독 신청·신용대출 먼저 갚기에 따라 살 수 있는 집값이 어떻게 달라지는지 계산기와 같은 엔진으로 계산했습니다.',
     '배우자에게 이자만 내는 신용대출이 있으면, 소득을 합쳐 신청할 때 그 대출도 원금까지 갚는 것으로 계산됩니다. 합산·단독·먼저 갚기 중 어느 쪽이 얼마나 다른지 같은 부부로 계산했습니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b6, [('couple-income','맞벌이 부부 소득 합산 — 한도와 배우자 대출'),('existing-debt','신용대출·마이너스통장이 있으면 한도는 얼마나 줄어드나요'),('newlywed-first-home','신혼부부 생애최초, 현금 3억·합산 소득 1억 2천이면 얼마짜리 집을 살 수 있을까'),('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('guide','계산 방법과 결과 읽기')])

seen, uniq = set(), []
for e in EXPECT:
    k = tuple(e)
    if k not in seen: seen.add(k); uniq.append(e)
import os
CS = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'cases.json')))
cases = {e[1]: {'S': next(c for c in CS if c['name'] == e[1])['S'], 'D': None} for e in uniq}
json.dump({'cases': cases, 'expect': uniq}, open(EXP, 'w'), ensure_ascii=False)
print(len(uniq), 'expectations')
