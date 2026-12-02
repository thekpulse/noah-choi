# v422 — 사례 글 4편 생성기. 숫자는 모두 qa/v422out.json(계산 엔진 실행 결과)에서 가져온다.
# 다시 만들 때(정책 수치가 바뀌어 tests/check.mjs 「v422 사례 글 숫자」가 실패하면):
#   1) node tools/v422/engine.mjs <저장소> tools/v422/cases.json > /tmp/out.json   (YK_PLAYWRIGHT_PATH · YK_CHROMIUM_PATH 와 같은 경로를 엔진 파일 안에서 고쳐 씀)
#   2) python3 -I tools/v422/gen.py <저장소> /tmp/out.json /tmp/expect.json      → 사례 글 4편을 덮어씀
#   2-1) node tools/dark.mjs  (다크 덩어리 다시 생성)
#   3) tests/check.mjs 의 `const V422 = …` 를 /tmp/expect.json 내용으로 바꾸고, 글의 설명 문장(「LTV가 먼저 닿습니다」 등)이 새 숫자와 맞는지 사람이 읽는다(assert가 일부를 막음).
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

TITLES = {
 'newlywed-first-home': '신혼부부 생애최초, 현금 3억·합산 소득 1억 2천이면 얼마짜리 집을 살 수 있을까',
 'first-job-budget': '사회초년생 현금 1억·연 소득 5천 — 서울·경기·대전에서 살 수 있는 집값',
 'cash-rich-low-income': '현금은 많은데 소득이 적을 때 — 소득 기준이 대출을 정하는 구간',
 'rate-change-budget': '금리가 1%p 오르면 살 수 있는 집값은 얼마나 줄까',
}

# ───────────── 1. 신혼부부 생애최초 ─────────────
PAGE[0] = 'newlywed-first-home'
p, L, D, cut = N('n1','price','R'), N('n1','ltv','R'), N('n1','dsr','R'), N('n1','cut','R')
loan, tax, br = N('n1','loan','R'), N('n1','tax','R'), N('n1','broker','R')
cost = tax + br + 65
assert p + cost - loan == 30000, (p, cost, loan)
mo = N('n1','monthly','M'); pct = math.floor(mo * 12 / 12000 * 100)
assert min(L, D) == L and R['n1']['costs']['binding'] == 'LTV' and cut == 5500
b1 = f'''<section id="assume"><h2>계산 조건</h2>
<p>맞벌이 부부가 서울에서 첫 집을 사는 경우를 하나 정했습니다. 부부 모두 집을 가져본 적이 없어 생애최초 구입으로 계산합니다.</p>
<ul>
<li>지역: 서울(25개 구 모두 규제지역) · 모아둔 현금 3억원 · 부부 합산 연 소득 1억 2,000만원</li>
<li>변동금리 연 5.4% · 계산기에서 처음 결과를 볼 때의 기본값</li>
{COND_BASE.format(mci='')}
</ul>
<p>이 글의 따라가기 표(1~3번)는 만원 아래를 반올림해 적었습니다. 4번 이후 비교표는 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다.</p></section>

<section id="answer"><h2>1. 결과 — 집값 {F('n1','price','R')}</h2>
{table(['항목','금액'], [['살 수 있는 집값', '<b>'+F('n1','price','R')+'</b>'], ['주택담보대출', F('n1','loan','R')], ['부대비용(취득세·중개보수·등기비)', krw(cost)], ['필요한 현금', '3억원']])}
<p>모아둔 현금 3억원으로 「집값 + 부대비용 − 대출」을 모두 치를 수 있는 가장 높은 집값이 {F('n1','price','R')}입니다. 이 집값이 어떻게 나오는지 아래에서 한 단계씩 봅니다.</p></section>

<section id="limits"><h2>2. 대출 한도 세 가지를 따로 구합니다</h2>
<p>주택담보대출은 집값으로 정하는 한도, 소득으로 정하는 한도, 집값 구간별 상한 세 가지를 각각 구한 뒤 그중 가장 작은 값을 씁니다. 집값 {F('n1','price','R')}일 때 세 한도는 아래와 같습니다.</p>
{table(['기준','계산','한도'], [['집값 기준(LTV)', f'집값 × 70%(서울 생애최초)', F('n1','ltv','R')], ['소득 기준(DSR)', '연 소득의 40%(월 400만원)를 연 8.4%·30년으로 갚는 원금', F('n1','dsr','R')], ['집값 구간별 상한', '수도권·규제지역 집값 15억원 이하', '6억원']])}
<h3>소득 기준은 실제 금리보다 3.0%p 높은 금리로 셉니다</h3>
<p>DSR은 1년에 갚는 원리금이 연 소득의 40%를 넘지 않게 하는 기준입니다. 한도를 계산할 때는 실제 금리 5.4%에 스트레스 금리 3.0%p를 더한 8.4%를 씁니다. 연 소득 1억 2,000만원의 40%는 연 4,800만원, 월 400만원이고, 8.4%·30년 원리금균등상환으로 월 400만원을 갚는 원금이 {F('n1','dsr','R')}입니다.</p>
<h3>가장 작은 한도에서 방공제를 뺍니다</h3>
<p>세 한도 중 가장 작은 값은 집값 기준 {F('n1','ltv','R')}입니다. 소득 기준과의 차이는 {krw(D - L)}으로, 이 가구는 두 기준이 거의 같은 지점에 있습니다. 여기서 서울의 방공제 {F('n1','cut','R')}을 빼면 대출은 <strong>{F('n1','loan','R')}</strong>입니다.</p>
<p>방공제는 집에 세입자가 들어올 경우 먼저 돌려받는 소액임차보증금만큼 대출에서 빼는 금액입니다. 지역마다 금액이 정해져 있고 서울은 5,500만원입니다.</p>
{SRC_LTV}
{SRC_DSR}
{SRC_ROOM}</section>

<section id="costs"><h2>3. 집값 말고 드는 돈과 필요한 현금</h2>
{table(['항목','금액','비고'], [['취득세(지방교육세 포함)', F('n1','tax','R'), '6억~9억원 구간은 집값에 따라 세율이 1~3% 사이에서 정해짐'], ['중개보수', F('n1','broker','R'), '서울 상한요율 0.4% + 부가세'], ['법무사·등기비', '65만원', '계산기 기본값'], ['합계', '<b>'+krw(cost)+'</b>', '']])}
<p>집값 {F('n1','price','R')}에 부대비용 {krw(cost)}을 더하면 {krw(p + cost)}이 필요합니다. 여기서 대출 {F('n1','loan','R')}을 빼면 3억원이 남아, 모아둔 현금과 정확히 맞습니다.</p>
<h3>왜 「가장 높은 집값」을 찾아야 하나</h3>
<p>집값이 오르면 집값 기준 한도가 같이 늘지만 취득세와 중개보수도 함께 늘어납니다. 그래서 「현금 + 대출」을 그대로 집값으로 쓸 수 없고, 영끌계산기는 집값을 조금씩 바꿔 가며 필요한 현금이 모아둔 현금과 같아지는 지점을 찾습니다. 위 표가 그 지점의 숫자입니다.</p>
<h3>매달 갚는 돈</h3>
<p>대출 {F('n1','loan','R')}을 실제 금리 5.4%·30년 원리금균등으로 갚으면 월 상환액은 약 {F('n1','monthly','M')}입니다. 부부 합산 월 소득(1,000만원)의 {pct}%입니다. 한도는 8.4%로 계산했기 때문에 실제 상환 부담은 40%보다 낮게 나옵니다.</p>
{SRC_COST}</section>

<section id="first"><h2>4. 생애최초가 아니라면</h2>
<p>같은 부부가 예전에 집을 가져본 적이 있어 무주택으로 계산하면 서울의 집값 기준 비율이 70%에서 40%로 내려갑니다.</p>
{table(['구분','살 수 있는 집값'], [['생애최초', cell('n1')], ['무주택', cell('n0')]])}
<p>무주택이면 집값 기준 한도가 소득 기준보다 훨씬 낮아져, 소득이 1억 2,000만원이어도 대출은 {F('n0','loan')}에 그칩니다. 두 경우 모두 한도를 정한 기준은 집값(LTV)입니다.</p></section>

<section id="cash"><h2>5. 모아둔 현금이 달라지면</h2>
<p>연 소득 1억 2,000만원은 그대로 두고 현금만 바꿨습니다.</p>
{table(['모아둔 현금','살 수 있는 집값','월 상환액'], [['2억원', cell('n1c2'), F('n1c2','monthly','M')], ['3억원', cell('n1'), F('n1','monthly','M')], ['4억원', cell('n1c4'), F('n1c4','monthly','M')], ['5억원', cell('n1c5'), F('n1c5','monthly','M')]])}
<p>현금 3억원까지는 집값 기준(LTV)이 한도를 정하지만, 4억원부터는 소득 기준(DSR)이 먼저 닿습니다. 그 뒤로는 대출이 {F('n1c4','loan')}에서 더 늘지 않아, 늘어난 현금이 그대로 집값과 부대비용에 쓰입니다. 현금 4억원과 5억원의 집값 차이가 {krw(N('n1c5','price') - N('n1c4','price'))}으로 현금 차이 1억원보다 작은 것은 늘어난 집값에 취득세·중개보수가 붙고, 집값이 9억원을 넘으면서 취득세율이 가장 높은 3% 구간에 들어가기 때문입니다(취득세 {F('n1c4','tax')} → {F('n1c5','tax')}).</p></section>

<section id="income"><h2>6. 부부 합산 소득이 달라지면</h2>
<p>현금 3억원은 그대로 두고 연 소득만 바꿨습니다. 소득을 합산하면 배우자의 대출도 함께 DSR에 들어가므로, 이 표는 두 사람 모두 기존 대출이 없는 경우입니다.</p>
{table(['연 소득','살 수 있는 집값','월 상환액'], [['7,000만원', cell('n1i7'), F('n1i7','monthly','M')], ['9,000만원', cell('n1i9'), F('n1i9','monthly','M')], ['1억 2,000만원', cell('n1'), F('n1','monthly','M')], ['1억 5,000만원', cell('n1i15'), F('n1i15','monthly','M')]])}
<p>소득이 9,000만원 이하이면 소득 기준(DSR)이 한도를 정해 소득에 따라 집값이 달라집니다. 1억 2,000만원부터는 집값 기준(LTV)이 먼저 닿아, 소득이 1억 5,000만원으로 늘어도 결과가 같습니다.</p></section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>생애최초 주택 취득세 감면(지방세특례제한법 제36조의3)은 넣지 않았습니다. 감면 요건을 갖추면 부대비용이 그만큼 줄어듭니다.</li>
<li>신혼부부 대상 정책대출(디딤돌·보금자리론 등)은 소득·집값 요건과 한도가 따로 있어 이 계산에 넣지 않았습니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('newlywed-first-home', '사례로 보는 계산', TITLES['newlywed-first-home'],
     '서울에서 첫 집을 사는 맞벌이 신혼부부(현금 3억원·합산 소득 1억 2,000만원)를 예로, 대출 한도 세 가지와 방공제·부대비용을 거쳐 살 수 있는 집값이 나오는 과정을 계산기와 같은 엔진으로 따라갑니다.',
     '맞벌이 신혼부부가 서울에서 첫 집을 사는 경우를 하나 정해, 살 수 있는 집값이 나오는 과정을 처음부터 끝까지 따라갑니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b1, [('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('couple-income','맞벌이 부부 소득 합산 — 한도와 배우자 대출'),('room-deduction','방공제 — 소액임차보증금만큼 빠지는 이유와 지역별 금액'),('buying-costs','집값 말고 드는 돈 — 취득세·중개보수·등기비'),('budget-examples','현금 2억이면 얼마짜리 집을 살 수 있을까')])

# ───────────── 2. 사회초년생 ─────────────
PAGE[0] = 'first-job-budget'
assert R['fse0']['costs']['mortgageLoan'] == 0 and N('fse0','cut','T') == N('fse0','ltv','T')
assert R['fgy1']['price'] == R['fgy0']['price']
assert R['fse1m']['price'] == R['fgy1m']['price']
# v426 — 대전 서구 생애최초(수도권 밖 80%) 칸을 채움. 여섯 칸 모두 LTV · 소득 기준까지 여유 · 지방 방공제 2,800만
assert all(R[k]['costs']['binding'] == 'LTV' and R[k]['costs']['limits.DSR'] > R[k]['costs']['mortgageLoan'] for k in ['fse1','fse0','fgy1','fgy0','fdj1','fdj0'])
assert not R['fdj1']['ctx']['metro'] and N('fdj1','cut','T') == 2800
assert abs(R['fdj1']['costs']['limits.LTV'] - 0.8 * R['fdj1']['price']) < 1 and R['fdj1']['price'] > R['fdj0']['price']
mo_inc = 5000 / 12
b2 = f'''<section id="assume"><h2>계산 조건</h2>
<p>모아둔 현금 1억원, 연 소득 5,000만원인 1인 가구가 첫 집을 사는 경우입니다. 서울, 수도권이지만 규제지역이 아닌 경기 고양시 덕양구, 수도권 밖인 대전 서구를 같은 조건으로 비교했습니다.</p>
<ul>
<li>모아둔 현금 1억원 · 연 소득 5,000만원 · 변동금리 연 5.4%</li>
{COND_BASE.format(mci=' — 5번만 보증보험 가입')}
</ul>
<p>집값과 대출은 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다. 월 상환액은 만원 아래를 올려 적었습니다.</p></section>

<section id="answer"><h2>1. 결과 한눈에</h2>
{table(['지역','생애최초','무주택'], [['서울', cell('fse1'), cell('fse0')], ['고양 덕양구', cell('fgy1'), cell('fgy0')], ['대전 서구', cell('fdj1'), cell('fdj0')]])}
<p>같은 현금과 소득인데 서울 무주택은 {F('fse0','price')}, 대전 서구 무주택은 {F('fdj0','price')}입니다. 여섯 칸 모두 한도를 정한 기준은 집값(LTV)이고, 소득 기준(DSR)까지는 여유가 있습니다. 차이를 만드는 것은 지역별 집값 기준 비율과 방공제 금액입니다.</p></section>

<section id="seoul"><h2>2. 서울 — 집값 기준 한도의 절반 넘게 방공제로 빠집니다</h2>
<p>서울 생애최초의 집값 기준 비율은 70%입니다. 집값 {F('fse1','price')}의 70%는 {F('fse1','ltv')}인데, 여기서 서울 방공제 5,500만원을 빼면 대출은 {F('fse1','loan')}만 남습니다. 집값이 낮을수록 방공제가 한도에서 차지하는 몫이 커집니다.</p>
<p>무주택으로 계산하면 비율이 40%로 내려가 집값 {F('fse0','price')}의 40%가 {F('fse0','ltv')}입니다. 방공제 5,500만원이 이보다 커서 대출이 <strong>0원</strong>이 되고, 살 수 있는 집값은 현금에서 부대비용을 뺀 금액이 됩니다.</p></section>

<section id="gyeonggi"><h2>3. 고양 덕양구 — 수도권이지만 규제지역이 아닌 곳</h2>
<p>수도권 비규제지역은 생애최초와 무주택의 집값 기준 비율이 모두 70%라 두 칸의 결과가 같습니다. 방공제는 4,800만원으로 서울보다 700만원 적어, 같은 비율에서도 대출이 {F('fgy1','loan')}으로 서울보다 많습니다.</p>
<p>스트레스 금리는 서울과 같은 3.0%p입니다. 수도권은 규제지역 여부와 관계없이 수도권 기준을 씁니다.</p></section>

<section id="daejeon"><h2>4. 대전 서구 — 수도권 밖</h2>
<p>수도권 밖 비규제지역에서 무주택자의 집값 기준 비율은 70%로, 서울 무주택(40%)보다 30%p 높습니다. 방공제도 2,800만원으로 낮아 대출은 {F('fdj0','loan')}, 살 수 있는 집값은 {F('fdj0','price')}입니다. 같은 무주택인 서울과 비교하면 집값이 두 배를 넘습니다.</p>
<p>생애최초로 사면 수도권 밖 집값 기준 비율은 80%로, 무주택(70%)보다 10%p 높습니다. 2025년 6월 생애최초 비율을 수도권·규제지역만 70%로 낮추고 지방은 80%를 그대로 두었습니다. 대출은 {F('fdj1','loan')}, 살 수 있는 집값은 {F('fdj1','price')}입니다. 같은 대전 서구 무주택보다 {krw(N('fdj1','price') - N('fdj0','price'))} 높습니다.</p>
<p>스트레스 금리는 0.75%p로 수도권(3.0%p)보다 낮지만, 이 조건에서는 소득 기준 한도({F('fdj0','dsr')})가 집값 기준보다 높아 결과에는 영향이 없습니다. 지방 0.75%p는 2026년 말까지 적용하기로 한 값입니다.</p>
{SRC_LTV}
<p class="src">출처: 수도권 밖 생애최초 80% — 금융위원회 보도자료 「수도권 중심의 가계부채 관리 강화 방안」(2025.6.27 · 6.28 시행) 표 「생애최초 주택구입시 LTV」: 현행 전 지역 80% → 수도권·규제지역 70%, 지방(규제지역 외) 현행과 동일 · 확인일 2026.12.1.</p>
{SRC_DSR}</section>

<section id="mci"><h2>5. 보증보험에 가입해 방공제를 빼지 않으면</h2>
<p>은행 주택담보대출과 함께 보증보험(MCI·MCG)에 가입하면 방공제를 빼지 않고 대출할 수 있습니다. 같은 조건을 다시 계산했습니다.</p>
{table(['구분','방공제 차감','보증보험 가입'], [['서울 생애최초', cell('fse1'), cell('fse1m')], ['고양 덕양구 생애최초', cell('fgy1'), cell('fgy1m')], ['대전 서구 무주택', cell('fdj0'), cell('fdj0m')]])}
<p>서울과 고양 덕양구는 방공제를 빼지 않으면 한도를 정하는 기준이 소득(DSR)으로 바뀝니다. 두 곳은 스트레스 금리가 같은 3.0%p라 소득 기준 한도가 같고, 그래서 결과도 {F('fse1m','price')}으로 같아집니다. 대전 서구 무주택은 여전히 집값 기준(LTV)이 한도를 정하지만, 방공제 2,800만원이 빠지지 않아 대출이 {F('fdj0m','loan')}으로 늘어납니다.</p>
<p>보증보험 가입 가능 여부와 한도는 은행과 보증기관 심사로 정해집니다. 영끌계산기 결과에서 주택담보대출 한도를 펼쳐 「MCI·MCG 가입 조건 적용」을 켜면 같은 계산을 볼 수 있습니다.</p>
{SRC_ROOM}</section>

<section id="pay"><h2>6. 매달 갚는 돈</h2>
{table(['구분','대출','월 상환액'], [['서울 생애최초', F('fse1','loan'), F('fse1','monthly','M')], ['고양 덕양구 생애최초', F('fgy1','loan'), F('fgy1','monthly','M')], ['대전 서구 무주택', F('fdj0','loan'), F('fdj0','monthly','M')], ['서울 생애최초 · 보증보험 가입', F('fse1m','loan'), F('fse1m','monthly','M')]], compact=True)}
<p>연 소득 5,000만원의 월 소득은 약 416만원입니다. 보증보험에 가입한 서울 생애최초의 월 상환액 {F('fse1m','monthly','M')}은 월 소득의 {math.floor(N('fse1m','monthly','M') / mo_inc * 100)}%입니다. 실제 금리 5.4%·30년 원리금균등 기준입니다.</p></section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>디딤돌대출 등 정책대출은 소득·집값 요건을 갖추면 은행 대출과 다른 한도·금리가 적용되지만 이 계산에는 넣지 않았습니다.</li>
<li>지역은 각 권역의 예로 고른 곳이며, 같은 권역의 다른 시·군·구는 방공제 금액이 다를 수 있습니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('first-job-budget', '사례로 보는 계산', TITLES['first-job-budget'],
     '모아둔 현금 1억원·연 소득 5,000만원인 사회초년생이 서울·고양 덕양구·대전 서구에서 살 수 있는 집값을 생애최초·무주택, 방공제 차감·보증보험 가입으로 나눠 계산기와 같은 엔진으로 계산했습니다.',
     '모아둔 현금 1억원, 연 소득 5,000만원이면 어디서 얼마짜리 집을 살 수 있을까요. 같은 조건을 서울·경기·대전에 넣으면 집값이 두 배 넘게 차이 납니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b2, [('room-deduction','방공제 — 소액임차보증금만큼 빠지는 이유와 지역별 금액'),('regulated-area','규제지역은 어디인가 — 서울 25개 구·경기 15곳'),('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('budget-examples','현금 2억이면 얼마짜리 집을 살 수 있을까'),('buying-costs','집값 말고 드는 돈 — 취득세·중개보수·등기비')])

# ───────────── 3. 현금 많고 소득 적음 ─────────────
PAGE[0] = 'cash-rich-low-income'
assert R['r63']['costs']['binding'] == 'DSR'
assert R['r43']['costs']['mortgageLoan'] == R['r63']['costs']['mortgageLoan'] == R['r83']['costs']['mortgageLoan']
assert R['r6x']['price'] == R['r6i9']['price'] == R['r6i12']['price']
p3, L3, D3, loan3 = N('r63','price','R'), N('r63','ltv','R'), N('r63','dsr','R'), N('r63','loan','R')
b3 = f'''<section id="assume"><h2>계산 조건</h2>
<p>전세 보증금을 돌려받았거나 오래 모은 돈이 있어 현금은 넉넉하지만, 연 소득은 많지 않은 경우입니다. 서울에서 집을 사는 무주택자로 계산했습니다.</p>
<ul>
<li>지역: 서울 · 무주택(예전에 집을 가져본 적 있음) · 모아둔 현금 6억원 · 연 소득 3,000만원</li>
<li>변동금리 연 5.4%</li>
{COND_BASE.format(mci='')}
</ul>
<p>1번 따라가기 표는 만원 아래를 반올림해 적었습니다. 2번 이후 비교표는 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다. 월 상환액은 만원 아래를 올려 적었습니다.</p></section>

<section id="walk"><h2>1. 결과 — 대출은 {F('r63','loan','R')}</h2>
{table(['기준','계산','한도'], [['집값 기준(LTV)', f'집값 {F("r63","price","R")} × 40%(서울 무주택)', F('r63','ltv','R')], ['소득 기준(DSR)', '연 소득의 40%(월 100만원)를 연 8.4%·30년으로 갚는 원금', F('r63','dsr','R')], ['집값 구간별 상한', '집값 15억원 이하', '6억원'], ['대출', '가장 작은 한도 − 방공제 5,500만원', '<b>'+F('r63','loan','R')+'</b>']])}
<p>살 수 있는 집값은 <strong>{F('r63','price','R')}</strong>입니다. 집값 기준으로는 {F('r63','ltv','R')}까지 빌릴 수 있지만, 소득 기준 한도가 {F('r63','dsr','R')}으로 더 작아 이 값이 한도를 정합니다. 여기서 방공제를 빼면 대출은 {F('r63','loan','R')}입니다.</p>
<p>연 소득 3,000만원의 40%는 연 1,200만원, 월 100만원입니다. 한도는 실제 금리 5.4%에 스트레스 금리 3.0%p를 더한 8.4%로 셉니다. 이 금리로 30년 동안 월 100만원씩 갚는 원금이 소득 기준 한도입니다.</p>
{SRC_LTV}
{SRC_DSR}</section>

<section id="cash"><h2>2. 현금을 더 넣어도 대출은 그대로입니다</h2>
<p>연 소득 3,000만원은 그대로 두고 모아둔 현금만 바꿨습니다.</p>
{table(['모아둔 현금','살 수 있는 집값','취득세'], [['4억원', cell('r43'), F('r43','tax')], ['6억원', cell('r63'), F('r63','tax')], ['8억원', cell('r83'), F('r83','tax')]])}
<p>세 경우 모두 대출은 {F('r63','loan')}으로 같습니다. 소득 기준 한도는 소득과 금리로만 정해져 집값과 관계가 없기 때문입니다. 현금이 2억원 늘 때마다 집값이 그만큼 오르지 못하는 것은 늘어난 집값에 취득세와 중개보수가 붙기 때문이고, 집값이 6억원을 넘으면 취득세율도 1%에서 단계적으로 올라갑니다.</p>
<p>집값 기준(LTV)으로만 보면 현금 8억원일 때 한도가 {F('r83','ltv')}까지 늘지만, 소득 기준이 먼저 닿아 쓰이지 않습니다.</p>
{SRC_COST}</section>

<section id="income"><h2>3. 소득이 오르면 언제 기준이 바뀌나</h2>
<p>현금 6억원은 그대로 두고 연 소득만 바꿨습니다.</p>
{table(['연 소득','살 수 있는 집값','월 상환액'], [['3,000만원', cell('r63'), F('r63','monthly','M')], ['5,000만원', cell('r6i5'), F('r6i5','monthly','M')], ['7,000만원', cell('r6i7'), F('r6i7','monthly','M')], ['9,000만원', cell('r6i9'), F('r6i9','monthly','M')], ['1억 2,000만원', cell('r6i12'), F('r6i12','monthly','M')]])}
<p>연 소득 7,000만원까지는 소득 기준(DSR)이 한도를 정해, 소득이 늘수록 대출과 집값이 함께 늘어납니다. 9,000만원부터는 집값 기준(LTV 40%)이 먼저 닿아 {F('r6i9','price')}에서 멈춥니다. 7,000만원과 9,000만원 사이 어딘가에서 두 기준이 바뀝니다.</p></section>

<section id="noincome"><h2>4. 소득을 넣지 않으면 결과가 달라집니다</h2>
<p>영끌계산기에서 연 소득 칸을 비워 두면 소득 기준(DSR)을 계산하지 않고 집값 기준과 구간별 상한만으로 한도를 셉니다. 이 사례에 소득 없이 현금 6억원만 넣으면 집값은 {F('r6x','price')}, 대출은 {F('r6x','loan')}으로 나옵니다. 연 소득 3,000만원을 넣었을 때({F('r63','price')})와 {krw(N('r6x','price') - N('r63','price'))} 차이가 납니다.</p>
<p>소득이 적은 경우일수록 소득 칸이 결과를 크게 바꿉니다. 실제 심사에서 인정하는 소득(근로·사업·연금 등)과 그 산정 방식은 금융회사가 정합니다.</p></section>

<section id="pay"><h2>5. 매달 갚는 돈</h2>
<p>대출 {F('r63','loan')}을 실제 금리 5.4%·30년 원리금균등으로 갚으면 월 상환액은 약 {F('r63','monthly','M')}입니다. 연 소득 3,000만원의 월 소득 250만원 대비 {math.floor(N('r63','monthly','M') / 250 * 100)}%입니다. 한도를 8.4%로 계산했기 때문에, 한도를 다 써도 실제 금리로 갚는 돈은 소득의 40%보다 낮게 나옵니다.</p></section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>소득 기준 한도는 연 소득과 금리, 상환 기간으로 정해지며 모아둔 현금의 크기와는 관계가 없습니다.</li>
<li>집값 6억원 초과 구간의 취득세율은 집값에 따라 1~3% 사이에서 정해집니다. 자세한 계산은 부대비용 글에 있습니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('cash-rich-low-income', '사례로 보는 계산', TITLES['cash-rich-low-income'],
     '서울 무주택·현금 6억원·연 소득 3,000만원인 경우 대출이 소득 기준(DSR)에서 정해지는 과정과, 현금이나 소득이 바뀔 때 살 수 있는 집값이 어떻게 달라지는지 계산기와 같은 엔진으로 계산했습니다.',
     '모아둔 현금은 넉넉한데 연 소득이 적으면 대출 한도는 집값이 아니라 소득에서 정해집니다. 이때는 현금을 더 넣어도 대출이 늘지 않습니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b3, [('dsr-income-table','연 소득별 주택담보대출 한도표'),('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('buying-costs','집값 말고 드는 돈 — 취득세·중개보수·등기비'),('existing-debt','신용대출·마이너스통장이 있으면 한도는 얼마나 줄어드나요'),('guide','계산 방법과 결과 읽기')])

# ───────────── 4. 금리 ─────────────
PAGE[0] = 'rate-change-budget'
for k in ('t34','t44','t54','t64','tmix5','tper5'): assert R[k]['costs']['binding'] == 'DSR', k
assert R['tl44']['price'] == R['tl64']['price'] == R['n0']['price']
assert R['t54']['price'] == R['n1i7']['price']
d1, d2, d3 = N('t34','price') - N('t44','price'), N('t44','price') - N('t54','price'), N('t54','price') - N('t64','price')
mos = [N(k,'monthly','M') for k in ('t34','t44','t54','t64')]
b4 = f'''<section id="assume"><h2>계산 조건</h2>
<p>금리만 바꿨을 때 살 수 있는 집값이 얼마나 달라지는지 두 가구로 나눠 봤습니다. 한 가구는 소득이 한도를 정하고, 다른 가구는 집값이 한도를 정합니다.</p>
<ul>
<li>가구 A: 서울 · 생애최초 · 모아둔 현금 3억원 · 연 소득 7,000만원</li>
<li>가구 B: 서울 · 무주택 · 모아둔 현금 3억원 · 연 소득 1억 2,000만원</li>
{COND_BASE.format(mci='')}
</ul>
<p>집값과 대출은 1억원 이상은 100만원, 1억원 미만은 10만원 아래를 버려 적었습니다. 월 상환액은 만원 아래를 올려 적었습니다.</p></section>

<section id="dsr"><h2>1. 소득이 한도를 정하는 가구 — 1%p마다 집값이 줄어듭니다</h2>
{table(['대출 금리','한도 계산 금리','살 수 있는 집값','월 상환액'], [['연 3.4%', '6.4%', cell('t34'), F('t34','monthly','M')], ['연 4.4%', '7.4%', cell('t44'), F('t44','monthly','M')], ['연 5.4%', '8.4%', cell('t54'), F('t54','monthly','M')], ['연 6.4%', '9.4%', cell('t64'), F('t64','monthly','M')]], compact=True)}
<p>가구 A는 네 경우 모두 소득 기준(DSR)이 한도를 정합니다. 금리가 1%p 오를 때마다 살 수 있는 집값이 {krw(d1)} → {krw(d2)} → {krw(d3)}씩 줄었습니다. 금리가 높을수록 줄어드는 폭은 조금씩 작아집니다.</p>
<h3>월 상환액은 거의 그대로입니다</h3>
<p>소득 기준은 「1년에 갚는 돈이 연 소득의 40%를 넘지 않게」 정하는 한도라서, 금리가 오르면 갚는 돈이 아니라 빌릴 수 있는 원금이 줄어듭니다. 그래서 표의 월 상환액은 {min(mos)}~{max(mos)}만원으로 거의 같고, 대출 원금이 {F('t34','loan')}에서 {F('t64','loan')}으로 줄어듭니다.</p>
{SRC_DSR}</section>

<section id="ltv"><h2>2. 집값이 한도를 정하는 가구 — 집값은 같고 상환액이 늘어납니다</h2>
{table(['대출 금리','살 수 있는 집값','월 상환액'], [['연 4.4%', cell('tl44'), F('tl44','monthly','M')], ['연 5.4%', cell('n0'), F('n0','monthly','M')], ['연 6.4%', cell('tl64'), F('tl64','monthly','M')]])}
<p>가구 B는 서울 무주택이라 집값 기준 비율이 40%이고, 소득이 높아 이 기준이 먼저 닿습니다. 집값 기준 한도는 금리와 관계가 없어 세 경우 모두 집값과 대출이 같습니다. 대신 같은 원금을 더 높은 금리로 갚으므로 월 상환액이 {F('tl44','monthly','M')}에서 {F('tl64','monthly','M')}으로 늘어납니다.</p>
<p>두 가구를 같이 보면, 금리가 오를 때 「살 수 있는 집값이 줄어드는지」 「매달 갚는 돈이 늘어나는지」는 내 한도를 정하는 기준이 무엇인지에 달려 있습니다. 영끌계산기 결과에서 주택담보대출 한도를 펼치면 어느 기준이 한도를 정했는지 볼 수 있습니다.</p></section>

<section id="type"><h2>3. 같은 금리라도 금리 유형에 따라</h2>
<p>스트레스 금리는 금리 유형에 따라 다르게 붙습니다. 고정 기간이 길수록 적게 붙습니다. 가구 A에 금리 5.4%를 똑같이 두고 유형만 바꿨습니다. 실제로는 유형마다 금리 자체가 다르므로, 이 표는 스트레스 금리 차이만 따로 본 것입니다.</p>
{table(['금리 유형(30년 대출)','스트레스 금리','살 수 있는 집값','월 상환액'], [['변동형', '3.0%p', cell('t54'), F('t54','monthly','M')], ['혼합형 · 5년 고정', '2.4%p', cell('tmix5'), F('tmix5','monthly','M')], ['주기형 · 5년 주기', '1.2%p', cell('tper5'), F('tper5','monthly','M')]], compact=True)}
<p>혼합형은 변동형보다 {krw(N('tmix5','price') - N('t54','price'))}, 주기형은 {krw(N('tper5','price') - N('t54','price'))} 높게 나옵니다. 스트레스 금리가 낮아지면 소득 기준 한도가 늘어 대출과 월 상환액이 함께 커집니다.</p>
{SRC_RATE}</section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>대출 금리는 은행·시기·신용도에 따라 다릅니다. 은행연합회 소비자포털의 가계대출금리 비교공시에서 은행별 금리를 볼 수 있습니다.</li>
<li>스트레스 금리는 한도 계산에만 쓰고, 실제로 내는 이자에는 붙지 않습니다.</li>
<li>실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</li>
</ul></section>'''
page('rate-change-budget', '사례로 보는 계산', TITLES['rate-change-budget'],
     '대출 금리가 3.4%에서 6.4%까지 1%p씩 오를 때 살 수 있는 집값과 월 상환액이 어떻게 달라지는지, 소득이 한도를 정하는 가구와 집값이 한도를 정하는 가구로 나눠 계산기와 같은 엔진으로 계산했습니다.',
     '대출 금리가 오르면 살 수 있는 집값은 얼마나 줄까요. 답은 내 한도를 소득이 정하는지 집값이 정하는지에 따라 달라집니다. 모든 숫자는 영끌계산기가 쓰는 계산 엔진에 같은 조건을 넣어 얻은 값입니다.',
     b4, [('rate-type','변동형·혼합형·주기형 — 금리 유형과 대출 한도'),('dsr-income-table','연 소득별 주택담보대출 한도표'),('loan-limit','주택담보대출 한도는 무엇이 정하나요'),('budget-examples','현금 2억이면 얼마짜리 집을 살 수 있을까'),('guide','계산 방법과 결과 읽기')])

# 기대값: 중복 제거
seen, uniq = set(), []
for e in EXPECT:
    k = tuple(e)
    if k not in seen: seen.add(k); uniq.append(e)
cases = {}
for e in uniq:
    cs = next(c for c in json.load(open(__import__('os').path.join(__import__('os').path.dirname(__import__('os').path.abspath(__file__)),'cases.json'))) if c['name'] == e[1])
    cases[e[1]] = {'S': cs['S'], 'D': cs.get('D')}
json.dump({'cases': cases, 'expect': uniq}, open(EXP, 'w'), ensure_ascii=False)
print(len(uniq), 'expectations;', {k: TITLES[k] for k in TITLES})
