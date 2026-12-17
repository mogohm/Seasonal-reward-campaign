from playwright.sync_api import sync_playwright
from pathlib import Path
root=Path(__file__).resolve().parents[1]
out=root/'reference'/'v3-screens';out.mkdir(exist_ok=True)
with sync_playwright() as p:
 b=p.chromium.launch(executable_path='/usr/bin/chromium',args=['--no-sandbox']);page=b.new_page(viewport={'width':390,'height':844},device_scale_factor=1)
 errors=[];page.on('pageerror',lambda e:errors.append(str(e)))
 html=(root/'prototype/standalone.html').read_text()
 # Inline-only render: browser policy blocks navigation. A test storage adapter
 # simulates persisted state; does not prove browser reload or server persistence.
 storage={}
 def load():
  import json
  bootstrap='<script>Object.defineProperty(window,"sessionStorage",{configurable:true,value:{data:'+json.dumps(storage)+',getItem(k){return this.data[k]||null},setItem(k,v){this.data[k]=v}}});</script>'
  # IIFE isolates declarations so rerender can simulate a fresh JS context.
  src=html.replace('<script>','<script>(()=>{',1).replace('</script></body>','})();</script></body>')
  page.set_content(src.replace('<script>(()=>{',bootstrap+'<script>(()=>{',1));page.wait_for_timeout(200)
 def reload_sim():
  nonlocal_dummy=None
  storage.update(page.evaluate('sessionStorage.data'));load()
 load()
 def shot(n):
  page.wait_for_timeout(150);page.screenshot(path=str(out/(n+'.png')));print(n,'height',page.evaluate('document.documentElement.scrollHeight'))
 def login(id,phone):
  page.locator('[data-action=join]').first.click();assert page.locator('#continue').is_disabled();page.locator('#consent').check();page.locator('#continue').click();page.locator('#brand').fill(id);page.locator('#mobile').fill(phone);page.locator('#verifyBtn').click()
 shot('01-landing');page.locator('[data-action=join]').first.click();shot('02-terms');assert page.locator('#continue').is_disabled();page.locator('#consent').check();page.locator('#continue').click();shot('03-verify');page.locator('#brand').fill('wrong');page.locator('#mobile').fill('0800000001');page.locator('#verifyBtn').click();assert page.locator('#error').is_visible();page.locator('#brand').fill('DEMO001');page.locator('#verifyBtn').click();shot('04-select');page.locator('[data-gift="4"]').click();page.wait_for_selector('.open-art');page.wait_for_timeout(1100);shot('05-opening');page.wait_for_selector('.ticket');shot('06-result');ref=page.locator('.data-row').last.locator('b').inner_text();reload_sim();page.wait_for_selector('.ticket');assert ref==page.locator('.data-row').last.locator('b').inner_text();assert page.locator('[data-action=select]').count()==0
 page.locator('#demo').click();page.locator('[data-case=returning]').click();login('DEMO002','0800000002');assert page.locator('.scene').is_visible();assert page.locator('[data-action=history]').is_visible();page.locator('[data-action=history]').click();page.locator('[data-history="0"]').click();assert page.locator('.ticket').is_visible();page.locator('[data-action=select]').click();page.locator('[data-gift="0"]').click();page.wait_for_selector('.open-art');reload_sim();page.wait_for_selector('.ticket');assert page.locator('[data-action=select]').count()==0;assert page.evaluate('JSON.parse(sessionStorage.getItem("christmas-v3-demo")).results.length')==2
 page.locator('#demo').click();page.locator('[data-case=exhausted]').click();login('DEMO003','0800000003');assert page.locator('.ticket').is_visible();assert page.locator('[data-action=select]').count()==0
 for w,h in [(375,812),(430,932),(768,1024),(1440,900)]:
  page.set_viewport_size({'width':w,'height':h});page.locator('[data-action=home]').click();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth');page.locator('#demo').click();page.locator('[data-case=exhausted]').click();login('DEMO003','0800000003');assert page.locator('.ticket').is_visible();assert page.evaluate('document.documentElement.scrollWidth<=innerWidth')
 assert not errors,errors
 print('PASS fresh, consent, invalid credentials, returning with chances, history, exhausted, simulated state restoration, viewport overflow, no uncaught JS errors')
 b.close()
