"""Build the offline reader from the shipped UI and public demo data."""
from argparse import ArgumentParser
import json
from pathlib import Path
import re

from agent import research

ROOT = Path(__file__).resolve().parents[1]
UI = ROOT / 'agent/ui'


def render(*, android=False):
    template = (UI / 'workbench.html').read_text('utf-8')
    data = {'/sample.json': research.replay(), '/v5.json': research.public_lab()}
    payload = json.dumps(data, ensure_ascii=False, separators=(',', ':')).replace('<', r'\u003c')
    css = '\n'.join((UI / f).read_text('utf-8') for f in ('style.css', 'mobile.css'))
    scripts = [UI / 'icons.js', UI / 'app.js']
    if android:
        css += '\n' + (UI / 'reading.css').read_text('utf-8')
        scripts.append(UI / 'evidence.js')
        scripts.extend([UI / 'lens.js', UI / 'lens-ui.js'])
        css += '\n' + (ROOT / 'android/study.css').read_text('utf-8')
        scripts.append(ROOT / 'android/online.js')
        scripts.append(ROOT / 'android/study.js')
        scripts.append(ROOT / 'android/mechanism.js')
    scripts.append(UI / 'mobile.js')
    js = '\n'.join(f.read_text('utf-8') for f in scripts)
    license_text = (ROOT / 'licenses/LUCIDE.txt').read_text('utf-8')
    if '</script' in js.lower() or '</style' in css.lower() or '-->' in license_text:
        raise ValueError('unsafe inline asset')
    template = re.sub(r'^  <(?:link |script src=).*?\n', '', template, flags=re.M)
    policy = ("default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; "
              "connect-src 'none'; base-uri 'none'; form-action 'none'")
    head = f'<meta http-equiv="Content-Security-Policy" content="{policy}">\n<style>{css}</style>'
    body = (f'<!--\n{license_text}\n-->\n<script type="application/json" id="portable">{payload}</script>\n'
            f'<script>\n{js}\n</script>')
    title = '安卓研究台' if android else '随身阅读版'
    return (template.replace('</head>', head + '\n</head>').replace('</body>', body + '\n</body>')
            .replace('<title>BeyondMuon · 研究工作台', '<title>BeyondMuon · ' + title))


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('--android', action='store_true', help='render the offline APK asset for testing')
    parser.add_argument('output', type=Path, nargs='?', default=ROOT / 'runs/portable.html')
    args = parser.parse_args()
    dest = args.output
    if dest.suffix.lower() != '.html':
        parser.error('expected an HTML output path')
    dest.parent.mkdir(exist_ok=True, parents=True)
    with dest.open('x', encoding='utf-8', newline='\n') as fp:
        fp.write(render(android=args.android))
    print(dest)
