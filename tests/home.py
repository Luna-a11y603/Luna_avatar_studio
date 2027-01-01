# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Run against an existing Studio server with uv run --with playwright python tests/home.py."""
import io
import json
import os
import struct
import tempfile
import wave
from playwright.sync_api import sync_playwright

base = os.environ.get('STUDIO_URL', 'http://127.0.0.1:8765')
shots = os.environ.get('SHOTS')
buf = io.BytesIO()
with wave.open(buf, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(16000)
    w.writeframes(b''.join(struct.pack('<h', 12000 if i // 40 % 2 else -12000) for i in range(16000)))

# What the microphone hears, over and over: quiet, a second of voice, quiet.
mic = tempfile.NamedTemporaryFile(suffix='.wav')
with wave.open(mic, 'wb') as w:
    w.setnchannels(1); w.setsampwidth(2); w.setframerate(48000)
    w.writeframes(b''.join(struct.pack('<h', (9000 if i // 120 % 2 else -9000) if 48000 <= i < 96000 else 0) for i in range(48000 * 5)))
mic.flush()

with sync_playwright() as api:
    browser = api.chromium.launch(channel='chrome', args=['--enable-unsafe-swiftshader', '--autoplay-policy=no-user-gesture-required',
        '--use-fake-device-for-media-stream', '--use-file-for-fake-audio-capture=' + mic.name])
    context = browser.new_context(viewport={'width': 390, 'height': 844}, device_scale_factor=2, permissions=['microphone'])
    context.add_init_script("window.starts=[];const s=HTMLMediaElement.prototype.play;HTMLMediaElement.prototype.play=function(...a){if(this.src.startsWith('blob:'))starts.push(performance.now());return s.apply(this,a)}")
    context.route('**/lines/pink-hoodie/voice/*', lambda r: r.fulfill(body=buf.getvalue(), content_type='audio/wav'))
    page = context.new_page()
    errors = []
    page.on('pageerror', lambda e: errors.append(str(e)))
    page.set_default_timeout(20000)

    def shot(name):
        if shots:
            page.screenshot(path=f'{shots}/{name}.png')

    def ready(path, model='pink-hoodie'):
        page.goto(base + path)
        page.wait_for_function('m=>document.body.dataset.ready===m', arg=model)
        page.wait_for_timeout(400)

    def spot(x, y):
        """Where a point of the picture is on the page, from the same sizes home.js uses."""
        return page.evaluate('''async([x,y])=>{const own=JSON.parse(localStorage['luna.home.v1']).models['pink-hoodie'];
          const w=1536,h=2304,W=innerWidth,H=innerHeight,s=Math.min(Math.max(W/w,H/h)*.92,Math.min(W/w,H/h)*1.35)*own.scale/100;
          const top=Math.max(H-h*s,H*.03),head=(862+w/2)/2;return [W/2+(x-head)*s+W*own.x/100,top+y*s+H*own.y/100]}''', [x, y])

    def tap(x, y):
        page.mouse.click(*spot(x, y))
        return page.evaluate('document.body.dataset.part')

    # Greets in writing, then reacts to each place.
    ready('/home.html?model=pink-hoodie')
    assert page.locator('#bubble.shown').count() == 1
    shot('home-greet')
    tap(850, 430)
    assert page.locator('.tap-heart').count() >= 3
    page.wait_for_timeout(600)
    assert len(page.evaluate('starts')) == 1
    assert page.evaluate('document.body.dataset.line').startswith('greet')
    for part, x, y in (('cheek', 850, 430), ('head', 850, 200), ('chest', 810, 900), ('hood', 700, 600), ('hand', 1360, 1525)):
        assert tap(x, y) == part, part
        page.wait_for_timeout(250)
    shot('home-talk')
    chin, top = spot(853, 600)[1], page.locator('#bubble').bounding_box()['y']
    assert top > chin, f'bubble at {top} covers the face down to {chin}'
    page.evaluate("document.body.dataset.part='untouched'")
    page.mouse.click(60, 330)
    assert page.evaluate('document.body.dataset.part') == 'untouched'

    # A fast series ends in a single voice, and a counted line appears on the third tap.
    # Painted places shake, and nothing else does.
    tap(623, 870)
    assert page.evaluate('document.body.dataset.shook') == 'left'
    page.wait_for_timeout(130)
    shot('home-shake')
    tap(850, 200)
    assert page.evaluate('document.body.dataset.shook') == ''

    page.wait_for_timeout(4500)
    before = len(page.evaluate('starts'))
    lines = []
    for _ in range(3):
        tap(850, 200)
        lines.append(page.evaluate('document.body.dataset.line'))
    page.wait_for_timeout(700)
    assert lines[2] == 'combo_01', lines
    assert len(page.evaluate('starts')) - before <= 2
    page.wait_for_timeout(5000)
    assert page.locator('#bubble.shown').count() == 0

    # Backgrounds: add, remove, hide a bundled one and bring it back.
    page.locator('#open').click()
    shot('home-settings')
    cards = page.locator('#backs button')
    assert cards.count() == 5
    page.locator('#back-file').set_input_files(files=[{'name': '海の写真.png', 'mimeType': 'image/png', 'buffer': page.screenshot()}])
    page.wait_for_function("document.querySelectorAll('#backs button').length===6")
    assert page.locator('#backs [aria-checked=true]').inner_text() == '海の写真'
    page.locator('#back-file').set_input_files(files=[{'name': 'x.png', 'mimeType': 'image/png', 'buffer': b'nope'}])
    page.wait_for_function("document.querySelector('#back-note').textContent.includes('読み込めません')")
    assert cards.count() == 6
    page.locator('#backs').scroll_into_view_if_needed()
    page.wait_for_timeout(300)
    shot('home-backs')
    ready('/home.html')
    assert 'blob:' in page.locator('#back').get_attribute('style')
    page.locator('#open').click()
    page.once('dialog', lambda d: d.dismiss())
    page.locator('#remove-back').click()
    assert cards.count() == 6
    page.once('dialog', lambda d: d.accept())
    page.locator('#remove-back').click()
    page.wait_for_function("document.querySelectorAll('#backs button').length===5")
    cards.filter(has_text='夕方のカフェ').click()
    page.locator('#remove-back').click()
    page.wait_for_function("document.querySelectorAll('#backs button').length===4")
    ready('/home.html')
    page.locator('#open').click()
    assert cards.count() == 4
    page.locator('#restore-backs').click()
    page.wait_for_function("document.querySelectorAll('#backs button').length===5")

    # With the voice off the subtitle and the chosen name remain.
    page.locator('#voice').uncheck()
    page.locator('#name').fill('ゆき')
    page.locator('#name').press('Tab')
    page.locator('#style').select_option('shy')
    page.locator('#close').click()
    before = len(page.evaluate('starts'))
    tap(850, 430)
    page.wait_for_timeout(500)
    assert len(page.evaluate('starts')) == before and page.locator('#bubble.shown').count() == 1

    # Zones: move one, save, and the home page follows.
    ready('/zones.html?model=pink-hoodie')
    shot('zones')
    page.locator('#parts button', has_text='頬').click()
    box = page.locator('#shapes').bounding_box()
    def at(x, y):
        return box['x'] + x / 1536 * box['width'], box['y'] + y / 2304 * box['height']
    # Grip above the middle: the handles of a small zone reach the middle on a phone.
    page.mouse.move(*at(850, 380)); page.mouse.down(); page.mouse.move(*at(850, 900), steps=4); page.mouse.move(*at(850, 1250), steps=4); page.mouse.up()
    page.locator('#save').click()
    saved = json.loads(page.evaluate("localStorage['luna.zones.v1.pink-hoodie']"))
    cheek = next(z for z in saved['zones'] if z['part'] == 'cheek')
    assert abs(cheek['shapes'][0][1] - 1300) < 12, cheek
    with page.expect_download() as got:
        page.locator('#download').click()
    assert json.load(open(got.value.path())) == saved
    page.locator('#undo').click()
    page.locator('#new-part').select_option('sleeve'); page.locator('#add-part').click()
    assert page.locator('#parts button', has_text='袖').count() == 1
    page.locator('#remove-shape').click()
    assert page.locator('#parts button', has_text='袖').count() == 0
    page.evaluate('window.onbeforeunload=null')
    page.once('dialog', lambda d: d.accept())
    ready('/home.html')
    assert tap(850, 1300) == 'cheek' and tap(850, 430) == 'any'

    # Zoom + brush paint mode in /zones.html: zoom in, brush-paint a new part, undo/redo, save, and tap it on /home.html.
    ready('/zones.html?model=pink-hoodie')
    page.locator('#zoom-in').click()
    assert page.locator('#zoom-reset').inner_text() == '150%'
    page.locator('#tools [data-tool="add"]').click()
    page.locator('#new-part').select_option('sleeve'); page.locator('#add-part').click()
    while not page.locator('#up').is_disabled():
        page.locator('#up').click()
    page.locator('#stage').scroll_into_view_if_needed()
    vp = page.locator('#viewport').bounding_box()
    def vp_at(x, y):
        return vp['x'] + x / 1536 * vp['width'], vp['y'] + y / 2304 * vp['height']
    page.mouse.move(*vp_at(760, 1080)); page.mouse.down()
    page.mouse.move(*vp_at(820, 1120), steps=6); page.mouse.up()
    page.locator('#undo').click()
    assert page.locator('#clear-strokes').is_disabled()
    page.locator('#redo').click()
    assert not page.locator('#clear-strokes').is_disabled()
    page.locator('#zoom-reset').click()
    assert page.locator('#zoom-reset').inner_text() == '100%'
    page.locator('#save').click()
    saved_brush = json.loads(page.evaluate("localStorage['luna.zones.v1.pink-hoodie']"))
    sleeve = next(z for z in saved_brush['zones'] if z['part'] == 'sleeve')
    assert sleeve['shapes'] == [] and len(sleeve['strokes']) == 1, sleeve
    ready('/home.html?model=pink-hoodie')
    assert tap(790, 1100) == 'sleeve'
    page.evaluate("localStorage.removeItem('luna.zones.v1.pink-hoodie')")

    # Shake: paint, try, save, undo; characters marked for it are left out.
    ready('/shake.html?model=pink-hoodie')
    shot('shake')
    page.locator('#try').click()
    page.wait_for_function("!document.querySelector('#paint').classList.contains('off')")
    page.locator('[data-side=right]').click()
    page.locator('#clear').click()
    # The buttons above may have scrolled the page.
    page.locator('#paint').scroll_into_view_if_needed()
    box = page.locator('#paint').bounding_box()
    page.mouse.move(*at(300, 1240)); page.mouse.down(); page.mouse.move(*at(320, 1400), steps=5); page.mouse.up()
    page.locator('#save').click()
    ready('/home.html')
    tap(310, 1320)
    assert page.evaluate('document.body.dataset.shook') == 'right'
    page.evaluate("localStorage.removeItem('luna.shake.v1.pink-hoodie')")
    # Without a painted file, the shake starts as eggs over the chest zone.
    page.goto(base + '/shake.html?model=pink-hoodie')
    page.wait_for_function("document.querySelector('#status').textContent.includes('楕円を置いて')")
    ready('/home.html?model=pink-hoodie')

    # Conversation, with a stand-in for the LLM and the voice.
    store, asked, held = {'turns': [], 'memories': []}, [], []
    def talk(route):
        if route.request.method == 'GET':
            return route.fulfill(json={'ok': True, 'ready': True, 'llm': True, 'persona': True, 'voice': 'v', **store})
        body = route.request.post_data_json
        asked.append(body)
        if body['do'] == 'talk':
            if body['text'] == '待って':
                return held.append(route)
            if body['text'] == 'だめ':
                return route.fulfill(body='{"error":"つながりません"}\n')
            said = [{'face': 'shy', 'text': 'ふうん、そう。'}, {'face': 'happy', 'text': 'いい靴じゃない！'}]
            store['turns'].append({'user': body['text'], 'reply': said, 'at': '2026-12-29T07:00:00'})
            return route.fulfill(body='\n'.join(json.dumps(x) for x in [*said, {'done': True}]) + '\n')
        if body['do'] == 'remember': store['memories'].append({'id': 1, 'text': body['text']})
        if body['do'] == 'drop': store['memories'].clear()
        if body['do'] == 'forget': store['turns'].clear()
        route.fulfill(json={'ok': True, **store})
    voices = []
    context.route('**/api/chat*', talk)
    context.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'tts_endpoints': ['http://tts.test/']}))
    context.route('**/api/tts', lambda r: (voices.append(r.request.post_data_json['payload']['input']), r.fulfill(body=buf.getvalue(), content_type='audio/wav')))
    page.evaluate("localStorage['luna.home.v1']=JSON.stringify({...JSON.parse(localStorage['luna.home.v1']),voice:true,bubble:true,autoHide:true})")
    ready('/home.html?model=pink-hoodie')
    page.locator('#chat-open').click()
    page.locator('#message').fill('靴を買った')
    page.locator('#message').press('Enter')
    page.wait_for_function("document.querySelector('#bubble').textContent.includes('ふうん')")
    tap(850, 430)  # A touch must not cut the answer off.
    page.wait_for_function("document.querySelector('#bubble').textContent.includes('いい靴')")
    shot('home-chat')
    page.wait_for_function("!document.body.dataset.chat")
    assert voices == ['[shy, soft]ふうん、そう。', '[cheerful, pleased]いい靴じゃない！'], voices
    assert [b['do'] for b in asked] == ['warm', 'talk'] and page.locator('#message').input_value() == ''
    page.locator('#log-open').click()
    page.wait_for_function("document.querySelectorAll('#turns p').length===2")
    assert page.locator('#turns p').all_inner_texts() == ['靴を買った', 'ふうん、そう。いい靴じゃない！']
    page.locator('#memory').fill('猫が好き')
    page.locator('#memory').press('Enter')
    page.get_by_role('button', name='「猫が好き」を消す').wait_for()
    shot('home-log')
    page.get_by_role('button', name='「猫が好き」を消す').click()
    page.locator('#memories .none').wait_for()
    page.once('dialog', lambda d: d.accept())
    page.locator('#forget').click()
    page.wait_for_function("!document.querySelector('#turns p')")
    page.locator('#log-close').click()
    # A message sent while the last answer is still being said: that answer's end must not end this one.
    page.locator('#message').fill('もう一度')
    page.locator('#send').click()
    page.wait_for_function("document.body.dataset.chat==='speaking'&&!document.querySelector('#send').disabled")
    page.locator('#message').fill('待って')
    page.locator('#send').click()
    page.wait_for_timeout(1500)
    assert page.evaluate('document.body.dataset.chat') == 'waiting'
    held[0].fulfill(body='{"face":"happy","text":"はい、どうぞ。"}\n{"done":true}\n')
    page.wait_for_function("document.querySelector('#bubble').textContent.includes('どうぞ')")
    page.wait_for_function("!document.body.dataset.chat")
    page.locator('#message').fill('だめ')
    page.locator('#send').click()
    page.wait_for_function("document.querySelector('#bubble').textContent.includes('つながりません')")
    page.wait_for_function("!document.querySelector('#send').disabled")
    assert page.locator('#mic').is_hidden()  # No server writes speech down here.

    # Speaking: the words land in the message field and are sent by hand.
    written = []
    context.route('**/api/health', lambda r: r.fulfill(json={'ok': True, 'tts_endpoints': ['http://tts.test/'], 'stt': True}))
    context.route('**/api/stt', lambda r: (written.append(r.request.post_data_buffer), r.fulfill(json={'ok': True, 'text': '靴を買った'})))
    ready('/home.html?model=pink-hoodie')
    page.locator('#chat-open').click()
    page.locator('#mic').click()
    page.wait_for_function("document.body.dataset.ears==='listening'")
    shot('home-ears')
    page.wait_for_function("document.querySelector('#message').value==='靴を買った'")
    assert page.locator('#mic').get_attribute('aria-pressed') == 'false'
    with wave.open(io.BytesIO(written[0])) as w:
        assert w.getframerate() == 16000 and w.getnchannels() == 1 and 1.4 < w.getnframes() / 16000 < 2.6, w.getparams()
    asks = len(asked)
    page.locator('#mic').click()
    page.wait_for_function("document.body.dataset.ears==='listening'")
    page.locator('#send').click()  # Sending by hand ends the listening.
    page.wait_for_function("document.querySelector('#bubble').textContent.includes('いい靴')")
    page.wait_for_function("!document.body.dataset.chat")
    assert len(written) == 1 and not page.evaluate("document.body.dataset.ears") and asked[asks]['text'] == '靴を買った'
    context.unroute('**/api/stt')
    for path in ('**/api/chat*', '**/api/health', '**/api/tts'):
        context.unroute(path)

    # Characters without lines still react, and every model opens on phone and desktop sizes.
    models = [m['id'] for m in page.request.get(base + '/assets/models.json').json()]
    for size in ({'width': 390, 'height': 844}, {'width': 1280, 'height': 800}):
        page.set_viewport_size(size)
        for model in models:
            ready('/home.html?model=' + model, model)
            page.mouse.click(size['width'] / 2, size['height'] * .6)
            assert page.evaluate('document.body.dataset.part'), model
            if model == 'pink-hoodie':
                page.wait_for_timeout(300)
                shot(f"{model}-{size['width']}")
    page.goto(base + '/?model=pink-hoodie')
    page.wait_for_function("document.body.dataset.modelReady==='pink-hoodie'")
    page.locator('#open-home').click()
    page.wait_for_function("document.body.dataset.ready==='pink-hoodie'")
    assert not errors, errors
    print('home ok:', len(models), 'models')
    browser.close()
