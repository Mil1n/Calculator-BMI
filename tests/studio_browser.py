"""Body Studio browser regression: synthetic fixtures only, no external traffic."""
import json
import os
import pathlib
import time
from datetime import datetime,timedelta
from urllib.parse import urlparse
from playwright.sync_api import sync_playwright,expect
BASE=os.environ.get('BASE_URL','http://127.0.0.1:4173/')
KEY='bmi-body-studio-v1'
LEGACY='bmi-calculator-history'
DIARY='bmi-wellness-journal-v1'
fixture_date=(datetime.now()-timedelta(days=2)).date().isoformat()
today=datetime.now().date().isoformat()

def value(page,key):
    return page.evaluate('(k)=>localStorage.getItem(k)',key)
def clicktab(page,key):
    page.locator('#studio-tab-'+key).click()
    expect(page.locator('#studio-'+key)).to_be_visible()

with sync_playwright() as pw:
    browser=pw.chromium.launch(executable_path=os.environ.get('CHROMIUM_PATH'),args=['--no-sandbox'])
    for width in (320,390,1440):
        ctx=browser.new_context(viewport={'width':width,'height':900})
        errors=[];external=[]
        ctx.on('page',lambda p:p.on('pageerror',lambda e:errors.append(str(e))))
        ctx.route('https://**/*',lambda route:(external.append(route.request.url),route.abort()))
        page=ctx.new_page()
        page.goto(BASE)
        bmi=page.locator('[data-bmi-form]')
        page.locator('#height').fill('175');page.locator('#weight').fill('69');page.locator('#age').fill('30')
        bmi.locator('button[type=submit]').click()
        expect(page.locator('#history-content')).to_contain_text('22')
        original=value(page,LEGACY)
        assert original and len(json.loads(original))==1
        diary=json.dumps([{'date':today,'mood':'okay','sleep':None,'note':'SYNTHETIC PRIVATE NOTE'}])
        page.evaluate('([k,v])=> localStorage.setItem(k,v)',[DIARY,diary])
        with ctx.expect_page() as popup:page.locator('.studio-launch').click()
        studio=popup.value
        studio.wait_for_load_state('domcontentloaded')
        studio.on('dialog',lambda dialog:dialog.accept())
        expect(studio.locator('#studio-measure')).to_be_visible()
        for tab in ('measure','analytics','habits','report','backup'):
            clicktab(studio,tab)
            assert studio.locator('#studio-'+tab).inner_text().strip(),tab
            assert studio.evaluate('document.documentElement.scrollWidth <= innerWidth+2'),tab
        local=urlparse(studio.url).path=='/studio.html'
        if local:
            expect(studio.locator('#studio-backup input[type=password]').first).to_be_visible()
        else:
            assert studio.locator('#studio-backup input[type=password]:enabled').count()==0
        # The calculator history is not copied automatically and no state persisted.
        assert value(studio,KEY) is None
        studio.locator('#studio-legacy').click()
        expect(studio.locator('#studio-data-status')).to_contain_text('1 / 1')
        clicktab(studio,'measure')
        panel=studio.locator('#studio-measure')
        panel.locator('[name=measureDate]').fill(fixture_date)
        panel.locator('[name=weightKg]').fill('70')
        panel.locator('[name=waistCm]').fill('80')
        panel.locator('button[type=submit]').click()
        expect(panel.locator('.measure-table tbody tr')).to_have_count(1)
        panel.locator('[name=measureDate]').fill(today)
        panel.locator('[name=weightKg]').fill('71')
        panel.locator('[name=waistCm]').fill('81')
        panel.locator('button[type=submit]').click()
        expect(panel.locator('.measure-table tbody tr')).to_have_count(2)
        assert value(studio,KEY) is None
        clicktab(studio,'habits')
        habit=studio.locator('#studio-habits')
        habit.locator('input[type=text]').first.fill('Fixture routine')
        habit.locator('button[type=submit]').first.click()
        habit.get_by_role('button',name='Fixture routine · Выполнено').click()
        expect(habit.get_by_role('button',name='Fixture routine · Выполнено')).to_have_attribute('aria-pressed','true')
        clicktab(studio,'analytics')
        expect(studio.locator('#studio-analytics')).to_contain_text('70,5')
        clicktab(studio,'report')
        report=studio.locator('#studio-report')
        expect(report.locator('.bs-report-table')).to_be_visible()
        assert 'SYNTHETIC PRIVATE NOTE' not in report.inner_text()
        with studio.expect_download() as downloaded:report.locator('.bs-report-primary').click()
        pdf=pathlib.Path(downloaded.value.path()).read_bytes()
        assert pdf.startswith(b'%PDF-1.4') and b'%%EOF' in pdf and len(pdf)>10000
        assert b'SYNTHETIC PRIVATE NOTE' not in pdf
        # Export opt-in and explicit archive flow on dedicated loopback only.
        if local and width==390:
            clicktab(studio,'backup')
            backup=studio.locator('#studio-backup')
            exp=backup.locator('form').first
            exp.locator('input[type=password]').nth(0).fill('synthetic fixture only 123')
            exp.locator('input[type=password]').nth(1).fill('synthetic fixture only 123')
            exp.locator('button[type=submit]').click()
            download_btn=exp.locator('button').last
            expect(download_btn).to_be_enabled(timeout=12000)
            with studio.expect_download() as encrypted:download_btn.click()
            archive=pathlib.Path(encrypted.value.path()).read_bytes()
            assert archive.startswith(b'BODYBK01') and b'Fixture routine' not in archive
            imp=backup.locator('form').nth(1)
            imp.locator('input[type=file]').set_input_files({'name':'test.mbody','mimeType':'application/octet-stream','buffer':archive})
            imp.locator('input[type=password]').fill('synthetic fixture only 123')
            imp.locator('button[type=submit]').click()
            expect(backup.locator('.studio-backup-preview')).to_be_visible(timeout=12000)
            assert value(studio,KEY) is None
            # Explicitly apply archive; omitted legacy copy is not the original.
            backup.locator('.studio-backup-danger').click()
            expect(backup.locator('.studio-backup-preview')).to_be_hidden()
            clicktab(studio,'measure')
            expect(studio.locator('.measure-table tbody tr')).to_have_count(2)
        # Consent to save *only* new Studio state. Existing app keys untouched.
        studio.locator('#studio-persist').click()
        expect(studio.locator('#studio-persist')).to_have_attribute('aria-pressed','true')
        data=json.loads(value(studio,KEY))
        assert len(data['measurements'])==2 and len(data['habits'])==1 and len(data['checks'])==1
        assert value(studio,LEGACY)==original and value(studio,DIARY)==diary
        studio.locator('#studio-lang').select_option('en')
        studio.locator('#studio-units').select_option('imperial')
        clicktab(studio,'measure')
        expect(studio.locator('#studio-measure')).to_contain_text('lb')
        expect(studio.locator('html')).to_have_attribute('lang','en')
        studio.locator('#studio-theme').select_option('dark')
        expect(studio.locator('html')).to_have_attribute('data-theme','dark')
        assert json.loads(value(studio,KEY))==data
        # First visit can complete before the worker claims the popup.
        studio.evaluate('navigator.serviceWorker.ready')
        if not studio.evaluate('() => Boolean(navigator.serviceWorker.controller)'):studio.reload(wait_until='domcontentloaded')
        for _ in range(80):
            if studio.evaluate('() => Boolean(navigator.serviceWorker.controller)'):break
            time.sleep(.1)
        else: raise AssertionError('Service worker not controlling Studio')
        ctx.set_offline(True)
        studio.reload(wait_until='domcontentloaded')
        clicktab(studio,'measure')
        expect(studio.locator('.measure-table tbody tr')).to_have_count(2)
        clicktab(studio,'habits')
        expect(studio.locator('#studio-habits')).to_contain_text('Fixture routine')
        assert not errors,errors
        assert not external,external
        assert value(studio,LEGACY)==original and value(studio,DIARY)==diary
        # Explicit remove of Studio copy cannot remove the original.
        studio.locator('#studio-reset').click()
        assert value(studio,KEY) is None
        assert value(studio,LEGACY)==original and value(studio,DIARY)==diary
        print(f'{width}px: old BMI, 5 panels, measurement/habits, analytics, PDF, archive gate, opt-in/storage isolation, offline and reset passed')
        ctx.close()
    browser.close()
