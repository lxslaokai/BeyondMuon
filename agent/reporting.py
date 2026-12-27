"""Render a self-contained evidence log without including model configuration."""
from html import escape
import re
from urllib.parse import quote, urlsplit

from .relevance import LABELS as LEVELS
from .sources import LABELS


def text(value):
    return re.sub(r'([\\`*\[\]|_])', r'\\\1', escape(' '.join(str(value).split()), quote=False))


def link(row):
    title, url = text(row['title']), row['url']
    if urlsplit(url).scheme not in ('http', 'https'):
        return title
    return f'[{title}](' + quote(url, safe=':/%?&=#-._~') + ')'


def screening_lines(screen, records):
    def refs(keys):
        return '、'.join(link(dict(title=k,url=records[k]['url'])) for k in keys) or '未见'
    lines = ['**技术词复核：'+text(screen['label'])+'**', '']
    if screen['features']:
        lines += ['|技术词|直接反查|主题参照（不计入直接命中）|疑似否定，需读原句|','|---|---|---|---|']
        for g in screen['features']:
            lines.append(f"|{text(g['term'])}|{refs(g['direct'])}|{refs(g['background'])}|{refs(g['caution'])}|")
        lines.append('')
    if screen['joint']:
        lines += ['同一题录：'+refs(screen['joint']), '']
    if screen['missing']:
        lines += ['待核对：'+text('、'.join(screen['missing'])), '']
    return lines + ['下一步：'+text(screen['next']), '']


def markdown(d):
    demo = d['mode'] == 'demo'
    mode = '公开演示 · 固定数据' if demo else '联网研究 · 题录级筛查'
    lines = ['# ' + text(d['topic']), '', mode + '  ', '合成示例，未执行检索' if demo else '记录时间：' + d['utc'], '',
             '检索主题或假设：' + text(d['keywords']), '', '## 结论与边界', '', text(d['summary']), '',
             f"{len(d['trace'])} 次查询，失败 {d['failures']} 次，{d['raw']} 条原始记录。"
             f"去重后 {len(d['papers'])} 条论文、{len(d['patents'])} 条专利。状态：`{d['coverage']}`。", '',
             '题名合并可能误合并同名记录。查询有截断，未命中不代表首创或具备专利性。', '']
    records = {r['ref']:r for r in d['papers']+d['patents'] if r.get('ref')}
    if d.get('levels'):
        lines += [' · '.join(f"{label} {d['levels'][key]}" for key,label in LEVELS.items()), '',
                  'P 为论文，T 为专利。仅按本次题名和摘要片段筛查，技术词来自反查检索式，非权项或全文结论。', '']
    if demo:
        lines += ['## 公开演示边界', '',
                  '本节只说明软件如何组织来源、候选、失败记录和报告，不包含内部实验数据、专利交底或未公开研究材料。', '']
    if d.get('repo'):
        repo = d['repo']
        lines += [link(dict(title=repo['name'], url=repo['url'])) + ' · ' + text(repo['description']), '']
    lines += ['## 候选与反证', '', '来源：' + text(d['origin']), '']
    for i, idea in enumerate(d['ideas'], 1):
        lines += [f"### {i}. {text(idea['title'])}", '', '- 限制：' + text(idea['risk']),
                  '- 验证：' + text(idea['test']), '- 复查词：' + text(idea['query']),
                  '- 对应记录：' + '、'.join(idea.get('hits', ['历史评审，复查词为建议'])), '']
        if 'review' in idea:
            r = idea['review']
            checks = [t for t in d['trace'] if t['id'] in idea['hits'] and t['source'] in ('s2pat', 'epmc', 'patents')]
            patents = f"专利 {r['patents']} 条"
            if checks and all(t['error'] for t in checks):
                patents = '专利未查成'
            elif any(t['error'] for t in checks):
                patents += '（部分来源）'
            lines += [f"直接反查：论文 {r['papers']} 条，{patents}，失败 {r['failures']} 次。按题名或公开号去重，尚未核对技术等价性。", '']
        if idea.get('screen'):
            lines += screening_lines(idea['screen'],records)
    if demo:
        lines += ['## 固定演示对照', '',
                  f"示例容差 {d['margin']:g}。选择结果为 {d['winner']}；这些数值仅用于检查页面排序、筛选和报告导出。", '',
                  '|方案|示例验证值|示例测试值|示例耗时|通过|', '|---|---:|---:|---:|---|']
        for name, r in d['stats'].items():
            lines.append(f"|{name}|{r['val']:.5f}|{r['test']:.5f}|{r['ms']:.3f}|{'是' if r['accept'] else '否'}|")
        lines += ['', '不能把公开演示数值当作训练性能、查新结论或专利性证据。', '']
    lines += ['## 执行记录', '']
    for event in d['events']:
        lines.append(f"- {text(event['title'])}：{text(event['detail'])}")
    lines += ['', '## 查询明细', '']
    for t in d['trace']:
        outcome = t['error'] or str(t['count']) + ' 条'
        if t.get('firstError'):
            outcome = f"首次 {t['firstError']}，重试：{outcome}"
        if t.get('fallback'):
            outcome += '；另见补查 ' + t['fallback']
        lines.append(f"- {t['id']} · {LABELS[t['source']]} · {text(t['reason'])}：{text(t['query'])} → {text(outcome)}")
    for field, heading in [('references', '另核对的论文'), ('manual', '另核对的专利文本（不计入自动命中）'),
                           ('papers', '论文线索'), ('patents', '专利线索')]:
        if not d[field]:
            continue
        lines += ['', '## ' + heading, '']
        for row in d[field]:
            via = ' · '.join(filter(None, [row.get('year'), ', '.join(row.get('hits', []))]))
            ref = row.get('ref','')
            lines.append('- ' + (ref+' · ' if ref else '') + link(row) + (' · ' + text(via) if via else ''))
            if row.get('relevance'):
                rel = row['relevance']
                source = '有摘要片段' if row.get('snippet') else '仅题录'
                detail = [rel['label'], rel['reason'], source]
                for key,label in [('title','题名'),('abstract','摘要')]:
                    if rel[key]:
                        detail.append(label+'：'+'、'.join(rel[key]))
                lines.append('  - '+text(' · '.join(detail)))
                if row.get('snippetUrl') and row['snippetUrl']!=row['url']:
                    lines.append('  - '+link(dict(title='合并题录的摘要来源',url=row['snippetUrl'])))
    return '\n'.join(lines) + '\n'
