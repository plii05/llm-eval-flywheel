"""Run after npm run build:pages. Playwright is a test-only dependency."""
import json
import os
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
    for phase, total in [('context', 31), ('confirm', 31), ('retest', 25)]:
        locate(f'[data-section={phase}]').click()
        expect(locate('#rows > details')).to_have_count(total)
        expect(locate('.checks .gate')).to_have_count(9)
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
        for key in ('decision', 'cases', 'dialogue', 'controls', 'retest', 'confirm', 'context'):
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
                browser.close()
        finally:
            server.shutdown()
    print('PASS · startup recovery, bilingual regression, JSONL, refund decisions, filters, archive and mobile layouts')
