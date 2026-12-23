"""Export an offline development timeline from this checkout, never from manual dates."""
from argparse import ArgumentParser
from html import escape
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parents[1]
BASE = None
STYLE = '''
*{box-sizing:border-box}body{color:#192c32;margin:auto;padding:28px 24px 55px;max-width:990px;
font:15px/1.7 'Segoe UI','Microsoft YaHei',sans-serif}header{border-top:4px solid #007861}
h1{font-size:27px;margin:19px 0 5px}h2{font-size:19px;margin:28px 0 8px;color:#00745c}
p{margin:6px 0;color:#456065}summary{cursor:pointer;padding:11px 0;overflow-wrap:anywhere}
summary:hover{color:#007861}summary b{display:inline-block;min-width:88px;color:#007861;font:600 14px Consolas,monospace}
small{display:block;color:#63757c;margin:3px 0 0 19px}details{border-bottom:1px solid #d9e4e4}
section{padding:4px 18px 15px;background:#f6f9f9;overflow-wrap:anywhere}
pre{font:13px/1.7 Consolas,monospace;overflow:auto;padding:13px 16px;background:#f0f5f5}
code{color:#075c50;overflow-wrap:anywhere}strong{color:#0a604f}
@media print{summary{break-after:avoid}section{break-inside:avoid}pre{white-space:pre-wrap}}
'''


def git(*args):
    return subprocess.check_output(['git', '-c', 'core.quotepath=false', *args],
                                   cwd=ROOT, encoding='utf-8').strip()


def render():
    head = git('rev-parse', 'HEAD')
    ids = git('rev-list', '--reverse', head).splitlines()
    cut = 1 if ids else 0
    branch = escape(git('branch', '--show-current') or 'detached HEAD')
    page = ['<!doctype html><html lang="zh-CN"><meta charset="utf-8">',
            '<meta name="viewport" content="width=device-width,initial-scale=1">',
            f'<title>BeyondMuon · Git 开发记录</title><style>{STYLE}</style>',
            '<header><h1>BeyondMuon · Git 开发记录</h1>',
            f'<p><strong>{len(ids)} 次提交</strong>　上游 1 次　课程初版 {cut-1} 次　工作台升级 {len(ids)-cut} 次</p>',
            f'<p>分支 <code>{branch}</code>　HEAD <code>{head}</code></p></header>',
            '<p>按 Git 历史从早到晚列出。点开标题可查看完整哈希、父提交、说明和变更统计。'
            '时间来自提交者时间字段；课程代码采用通用提交身份，开发有 AI 工具协助。</p>',
            '<p>离线复核：在解压目录运行以下命令。请使用尚不存在的目标目录。</p>',
            '<pre>git clone ./BeyondMuon.bundle BeyondMuon-Check\n'
            'git -C BeyondMuon-Check log --graph --oneline --all\n'
            'git -C BeyondMuon-Check diff --stat b1605e2 HEAD</pre>']
    for i, sha in enumerate(ids):
        if i > 0 and ids[i-1].startswith('0450ee27'):
            page.append('<h2>04　算法实验与对照记录</h2>')
        if i > 0 and ids[i-1].startswith('43d9662f'):
            page.append('<h2>05　移动研究台、权限隔离与离线验收</h2>')
        if i > 0 and ids[i-1].startswith('89056d89'):
            page.append('<h2>08　V6.1 长屏交互、设备自检与 USB 连接助手</h2>')
        if i > 0 and ids[i-1].startswith('cdfe085e'):
            page.append('<h2>09　V6.1.1 短屏阅读与首屏回归</h2>')
        if i > 0 and ids[i-1].startswith('6688cd90'):
            page.append('<h2>10　V7.0 安卓离线研究台、笔记和签名验收</h2>')
        if i > 0 and ids[i-1].startswith('697b762c'):
            page.append('<h2>11　V7.0.1 安卓离线启动修复与模拟器复测</h2>')
        if i > 0 and ids[i-1].startswith('6d443b85'):
            page.append('<h2>12　V7.1 安卓联网研究、密钥保护与覆盖升级验证</h2>')
        if i > 0 and ids[i-1].startswith('8f094d0a'):
            page.append('<h2>13　V7.1.1 安卓鉴权排查、密钥检测与旧记录复测</h2>')
        if i > 0 and ids[i-1].startswith('12801728'):
            page.append('<h2>14　V8.0 电脑与安卓双端深度阅读、片段核验和文件导出</h2>')
        if i in (0, 1, cut):
            page.append('<h2>' + {0:'01　上游项目', 1:'02　研究 Agent 开发'}[i] + '</h2>')
        fields = git('show', '-s', '--format=%P%x00%cI%x00%cn%x00%s%x00%b', sha).split('\0')
        parent, when, author, subject, message = map(escape, fields)
        stat = escape(git('show', '--stat=110', '--format=', sha))
        page += [f'<details data-commit="{sha}"><summary><b>{sha[:8]}</b>{subject}',
                 f'<small>{when}　·　{author}</small></summary><section>',
                 f'<p>{message}</p><p>提交 <code>{sha}</code><br>父提交 <code>{parent or "无"}</code></p>',
                 f'<code>git show {sha[:12]}</code><pre>{stat}</pre></section></details>']
    return '\n'.join(page) + '\n</html>\n'


if __name__ == '__main__':
    parser = ArgumentParser()
    parser.add_argument('output', type=Path, nargs='?', default=ROOT / 'runs' / 'Git开发记录.html')
    path = parser.parse_args().output
    if path.suffix.lower() != '.html':
        parser.error('output should be an HTML file')
    document = render()
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(document, encoding='utf-8')
    print(path)
