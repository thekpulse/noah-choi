# v423 — 월간 「서울 아파트 실거래 — 가격대별 거래 많은 단지」 글 생성기.
#   사용: python3 -I tools/monthly/gen.py <저장소> seoul-202610.json [조회일 YYYY.MM.DD]
#   → <저장소>/seoul-apt-deals-202610.html 을 만든다. 그 뒤 articles.html · sitemap.xml · tools/dark.mjs PAGES · tests 목록에 넣고 node tools/dark.mjs.
# 원칙: 숫자는 모두 원자료에서 센 값(추정 없음) · 실패한 구는 0건으로 세지 않고 「실패」로 적음 · 1,000건 넘은 구는 「일부」 표시 · 「추천」 · 평가 표현 없음.
import json, re, sys, html as H, statistics
ROOT, SRC = sys.argv[1], sys.argv[2]
ASOF = sys.argv[3] if len(sys.argv) > 3 else None
D = json.load(open(SRC, encoding='utf-8'))
ymd = D['ymd']; Y, M = int(ymd[:4]), int(ymd[4:])
asof = ASOF or D['collectedAt'][:10].replace('-', '.')
BANDS = [('15억원 이하', 0, 150000), ('15억원 초과 ~ 25억원 이하', 150000, 250000), ('25억원 초과', 250000, 10**9)]

def krw(n):
    e, r = divmod(int(n), 10000)
    if e and r: return f'{e}억 {r:,}만원'
    if e: return f'{e}억원'
    return f'{r:,}만원'
def krw_short(n):
    s = krw(n); return s[:-1] if s.endswith('원') else s
def esc(x): return H.escape(str(x), quote=False)

ok_gu = [g for g in D['gu'] if g['ok']]; fail_gu = [g for g in D['gu'] if not g['ok']]; part_gu = [g for g in ok_gu if g.get('truncated')]
deals = []
for g in ok_gu:
    for it in g['items']:
        if it.get('y') != Y or it.get('m') != M: continue            # 계약월이 다른 줄은 뺌
        if not (isinstance(it.get('amountMan'), int) and it['amountMan'] > 0 and it.get('name')): continue
        deals.append({**it, 'gu': g['name']})
N = len(deals)

# 같은 날 한꺼번에 계약된 단지: 한 단지(구·동·이름)의 그달 거래가 10건 이상이고 계약일이 모두 같은 날 — 순위표에서 따로 보임(건수는 합계에 그대로 셈)
import collections
_grp = collections.defaultdict(list)
for d in deals: _grp[(d['gu'], d.get('dong') or '', d['name'])].append(d)
BULK = {k: ds for k, ds in _grp.items() if len(ds) >= 10 and len({x.get('d') for x in ds}) == 1}
is_bulk = lambda d: (d['gu'], d.get('dong') or '', d['name']) in BULK

def band_of(a):
    for i, (_, lo, hi) in enumerate(BANDS):
        if lo < a <= hi or (i == 0 and a <= hi): return i
band_cnt = [0, 0, 0]
for d in deals: band_cnt[band_of(d['amountMan'])] += 1

def top_complexes(i, k=10):
    groups = {}
    for d in deals:
        if band_of(d['amountMan']) != i or is_bulk(d): continue
        key = (d['gu'], d.get('dong') or '', d['name'])
        groups.setdefault(key, []).append(d)
    rows = sorted(groups.items(), key=lambda kv: (-len(kv[1]), kv[0][0], kv[0][2]))
    # k번째와 같은 건수까지는 함께 싣는다(잘린 동점 없음) — 단, 2건 이상만
    out = []
    for key, ds in rows:
        if len(ds) < 2: break
        if len(out) >= k and len(ds) < len(out[-1][1]): break
        out.append((key, ds))
    return out

def area_rng(ds):
    a = sorted(x['areaM2'] for x in ds if isinstance(x.get('areaM2'), (int, float)))
    if not a: return '—'
    return f'{a[0]:g}㎡' if a[0] == a[-1] else f'{a[0]:g}~{a[-1]:g}㎡'
def price_rng(ds):
    p = sorted(x['amountMan'] for x in ds)
    return krw(p[0]) if p[0] == p[-1] else f'{krw_short(p[0])}~{krw(p[-1])}'

T = open(f'{ROOT}/budget-examples.html', encoding='utf-8').read()
head = T[:T.index('</head>') + 7]; dark = T[T.index('<style id="v401-dark">'):]
slug = f'seoul-apt-deals-{ymd}'
h1 = f'{Y}년 {M}월 서울 아파트 실거래 — 가격대별 거래 많은 단지'
desc = f'{Y}년 {M}월 계약된 서울 아파트 매매 실거래를 국토교통부 자료로 세어, 15억원 이하·15억~25억원·25억원 초과 가격대별 거래 건수와 거래가 많은 단지, 구별 건수를 정리했습니다.'
title = f'{h1} | 영끌계산기'
head = re.sub(r'<title>[^<]*</title>', '<title>' + esc(title) + '</title>', head, count=1)
head = re.sub(r'<meta name="description" content="[^"]*">', f'<meta name="description" content="{H.escape(desc)}">', head, count=1)
head = head.replace('https://www.myhome-price.com/budget-examples', f'https://www.myhome-price.com/{slug}')
head = re.sub(r'<meta property="og:title" content="[^"]*">', f'<meta property="og:title" content="{H.escape(title)}">', head, count=1)
head = re.sub(r'<meta property="og:description" content="[^"]*">', f'<meta property="og:description" content="{H.escape(desc)}">', head, count=1)
iso = asof.replace('.', '-')
ld = {"@context":"https://schema.org","@type":"Article","headline":h1,"description":desc,"inLanguage":"ko-KR","mainEntityOfPage":f"https://www.myhome-price.com/{slug}","image":"https://www.myhome-price.com/og-image.png","author":{"@type":"Organization","name":"영끌계산기","url":"https://www.myhome-price.com/about"},"publisher":{"@type":"Organization","name":"영끌계산기","url":"https://www.myhome-price.com/"},"dateModified":iso,"datePublished":iso}
head = re.sub(r'<script type="application/ld\+json">[\s\S]*?</script>', '<script type="application/ld+json">' + json.dumps(ld, ensure_ascii=False, separators=(',',':')) + '</script>', head, count=1)

def table(heads, rows, compact=False, stack=True):
    th = ''.join((f'<th>{x}</th>' if i == 0 else f'<th class="num">{x}</th>') for i, x in enumerate(heads))
    tr = '\n'.join('<tr>' + ''.join((f'<td>{c}</td>' if i == 0 else f'<td class="num" data-label="{heads[i]}">{c}</td>') for i, c in enumerate(r)) + '</tr>' for r in rows)
    cls = ' '.join(x for x in ('stack' if stack else '', 'compact' if compact else '') if x)
    return f'<div class="scroll"><table class="{cls}"><thead><tr>{th}</tr></thead><tbody>\n{tr}\n</tbody></table></div>'

pct = lambda a, b: f'{a / b * 100:.1f}%' if b else '—'
scope = f'서울 25개 구 중 {len(ok_gu)}개 구'
notes = []
if fail_gu: notes.append('조회에 실패한 구(' + ', '.join(g['name'] for g in fail_gu) + ')는 0건으로 세지 않고 이 글의 합계에서 뺐습니다.')
if part_gu: notes.append('원본 거래가 1,000건을 넘어 일부만 받은 구(' + ', '.join(g['name'] for g in part_gu) + ')는 받은 거래만 셌습니다.')
body = f'''<p class="eyebrow">월간 실거래</p>
<h1>{h1}</h1>
<p class="lead">{Y}년 {M}월에 계약된 서울 아파트 매매 실거래를 가격대별로 나눠 셌습니다. 가격대는 수도권·규제지역 주택담보대출의 집값 구간별 상한이 바뀌는 15억원과 25억원을 기준으로 했습니다.</p>
<p class="meta">조회 {asof} · 국토교통부 실거래가 자료</p>

<section id="method"><h2>조사 방법</h2>
<ul>
<li>자료: 국토교통부 아파트 매매 실거래가(공공데이터포털 API) — 해제된 거래와 토지임대부 주택은 뺐습니다.</li>
<li>범위: {scope} · 계약일이 {Y}년 {M}월인 거래 · {asof} 조회 기준</li>
<li>실거래 신고 기한은 계약일부터 30일이라, 조회 뒤에 신고된 거래는 들어 있지 않을 수 있습니다.</li>
{''.join(f'<li>{n}</li>' for n in notes)}
</ul></section>

<section id="bands"><h2>1. 가격대별 거래 건수 — 모두 {N:,}건</h2>
{table(['거래가','건수','비율','주택담보대출 구간 상한'], [[BANDS[i][0], f'{band_cnt[i]:,}건', pct(band_cnt[i], N), cap] for i, cap in enumerate(['6억원', '4억원', '2억원'])])}
<p>오른쪽 칸은 수도권·규제지역에서 집을 살 때 집값 구간마다 정해진 주택담보대출 최대 금액입니다. 같은 집값이라도 실제 한도는 LTV·DSR과 함께 정해집니다.</p>
<p class="src">출처: 국토교통부 실거래가 공개시스템(공공데이터포털 API) · 조회 {asof}. 구간 상한: 관계부처 합동 「10·15 주택시장 안정화 대책」(2025.10.15) · 확인일 2026.8.6.</p></section>
'''
for i, (lab, _, _) in enumerate(BANDS):
    tops = top_complexes(i)
    body += f'\n<section id="band{i+1}"><h2>{i+2}. {lab} — 거래가 많은 단지</h2>\n'
    if not tops:
        body += f'<p>이 가격대에서 2건 이상 거래된 단지가 없습니다(이 가격대 거래 {band_cnt[i]:,}건).</p></section>\n'; continue
    body += table(['단지','건수','거래가','전용면적'], [[f'{esc(n)}<br><span class="meta">{esc(g)} {esc(dg)}</span>', f'{len(ds)}건', price_rng(ds), area_rng(ds)] for (g, dg, n), ds in tops], compact=True)
    body += f'\n<p>이 가격대에서 {M}월에 2건 이상 거래된 단지를 건수 순으로 적었습니다(같은 건수는 함께 실음 · 같은 날 한꺼번에 계약된 단지는 뺌). 한 단지의 거래가 두 가격대에 걸치면 각 가격대에 따로 셉니다. 거래 건수는 단지의 세대수와도 관계가 있습니다.</p></section>\n'

if BULK:
    bl = sorted(BULK.items(), key=lambda kv: -len(kv[1]))
    yrs = lambda ds: '·'.join(sorted({str(x['buildYear']) for x in ds if x.get('buildYear')})) or '—'
    body += f'''
<section id="sameday"><h2>{len(BANDS)+2}. 같은 날 한꺼번에 계약된 단지</h2>
<p>한 단지에서 10건 이상이 모두 같은 날 계약된 경우입니다. 위 가격대별 순위에서는 빼고 여기 따로 적었습니다. 가격대별 건수(1번)와 구별 건수에는 그대로 들어 있습니다.</p>
{table(['단지','건수','계약일','거래가','전용면적','준공'], [[f'{esc(n)}<br><span class="meta">{esc(g)} {esc(dg)}</span>', f'{len(ds)}건', f'{M}월 {ds[0]["d"]}일', price_rng(ds), area_rng(ds), yrs(ds) + '년'] for (g, dg, n), ds in bl], compact=True)}
</section>
'''
SEC_GU = len(BANDS) + 2 + (1 if BULK else 0)
rows = []
for g in D['gu']:
    if not g['ok']: rows.append([g['name'], '조회 실패', '—', '—']); continue
    ds = [d for d in deals if d['gu'] == g['name']]
    med = krw(statistics.median([d['amountMan'] for d in ds])) if ds else '—'
    low = sum(1 for d in ds if d['amountMan'] <= 150000)
    nb = [d for d in ds if not is_bulk(d)]
    if len(nb) != len(ds) and nb:
        med = f'<span>{med}<br><span class="meta">같은 날 계약 {len(ds) - len(nb):,}건 빼면 {krw(statistics.median([d["amountMan"] for d in nb]))}</span></span>'
    rows.append([g['name'] + (' <span class="meta">일부</span>' if g.get('truncated') else ''), f'{len(ds):,}건', med, pct(low, len(ds)) if ds else '—'])
body += f'''
<section id="gu"><h2>{SEC_GU}. 구별 거래 건수</h2>
{table(['구','건수','중위 거래가','15억원 이하 비율'], rows, compact=True)}
<p>중위 거래가는 그 구의 {M}월 거래가를 낮은 순으로 늘어놓았을 때 가운데 값입니다. 단지 크기·면적이 섞인 값이라 구의 시세를 대표하지는 않습니다.</p></section>

<section id="read"><h2>이 숫자를 읽을 때</h2>
<ul>
<li>이 글은 거래된 사실을 센 것이며 특정 단지나 지역을 권하지 않습니다.</li>
<li>내 현금·소득으로 살 수 있는 집값과 그 지역 실거래는 영끌계산기에서 함께 볼 수 있습니다.</li>
</ul></section>

<section class="related"><h2>함께 읽기</h2><a href="/price-band-cap">집값 15억·25억을 넘으면 대출이 얼마나 줄어드나</a><a href="/regulated-area">규제지역은 어디인가 — 서울 25개 구·경기 15곳</a><a href="/budget-examples">현금 2억이면 얼마짜리 집을 살 수 있을까</a><a href="/guide">계산 방법과 결과 읽기</a></section>

<p class="notice">영끌계산기는 입력한 조건으로 계산한 참고용 예상 금액을 보여 주는 도구입니다. 대출을 주선·알선·중개하거나 대출상품을 연결하지 않습니다. 실제 대출 가능 여부와 금액·금리는 금융회사 심사에 따라 달라집니다.</p>
<a class="cta" href="/">내 조건으로 계산하기 →</a></main>
<footer><p>업데이트 {asof} · 운영 noahchoi · <a href="mailto:myhomerealprice@gmail.com">myhomerealprice@gmail.com</a></p><nav aria-label="바닥 안내"><a href="/about">서비스 소개</a><a href="/privacy">개인정보처리방침</a></nav></footer>'''
HEADER = '<body><header><a class="site-brand" href="/" aria-label="영끌계산기 계산기로 가기"><span class="site-mark" aria-hidden="true"></span><strong>영끌계산기</strong></a><nav aria-label="사이트 안내"><a href="/">계산기</a><a href="/guide">계산 방법</a><a href="/articles">글 목록</a><a href="/about">소개·문의</a></nav></header><main>\n\n'
open(f'{ROOT}/{slug}.html', 'w', encoding='utf-8').write(head + HEADER + body + dark)
print(slug, N, '건', band_cnt, '실패', [g['name'] for g in fail_gu], '일부', [g['name'] for g in part_gu])
