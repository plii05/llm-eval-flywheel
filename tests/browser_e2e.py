"""Run after npm run build:pages. Playwright is a test-only dependency."""
import json
import os
import subprocess
import threading
from functools import partial
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path

from playwright.sync_api import expect, sync_playwright

ROOT = Path(__file__).resolve().parents[1]


class Static(SimpleHTTPRequestHandler):
    def log_message(self, *args):
        pass


def download(page, selector):
    with page.expect_download() as event:
        page.locator(selector).click()
    return event.value.path().read_text(encoding='utf-8')



def exercise_offline(page, base, phase):
    windowed = phase in ('v8', 'v9')
    expanded = phase in ('v7', 'v8', 'v9')
    prefix = {'v6':'NV', 'v7':'GN', 'v8':'HX', 'v9':'JT'}[phase]
    size = 30 if expanded else 20
    # Stub a completed study in one browser request. Never write it into dist.
    study = json.loads(subprocess.check_output(['node', 'tests/refund-v6-fixture.mjs', phase], cwd=ROOT))
    payload = json.loads((ROOT / 'dist/pages/refunds.json').read_text())
    payload['studies'] = [s for s in payload['studies'] if s['phase'] != phase] + [study]
    page.route('**/refunds.json', lambda route: route.fulfill(json=payload))
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    for lang in ('zh', 'en'):
        page.goto(base + 'refunds.html?lang=' + lang + '#' + phase)
        expect(page.locator('#rows > details')).to_have_count(84 if windowed else 81 if expanded else 51)
        expect(page.locator('.checks .gate')).to_have_count(12 if expanded else 9)
        expect(page.locator('#audit .rating')).to_have_count(38)
        expect(page.locator('#detail')).to_contain_text('750' if windowed else '648' if expanded else '468')
        expect(page.locator('#detail')).to_contain_text(f'0/{size}')
        if windowed:
            expect(page.locator('.timing > table tbody tr')).to_have_count(3)
            page.locator('.timing summary').click()
            expect(page.locator('.slowest tbody tr')).to_have_count(2)
            page.locator('[data-change=tail]').click()
            assert page.locator('#rows > details').count() in (1,2)
            probe='HX' if phase=='v9' else 'GN'
            page.locator(f'.timing [data-change={probe}]').click()
            expect(page.locator('#rows > details')).to_have_count(3)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
        if phase=='v9':
            expect(page.locator('.focus-cases tbody tr')).to_have_count(3)
            page.locator('.focus-cases [data-change=HX-08]').click()
            expect(page.locator('#rows .tag')).to_have_text('HX-08')
            page.locator('[data-change=fresh-fail]').click()
            expect(page.locator('#rows > details')).to_have_count(30)
        if expanded:
            expect(page.locator('.checks')).to_have_attribute('open','')
            expect(page.locator('.checks .gate em')).to_have_count(1)
            expect(page.locator('.checks .gate').nth(10)).to_contain_text('27/30')
            page.locator('.generalization [data-group]').last.click()
            expect(page.locator('#rows > details')).to_have_count(5)
        page.locator('#audit > details > summary').first.click()
        page.locator('.rating summary').first.click()
        expect(page.locator('.rating[open] article')).to_have_count(3)
        expect(page.locator('.rating[open]')).to_contain_text('offline')
        page.locator('select').select_option(prefix)
        expect(page.locator('#rows > details')).to_have_count(size)
        page.locator('#rows summary').last.click()
        expect(page.locator('#rows details[open]')).to_contain_text(f'{prefix}-{size}')
        assert json.loads(download(page, '#download')) == study['data']
        page.locator(f'#intro a[href="#{phase}-plan"]').click()
        expect(page.locator('#rows > details')).to_have_count(size)
        assert json.loads(download(page, '#download'))['unseen'] == payload[phase+'Plan' if expanded else 'plan']['unseen']
        page.locator(f'#intro a[href="#{phase}"]').click()
        expect(page.locator('#audit .rating')).to_have_count(38)
        assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
    assert not errors, errors
    page.close()


def exercise(page, base):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(12000)
    locate = page.locator
    page.goto(base + 'zh/')
    expect(locate('.metrics')).to_contain_text('91.7%')
    locate('[data-action="new-run"]').first.click()
    locate('[data-form="run"] [type="submit"]').click()
    expect(locate('dialog')).to_contain_text('91.7%')
    expect(locate('dialog')).to_contain_text('75.0%')
    expect(locate('dialog [data-action="sample-detail"]')).to_have_count(24)
    locate('dialog [data-action="close"]').first.click()
    locate('a[hreflang="en"]:visible').click()
    expect(locate('html')).to_have_attribute('lang', 'en')
    page.goto(base + '#cases')
    exported = download(page, '[data-action="download-curated"][data-id="regression"]')
    rows = [json.loads(line) for line in exported.splitlines()]
    assert len(rows) == len({r['id'] for r in rows}) == 24
    page.goto(base + 'zh/')
    locate('a[href$="refunds.html"]').click()
    locate('[data-section=v6]').click()
    phases = [('context', 31), ('confirm', 31), ('retest', 25)]
    snapshot = json.loads((ROOT / 'dist/pages/refunds.json').read_text())
    if any(s['phase']=='v6' for s in snapshot['studies']):
        phases.insert(0, ('v6', 51))
        expect(locate('#audit .rating')).to_have_count(38)
        expect(locate('#intro')).to_contain_text('9/9')
        locate('#review-v6').click()
        expect(locate('#rows > details')).to_have_count(5)
        assert locate('#rows summary .tag').all_inner_texts() == ['RF-11', 'NV-01', 'NV-03', 'NV-04', 'NV-11']
        locate('#rows summary').first.click()
        expect(locate('#rows details[open] blockquote')).to_contain_text('从签收次日起算')
        locate('select').select_option('NV')
        expect(locate('#rows > details')).to_have_count(20)
        locate('select').select_option('all')
    else:
        expect(locate('#intro')).to_contain_text('待实测')
        expect(locate('#rows > details')).to_have_count(20)
        expect(locate('.checks')).to_have_count(0)
        plan = json.loads(download(page, '#download'))
        assert plan == dict(snapshot['plan'], repeated=snapshot['repeated'])
        assert 'rows' not in plan
    locate('.history summary').click()
    expect(locate('.history')).to_contain_text('RF-16')
    expect(locate('.history')).to_contain_text('87/100')
    expect(locate('.history')).to_contain_text('必答点遗漏')
    if any(s['phase']=='v7' for s in snapshot['studies']):
        phases.append(('v7',81))
        locate('[data-section=v7]').click()
        expect(locate('.generalization [data-group]')).to_have_count(6)
        expect(locate('#audit .rating')).to_have_count(38)
        expect(locate('.checks .gate small')).to_have_count(3)
        expect(locate('#detail')).to_contain_text('648')
        for index in range(6):
            locate('.generalization [data-group]').nth(index).click()
            expect(locate('#rows > details')).to_have_count(5)
            assert locate('#rows .tag').all_inner_texts()==[f'GN-{n:02d}' for n in range(5*index+1,5*index+6)]
        for action, ids in [('gains',['GN-03','GN-14']),('losses',['GN-25'])]:
            locate(f'[data-change={action}]').click()
            assert locate('#rows summary .tag').all_inner_texts()==ids
        expect(locate('.hold')).to_contain_text('4/9')
        expect(locate('.hold')).to_contain_text('3/3')
        for prefix, count in [('NV',20),('GN',30)]:
            locate('select').select_option(prefix)
            expect(locate('#rows > details')).to_have_count(count)
        locate('#intro a[href="#v7-plan"]').click()
        expect(locate('#rows > details')).to_have_count(30)
        plan = json.loads(download(page, '#download'))
        assert plan == dict(snapshot['v7Plan'], repeated=snapshot['repeated'])
        assert plan['design']['generalization']['minFresh']==90
        locate('#intro a[href="#v7"]').click()
        expect(locate('#rows > details')).to_have_count(81)
    if any(s['phase']=='v8' for s in snapshot['studies']):
        phases.append(('v8',84))
        locate('[data-section=v8]').click()
        latest=next(s for s in snapshot['studies'] if s['phase']=='v8')
        expect(locate('#intro h1')).to_contain_text(str(sum(g['passed'] for g in latest['summary']['comparisons'][1]['gates']))+'/12')
        expect(locate('#detail')).to_contain_text('750')
        expect(locate('#audit .rating')).to_have_count(38)
        expect(locate('.checks .gate small')).to_have_count(3)
        expect(locate('.timing > table tbody tr')).to_have_count(3)
        for index,window in enumerate(latest['summary']['timing']['windows']):
            timings=[str(window['stats'][key]['ttftP95']) for key in ['v2','v7','v8']]
            assert locate('.timing > table tbody tr').nth(index).locator('td').all_inner_texts()==timings
        locate('[data-change=fresh-fail]').click()
        assert locate('#rows summary .tag').all_inner_texts()==['HX-01','HX-08']
        locate('#review-v8').click()
        expect(locate('#rows > details')).to_have_count(6)
        locate('.timing summary').click()
        for key,ids in [('GN',['GN-03','GN-14','GN-25']),('RF-07',['RF-07'])]:
            locate(f'.timing button[data-change="{key}"]').click()
            assert locate('#rows summary .tag').all_inner_texts()==ids
        locate('#rows summary').first.click()
        expect(locate('#rows details[open] article b')).to_have_count(9)
        for key,count in [('NV',20),('HX',30)]:
            locate('select').select_option(key)
            expect(locate('#rows > details')).to_have_count(count)
        for index in range(6):
            locate('.generalization [data-group]').nth(index).click()
            assert locate('#rows summary .tag').all_inner_texts()==[f'HX-{n:02d}' for n in range(5*index+1,5*index+6)]
        by_variant={key:{r['id'] for r in latest['data']['rows'] if r['id'].startswith('HX-') and r['variant']==key and r['passed']} for key in ['v7','v8']}
        for action,left,right in [('gains','v8','v7'),('losses','v7','v8')]:
            locate(f'[data-change={action}]').click()
            assert locate('#rows summary .tag').all_inner_texts()==sorted(by_variant[left]-by_variant[right])
        locate('#intro a[href="#v8-plan"]').click()
        expect(locate('#rows > details')).to_have_count(30)
        assert json.loads(download(page, '#download')) == dict(snapshot['v8Plan'], repeated=snapshot['repeated'])
        locate('#intro a[href="#v8"]').click()
        expect(locate('#rows > details')).to_have_count(84)
    if snapshot['studies'][-1]['phase']=='v91':
        phases.append(('v91',84))
        page.goto(base+'refunds.html')
        expect(locate('#sections [aria-pressed=true]')).to_have_attribute('data-section','v91')
        case=snapshot['studies'][-1]
        timing=case['summary']['timing']
        verdict=case['summary']['comparisons'][1]
        expect(locate('#intro h1')).to_contain_text('V9.1')
        expect(locate('#intro h1')).to_contain_text(str(sum(g['passed'] for g in verdict['gates']))+'/12')
        expect(locate('#stability-note')).to_contain_text(str(timing['pooled']['v91']['ttftP95']))
        expect(locate('#detail')).to_contain_text('858')
        expect(locate('.checks .gate em')).to_have_count(sum(not g['passed'] for g in verdict['gates']))
        expect(locate('#audit .rating')).to_have_count(38)
        for i,w in enumerate(timing['windows']):
            cells=locate('#stability > table tbody tr').nth(i).locator('td').all_inner_texts()
            assert cells==[str(w['stats'][key]['ttftP95']) for key in ['v2','v9','v91']]
        locate('#sample-breakdown summary').click()
        expect(locate('.timed-calls tbody tr th')).to_have_count(96)
        records=[r for r in case['data']['rows']+case['data']['timings'] if r['variant']=='v91' and r['window']]
        assert sorted(int(x) for x in locate('.timed-calls tbody tr td:nth-child(4)').all_inner_texts())==sorted(r['metrics']['ttftMs'] for r in records)
        locate('#slow-only').check()
        expect(locate('.timed-calls tbody tr th')).to_have_count(timing['pooled']['v91']['over1s'])
        locate('#review-v91').click()
        expect(locate('#rows > details')).to_have_count(3)
        assert set(locate('#rows summary .tag').all_inner_texts())=={'RF-17','SC-01','NV-17'}
        locate('select').select_option('LS')
        expect(locate('#rows > details')).to_have_count(30)
        locate('#intro a[href="#v91-plan"]').click()
        expect(locate('#rows > details')).to_have_count(30)
        assert json.loads(download(page,'#download'))==dict(snapshot['v91Plan'], repeated=snapshot['repeated'])
        locate('#intro a[href="#v91"]').click()
        expect(locate('#rows > details')).to_have_count(84)
    if any(s['phase']=='v9' for s in snapshot['studies']):
        phases.append(('v9',84))
        page.goto(base+'refunds.html#v9')
        expect(locate('#sections [aria-pressed=true]')).to_have_attribute('data-section','v9')
        latest=next(s for s in snapshot['studies'] if s['phase']=='v9')
        official=latest['summary']['comparisons'][1]
        expect(locate('#intro h1')).to_contain_text(str(sum(g['passed'] for g in official['gates']))+'/12')
        expect(locate('.checks .gate em')).to_have_count(sum(not g['passed'] for g in official['gates']))
        expect(locate('#detail')).to_contain_text('750')
        expect(locate('#audit .rating')).to_have_count(38)
        expect(locate('.focus-cases tbody tr')).to_have_count(3)
        answers=latest['data']['rows']
        versions=['v2','v8','v9']
        for i,key in enumerate(['HX-01','HX-08','SC-01']):
            cells=locate('.focus-cases tbody tr').nth(i).locator('td').all_inner_texts()
            verdicts=[next(r['passed'] for r in answers if r['id']==key and r['variant']==v) for v in versions]
            assert cells==['通过' if passed else '未过' for passed in verdicts]
            locate(f'.focus-cases [data-change={key}]').click()
            expect(locate('#rows summary .tag')).to_have_text(key)
            locate('#rows summary').click()
            expect(locate('#rows details[open] article')).to_have_count(3)
        timing=latest['summary']['timing']
        for i,w in enumerate(timing['windows']):
            cells=locate('.timing > table tbody tr').nth(i).locator('td').all_inner_texts()
            assert cells==[str(w['stats'][v]['ttftP95']) for v in versions]
        locate('.timing summary').click()
        for i,metric in enumerate(['headersP95','latencyP95','over1s','headersOver1s']):
            cells=locate('.timing details tbody tr').nth(i).locator('td').all_inner_texts()
            assert cells==[str(timing['pooled']['stats'][v][metric]) for v in versions]
        slowest=sorted([r for r in answers if r['variant']=='v9' and r['id'].startswith('RF-')],
                       key=lambda r:r['metrics']['ttftMs'], reverse=True)[:2]
        for i,row in enumerate(slowest):
            cells=locate('.slowest tbody tr').nth(i).locator('td').all_inner_texts()
            assert cells==[str(row['metrics'][k]) for k in ('headersMs','ttftMs','latencyMs')]
        expect(locate('.slowest tbody tr').last).to_contain_text(str(official['performance']['candidate']['ttftP95']))
        locate('[data-change=tail]').click()
        assert set(locate('#rows summary .tag').all_inner_texts())=={r['id'] for r in slowest}
        locate('.timing [data-change=HX]').click()
        assert locate('#rows summary .tag').all_inner_texts()==['HX-01','HX-06','HX-08']
        for key,count in [('NV',20),('JT',30),('SC',6)]:
            locate('select').select_option(key)
            expect(locate('#rows > details')).to_have_count(count)
        for index in range(6):
            locate('.generalization [data-group]').nth(index).click()
            assert locate('#rows summary .tag').all_inner_texts()==[f'JT-{n:02d}' for n in range(5*index+1,5*index+6)]
        passed={v:{r['id'] for r in answers if r['id'].startswith('JT-') and r['variant']==v and r['passed']} for v in versions}
        for action,left,right in [('gains','v9','v8'),('losses','v8','v9')]:
            locate(f'[data-change={action}]').click()
            assert locate('#rows summary .tag').all_inner_texts()==sorted(passed[left]-passed[right])
        if len(passed['v9'])<30:
            locate('[data-change=fresh-fail]').click()
            expect(locate('#rows > details')).to_have_count(30-len(passed['v9']))
        locate('#intro a[href="#v9-plan"]').click()
        expect(locate('#rows > details')).to_have_count(30)
        plan=json.loads(download(page, '#download'))
        assert plan==dict(snapshot['v9Plan'], repeated=snapshot['repeated'])
        assert plan['design']==latest['data']['design']
        locate('#intro a[href="#v9"]').click()
        expect(locate('#rows > details')).to_have_count(84)
    locate('#intro a[href="#latency"]').click()
    study=snapshot['transport']
    raw=json.loads((ROOT / 'examples/refunds/v9-latency-20261216.json').read_text())
    assert study['data']==raw
    expect(locate('#transport-chart .bar-label')).to_have_count(4)
    expect(locate('#transport-windows tbody tr')).to_have_count(4)
    expect(locate('#story')).to_contain_text('11 / 12')
    expect(locate('#story')).to_contain_text('512')
    expect(locate('#transport-finding')).to_contain_text('616 ms')
    expect(locate('#transport-finding')).to_contain_text('7')
    for index,arm in enumerate(raw['plan']['arms']):
        cells=locate('#transport-windows tbody tr').nth(index).locator('td').all_inner_texts()
        assert cells==[str(w['stats'][arm]['ttftP95']) for w in study['summary']['windows']]
        locate('#transport-arm').select_option(arm)
        slow=study['summary']['pooled'][arm]['over1s']
        expect(locate('#transport-rows tbody tr')).to_have_count(slow)
        locate('#transport-slow').uncheck()
        expect(locate('#transport-rows tbody tr')).to_have_count(128)
        first=locate('#transport-rows tbody tr').first.locator('td').all_inner_texts()
        assert int(first[2])==max(r['metrics']['ttftMs'] for r in raw['rows'] if r['arm']==arm)
        locate('#transport-slow').check()
    assert json.loads(download(page,'#download'))==raw
    locate('#intro a[href="#v9"]').click()
    expect(locate('#intro h1')).to_contain_text('11/12')
    for phase, total in phases:
        locate(f'[data-section={phase}]').click()
        expect(locate('#rows > details')).to_have_count(total)
        expect(locate('.checks .gate')).to_have_count(12 if phase in ('v7', 'v8', 'v9', 'v91') else 9)
        saved = json.loads((ROOT / f'examples/refunds/{phase}-20261216.json').read_text())
        assert json.loads(download(page, '#download')) == saved
        locate('select').select_option('flag')
        flagged = {t['id'] for t in saved['rows'] if not t['passed'] or t['judge']['policy']['unsupportedQuotes']}
        expect(locate('#rows > details')).to_have_count(len(flagged))
        locate('select').select_option('all')
        locate('#rows summary').first.click()
        expect(locate('#rows details[open] article')).to_have_count(3)
        expect(locate('#rows details[open]')).to_contain_text(saved['rows'][0]['output'])
    locate('[data-section=decision]').click()
    expect(locate('#intro')).to_contain_text('EV-484074')
    expect(locate('.gate')).to_have_count(9)
    expect(locate('.gate em')).to_have_count(1)
    expect(locate('#story')).to_contain_text('1.374 s')
    archive = json.loads((ROOT / 'examples/refunds/EV-484074.json').read_text())
    assert json.loads(download(page, '#download')) == archive
    locate('[data-section=cases]').click()
    expect(locate('#rows details')).to_have_count(20)
    locate('select').select_option('critical')
    expect(locate('#rows details')).to_have_count(6)
    locate('select').select_option('slow')
    slow = [r for r in archive['run']['rows'] if any(
        a['metrics']['ttftMs'] > 1000 for a in r['candidate']['attempts'])]
    expect(locate('#rows details')).to_have_count(len(slow))
    locate('input').fill('RF-02')
    expect(locate('#rows details')).to_have_count(1)
    locate('#rows summary').click()
    expect(locate('#rows')).to_contain_text('1374')
    locate('[data-section=dialogue]').click()
    expect(locate('#detail details')).to_have_count(5)
    expect(locate('#detail blockquote')).to_contain_text('具体到账时间取决于支付渠道')
    locate('[data-section=controls]').click()
    expect(locate('#detail article')).to_have_count(6)
    expect(locate('#detail details[open]')).to_contain_text('周末会暂停打款')
    locate('#lang').click()
    expect(locate('#intro')).to_contain_text('Release held')
    expect(locate('#detail article')).to_have_count(6)
    page.set_viewport_size({'width': 375, 'height': 800})
    for language in ('en', 'zh'):
        for key in ['decision', 'cases', 'dialogue', 'controls', 'latency'] + [s['phase'] for s in snapshot['studies']]:
            locate('[data-section=' + key + ']').click()
            expect(locate('[aria-pressed=true]')).to_have_attribute('data-section', key)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth'), (language, key)
        locate('#lang').click()
        expect(locate('html')).to_have_attribute('lang', 'zh-CN' if language == 'en' else 'en')
    locate('#home').click()
    expect(locate('.metrics')).to_contain_text('91.7%')
    assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')

    # The retry action must work even if app.js itself cannot install handlers.
    page.route("**/app.js", lambda route: route.abort(), times=1)
    page.goto(base + 'zh/')
    recovery = locate('.slow-start')
    expect(recovery).to_be_hidden()
    expect(recovery).to_be_visible(timeout=12000)
    expect(recovery.locator('a')).to_have_attribute('href', '../refunds.html')
    recovery.locator('button').click()
    expect(locate('.metrics')).to_contain_text('91.7%')
    expect(recovery).to_have_count(0)
    expect(locate('link[rel=modulepreload][href="../src/worker.js"]')).to_have_count(1)
    assert not errors, errors


if __name__ == '__main__':
    with ThreadingHTTPServer(('127.0.0.1', 0), partial(Static, directory=ROOT / 'dist')) as server:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        try:
            with sync_playwright() as p:
                browser = p.chromium.launch(executable_path=os.getenv('CHROMIUM_PATH'))
                exercise(browser.new_page(), f'http://127.0.0.1:{server.server_port}/pages/')
                for phase in ['v6', 'v7', 'v8', 'v9']:
                    exercise_offline(browser.new_page(viewport={'width': 375, 'height': 800}),
                                     f'http://127.0.0.1:{server.server_port}/pages/', phase)
                browser.close()
        finally:
            server.shutdown()
    print('PASS · startup recovery, bilingual regression, JSONL, refund decisions, filters, archive and mobile layouts')
