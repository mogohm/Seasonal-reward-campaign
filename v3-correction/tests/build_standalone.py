from pathlib import Path
import base64,mimetypes,json
r=Path(__file__).resolve().parents[1];s=(r/'prototype/index.html').read_text(); assets={p.name:'data:'+mimetypes.guess_type(p.name)[0]+';base64,'+base64.b64encode(p.read_bytes()).decode() for p in (r/'public/themes/christmas').iterdir() if p.is_file()}
for n,u in assets.items():s=s.replace('../public/themes/christmas/'+n,u)
s=s.replace('A=n=>path+n','A=n=>ASSETS[n]').replace("const path='../public/themes/christmas/'",'const ASSETS='+json.dumps(assets)+",path=''" )
(r/'prototype/standalone.html').write_text(s)
