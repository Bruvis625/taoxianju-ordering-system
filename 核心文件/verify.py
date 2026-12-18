from playwright.sync_api import sync_playwright
import os,subprocess,time,pathlib
pathlib.Path('screens').mkdir(exist_ok=True)
server=subprocess.Popen(['node','server.js'],env=dict(os.environ,PORT='3218',TEST_DB=':memory:',AI_URL=''))
url='http://127.0.0.1:3218'
try:
 with sync_playwright() as p:
  browser=p.chromium.launch(channel="chrome")
  def page(route,w=412,h=880):
   a=browser.new_page(viewport=dict(width=w,height=h),device_scale_factor=1.5)
   a.set_default_timeout(4000)
   a.on('pageerror',lambda e: print('ERROR',e))
   a.goto(url+route)
   return a
  def click(a,t): a.get_by_text(t,exact=True).first.click()
  def shot(a,n): a.screenshot(path='screens/'+n+'.png')
  k=page('/kitchen',1060,680)
  a=page('/admin',950,850)
  start=time.monotonic()
  c=page('/')
  c.wait_for_selector('article')
  shot(c,'1-menu')
  click(c,'问菜单 · 帮我选 →')
  click(c,'不吃辣')
  shot(c,'2-assistant')
  c.locator('dialog article button').first.click()
  click(c,'选好了，返回菜单')
  click(c,'小菜')
  c.locator('article button').nth(1).click()
  click(c,'去结算 →')
  click(c,'打包')
  click(c,'堂食')
  assert '¥25' in c.locator('#lines').inner_text()
  click(c,'打包')
  click(c,'不要葱')
  assert c.locator('#note').input_value()=='不要葱'
  assert '¥26' in c.locator('#lines').inner_text()
  c.locator('input[type=checkbox]').uncheck()
  shot(c,'3-checkout')
  click(c,'确认下单')
  k.wait_for_selector('.ticket')
  print('Seconds',time.monotonic()-start)
  assert '¥26' in k.locator('.ticket').inner_text()
  assert '无需餐具' in k.locator('.ticket').inner_text()
  shot(k,'4-kitchen')
  click(k,'接单制作')
  c.get_by_text('正在制作').wait_for()
  click(k,'完成出餐')
  c.get_by_text('请取餐',exact=True).wait_for()
  click(c,'返回菜单')
  click(c,'全部')
  c.locator('article button').first.click()
  click(c,'去结算 →')
  click(a,'编辑')
  a.locator('[name=price]').fill('23.50')
  click(a,'保存修改')
  c.get_by_text('¥23.50',exact=True).first.wait_for()
  assert not c.locator('dialog').is_visible()
  click(a,'售罄')
  c.locator('article button:disabled').first.wait_for()
  assert '¥0' in c.locator('footer').inner_text()
  a.wait_for_timeout(3400)
  shot(a,'5-admin')
  assert '¥26' in k.locator('.ticket').first.text_content()
  click(a,'恢复')
  c.locator('article button:enabled').first.wait_for()
  req=c.request
  body=dict(token='b'*32,mode='堂食',note='',items=[dict(id=1,name='鱼籽炸酱面',price=2200,n=2)])
  assert req.post(url+'/order',data=body).status==400
  body['items'][0]['price']=2350
  for _ in range(2):
   v=req.post(url+'/order',data=body).json()
   assert v['total']==4700 and v['id']==2
  d=page('/demo',1440,900)
  d.wait_for_timeout(1200)
  assert len(d.frames)==4
  d.screenshot(path='preview.png')
  click(d,'扫码点单')
  d.wait_for_function("document.querySelector('img')?.naturalWidth>0")
  print('PASS')
  browser.close()
finally:
 server.terminate()
 server.wait()


