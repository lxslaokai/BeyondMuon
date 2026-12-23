"""Render a self-contained evidence log without including model configuration."""
from html import escape
import re
from urllib.parse import quote, urlsplit

from .sources import LABELS


def text(value):
    return re.sub(r'([\\`*\[\]|_])', r'\\\1', escape(' '.join(str(value).split()), quote=False))


def link(row):
    title, url = text(row['title']), row['url']
    if urlsplit(url).scheme not in ('http', 'https'):
        return title
    return f'[{title}](' + quote(url, safe=':/%?&=#-._~') + ')'


def markdown(d):
    demo = d['mode'] == 'demo'
    mode = '公开演示 · 固定数据' if demo else '联网研究 · 题录级筛查'
    lines = ['# ' + text(d['topic']), '', mode + '  ', '记录时间：' + d['utc'], '',
             '检索主题或假设：' + text(d['keywords']), '', '## 结论与边界', '', text(d['summary']), '',
             f"{len(d['trace'])} 次查询，失败 {d['failures']} 次，{d['raw']} 条原始记录。"
             f"去重后 {len(d['papers'])} 条论文、{len(d['patents'])} 条专利。状态：`{d['coverage']}`。", '',
             '题名合并可能误合并同名记录。查询有截断，未命中不代表首创或具备专利性。', '']
    if demo:
        lines += ['## 公开演示边界', '',
                  '本节只说明软件如何组织来源、候选、失败记录和报告，不包含内部实验数据、专利交底或未公开研究材料。', '']
    if d.get('repo'):
        repo = d['repo']
        lines += [link(dict(title=repo['name'], url=repo['url'])) + ' · ' + text(repo['description']), '']
    if d.get('comparisons'):
        lines += ['## 查新对照 · 人工复核', '', '下列对照来自课程查新记录，不计入自动检索命中。三份专利文本包含同族。', '']
        for row in d['comparisons']:
            lines += ['### ' + text(row['claim']) + ' · ' + text(row['status']), '',
                      '- 已有工作：' + text(row['known']), '- 本项目：' + text(row['difference']),
                      '- 下一步：' + text(row['next']), '- 来源：' + '；'.join(map(link, row['sources'])), '']
    lines += ['## 候选与反证', '', '来源：' + text(d['origin']), '']
    for i, idea in enumerate(d['ideas'], 1):
        lines += [f"### {i}. {text(idea['title'])}", '', '- 限制：' + text(idea['risk']),
                  '- 验证：' + text(idea['test']), '- 复查词：' + text(idea['query']),
                  '- 对应记录：' + '、'.join(idea.get('hits', ['历史评审，复查词为建议'])), '']
        if 'review' in idea:
            r = idea['review']
            lines += [f"直接反查：论文 {r['papers']} 条，专利 {r['patents']} 条，失败 {r['failures']} 次。仅按题名去重，尚未核对技术等价性。", '']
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
        lines.append(f"- {t['id']} · {LABELS[t['source']]} · {text(t['reason'])}：{text(t['query'])} → {text(outcome)}")
    for field, heading in [('references', '另核对的论文'), ('manual', '另核对的专利文本（不计入自动命中）'),
                           ('papers', '论文线索'), ('patents', '专利线索')]:
        if not d[field]:
            continue
        lines += ['', '## ' + heading, '']
        for row in d[field]:
            via = ' · '.join(filter(None, [row.get('year'), ', '.join(row.get('hits', []))]))
            lines.append('- ' + link(row) + (' · ' + text(via) if via else ''))
    return '\n'.join(lines) + '\n'
