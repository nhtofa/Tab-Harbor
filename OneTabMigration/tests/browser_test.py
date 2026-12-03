"""Optional browser integration test (Python playwright + Chromium). Offline."""
from pathlib import Path
import json, tempfile, os, shutil, mimetypes
from playwright.sync_api import sync_playwright
base=Path(__file__).resolve().parents[1]
with sync_playwright() as p:
    executable=shutil.which('chromium') or shutil.which('chromium-browser')
    browser=p.chromium.launch(executable_path=executable,headless=True,args=['--no-sandbox'])
    page=browser.new_page(accept_downloads=True)
    errors=[]; network=[]
    page.on('pageerror',lambda err:errors.append(str(err)))
    page.on('request',lambda r:network.append(r.url) if r.url.startswith(('http:','https:')) else None)
    # The hosted test environment blocks all file:// and arbitrary URL navigation.
    # Inject the exact local UI assets into about:blank, without navigation.
    import re
    markup=(base/'index.html').read_text()
    markup=re.sub(r'<meta http-equiv="Content-Security-Policy"[^>]+>','',markup)
    markup=markup.replace('<link rel="stylesheet" href="style.css">','')
    markup=markup.replace('<script src="core.js"></script><script src="ui.js"></script>','')
    page.set_content(markup)
    page.add_style_tag(path=str(base/'style.css'))
    page.add_script_tag(path=str(base/'core.js'))
    page.add_script_tag(path=str(base/'ui.js'))
    page.click('#demo'); page.wait_for_selector('#preview:not([hidden])')
    assert 'PASS' in page.locator('#roundtrip').inner_text()
    assert 'Source tabs' in page.locator('#metrics').inner_text()
    assert 'KEEP' in page.locator('#duplicates').inner_text()
    page.locator('#dedupe').check(); assert 'REMOVE' in page.locator('#duplicates').inner_text()
    page.locator('#dedupe').uncheck(); page.locator('#tree input').first.fill('Renamed engineering')
    with tempfile.TemporaryDirectory() as tmp:
        tmp=Path(tmp)
        with page.expect_download() as d: page.click('#export')
        d.value.save_as(tmp/'out.html')
        html=(tmp/'out.html').read_text(); assert 'Renamed engineering' in html and 'javascript:' not in html
        with page.expect_download() as d: page.click('#expected')
        d.value.save_as(tmp/'manifest.json')
        data=json.loads((tmp/'manifest.json').read_text())
        # Independent implementation of Tab Harbor's published parse traversal and folder/group rules.
        result=page.evaluate('''raw=>{const t=document.createElement('template');t.innerHTML=raw;const entries=[];function read(list,parent){let heading=null;function visit(n){switch(n.tagName){case 'H3':heading=entries.length;entries.push({kind:n.getAttribute('data-tab-harbor')==='group'?'group':'folder',title:n.textContent.trim()||'Untitled',parent});break;case 'DL':read(n,heading??parent);heading=null;break;case 'A':heading=null;entries.push({kind:'tab',url:new URL(n.getAttribute('href')).href,title:n.textContent.trim()||n.getAttribute('href'),parent});break;case 'DD':case 'DT':case 'P':case 'DIV':for(const c of n.children)visit(c)}}for(const c of list.children)visit(c)}read(t.content.querySelector('dl'),-1);return entries}''',html)
        items={'root':{'id':'root','kind':'folder','title':'Imported test','parent':'','pos':0,'deleted':False}}
        for i,n in enumerate(result):
            parent='root' if n['parent']==-1 else str(n['parent'])
            assert n['kind']!='tab' or items[parent]['kind']=='group'
            items[str(i)]={'id':str(i),'kind':n['kind'],'title':n['title'],'parent':parent,'pos':i,'deleted':False,**({'url':n['url']} if n['kind']=='tab' else {})}
        (tmp/'target.json').write_text(json.dumps({'schema':1,'items':items}))
        page.set_input_files('#manifest',tmp/'manifest.json');page.set_input_files('#target',tmp/'target.json');page.wait_for_function("document.querySelector('#root').options.length>1")
        page.select_option('#root','root');page.click('#verify');assert 'PASS' in page.locator('#verification').inner_text()
        next(x for x in items.values() if x['kind']=='tab')['title']='Changed'
        (tmp/'target2.json').write_text(json.dumps({'schema':1,'items':items}));page.set_input_files('#target',tmp/'target2.json');page.wait_for_function("document.querySelector('#verification').textContent.startsWith('Library loaded')");page.select_option('#root','root');page.click('#verify');assert 'FAIL' in page.locator('#verification').inner_text()
    assert not errors,errors
    assert not network,network
    print('PASS: injected offline UI, sample, duplicate toggle, rename, HTML download, manifest download, independent importer traversal, post-import PASS/FAIL, zero external HTTP requests, no page errors.')
    browser.close()
