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
    v8 = phase == 'v8'
    expanded = phase in ('v7', 'v8')
    prefix = 'HX' if v8 else 'GN' if expanded else 'NV'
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
        expect(page.locator('#rows > details')).to_have_count(84 if v8 else 81 if expanded else 51)
        expect(page.locator('.checks .gate')).to_have_count(12 if expanded else 9)
        expect(page.locator('#audit .rating')).to_have_count(38)
        expect(page.locator('#detail')).to_contain_text('750' if v8 else '648' if expanded else '468')
        expect(page.locator('#detail')).to_contain_text(f'0/{size}')
        if v8:
            expect(page.locator('.timing > table tbody tr')).to_have_count(3)
            page.locator('.timing summary').click()
            page.locator('.timing [data-change=GN]').click()
            expect(page.locator('#rows > details')).to_have_count(3)
            assert page.evaluate('document.documentElement.scrollWidth <= innerWidth')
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
    if snapshot['studies'][-1]['phase']=='v8':
        phases.append(('v8',84))
        locate('[data-section=v8]').click()
        latest=snapshot['studies'][-1]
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
    for phase, total in phases:
        locate(f'[data-section={phase}]').click()
        expect(locate('#rows > details')).to_have_count(total)
        expect(locate('.checks .gate')).to_have_count(12 if phase in ('v7', 'v8') else 9)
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
        for key in ['decision', 'cases', 'dialogue', 'controls'] + [s['phase'] for s in snapshot['studies']]:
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
                for phase in ['v6', 'v7', 'v8']:
                    exercise_offline(browser.new_page(viewport={'width': 375, 'height': 800}),
                                     f'http://127.0.0.1:{server.server_port}/pages/', phase)
                browser.close()
        finally:
            server.shutdown()
    print('PASS · startup recovery, bilingual regression, JSONL, refund decisions, filters, archive and mobile layouts')
