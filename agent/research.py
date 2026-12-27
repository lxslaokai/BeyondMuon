"""Research orchestration with a self-contained public demonstration."""
from datetime import datetime, timezone
import re
from urllib.parse import urlsplit

from . import adviser, scout, sources


def _public_stats(margin):
    """Small deterministic values for the UI smoke demo, not research evidence."""
    stats = {
        'Baseline': {'val': 1.000, 'test': 1.010, 'ms': 10.0},
        'Candidate': {'val': 1.002, 'test': 1.012, 'ms': 8.0},
        'Short': {'val': 1.020, 'test': 1.030, 'ms': 7.5},
    }
    cutoff = stats['Baseline']['val'] + margin
    for row in stats.values():
        row['accept'] = row['val'] <= cutoff
    winner = min((name for name, row in stats.items() if row['accept']),
                 key=lambda name: stats[name]['ms'])
    return stats, winner


def innovation():
    """Public UI metadata; intentionally contains no private experiment results."""
    return dict(screen=0, trials=0, count=0, repairs=0, better=0, failed=0,
                speed=0.0, rms_gain=0.0, random_gain=0.0, sources=[])


def public_lab():
    """Return neutral metrics used only to exercise the public comparison view."""
    methods = {
        'Baseline': {'active': 1.00, 'error': 1.00, 'val': 1.000, 'test': 1.010, 'ms': 10.0},
        'Candidate': {'active': 0.98, 'error': 0.99, 'val': 1.002, 'test': 1.012, 'ms': 8.0},
        'Adaptive': {'active': 0.99, 'error': 1.01, 'val': 1.004, 'test': 1.014, 'ms': 8.5},
    }
    return dict(primary={'candidate': {'gain': 0.02}, 'passes': False},
                methods=methods, better=0, total=1, selected=0, seeds=['demo'])


def replay(margin=.01):
    """Return a self-contained public demo without local snapshots or private runs."""
    if not 0 <= margin <= 1:
        raise ValueError('请检查示例容差')
    stats, winner = _public_stats(margin)
    papers = [
        dict(title='Research Agent workflow example', venue='Public demo', year='2026',
             url='https://github.com/lxslaokai/BeyondMuon', source='public',
             sources=['crossref'], hits=['D1'], snippet='Synthetic entry used only to exercise the citation UI.'),
        dict(title='Reproducible literature review checklist', venue='Public demo', year='2026',
             url='https://www.crossref.org/documentation/retrieve-metadata/rest-api/', source='public',
             sources=['arxiv'], hits=['D2'], snippet='Public documentation used to exercise source links.'),
    ]
    ideas = [
        dict(title='Separate retrieval, verification and reporting',
             risk='A title match is not proof that two methods are technically equivalent.',
             test='Open the source and record the exact section or paragraph before making a claim.',
             query='reproducible literature review evidence tracking', hits=['D1'],
             review=dict(papers=1, patents=0, failures=0)),
        dict(title='Keep failed requests visible',
             risk='A missing response can be mistaken for an empty search result.',
             test='Record source, query, status and retry outcome in the job trace.',
             query='research agent retrieval failure audit', hits=['D2'],
             review=dict(papers=1, patents=0, failures=0)),
    ]
    trace = [
        dict(id='D1', source='crossref', query='public research workflow', reason='公开演示题录', count=1, error=None),
        dict(id='D2', source='arxiv', query='evidence tracking for research agents', reason='公开演示交叉检查', count=1, error=None),
    ]
    events = [
        dict(title='识别课题', detail='读取公开演示主题，不加载本地研究快照。', warn=False),
        dict(title='检索论文', detail='使用固定演示题录展示来源编号和链接。', warn=False),
        dict(title='形成候选', detail='生成可验证的研究流程假设。', warn=False),
        dict(title='整理报告', detail='当前页面是软件演示，不是论文结论或专利意见。', warn=False),
    ]
    return dict(mode='demo', topic='研究 Agent 公开演示', utc='2026-01-01T00:00:00+00:00',
                innovation=innovation(), raw=len(papers), papers=papers, patents=[], trace=trace,
                coverage='DEMO', failures=0,
                summary='这是公开演示数据，用来展示检索、来源编号、候选假设和报告导出流程；它不代表任何实验结论。',
                events=events, origin='公开演示数据', ideas=ideas, references=[], manual=[],
                comparisons=[], stats=stats, winner=winner, margin=margin, speed=0.0,
                fallback=0, calls=0, identity=0.0, trials=0, keywords='public research agent demo')


VOCAB = {'图神经网络': 'graph neural networks', '多模态': 'multimodal', '抑郁': 'depression',
         '缺失模态': 'missing modality', '情感识别': 'emotion recognition', '机器学习': 'machine learning',
         '大语言模型': 'large language models', '检索增强生成': 'retrieval augmented generation',
         '优化器': 'optimizer', '逆平方根': 'inverse square root', '目标检测': 'object detection',
         '深度学习': 'deep learning', '语音识别': 'speech recognition', '知识蒸馏': 'knowledge distillation'}
STOP = set('a an the on for of or in and with from using based by how beyond into to via official code implementation'.split())


def _terms(text):
    words = re.findall(r'[a-zA-Z0-9][a-zA-Z0-9-]*', text)
    terms = [s for s in words if s.lower() not in STOP and len(s) > 1]
    terms.extend(en for zh, en in VOCAB.items() if zh in text)
    return list(dict.fromkeys(terms)) or re.findall(r'\w+', text)


def _rank(rows, terms):
    result = scout.merge(rows)
    excerpts = {r['url']: r['snippet'] for r in rows if r['snippet']}
    for r in result:
        r['snippet'] = excerpts.get(r['url'], '')
        title = r['title'].casefold()
        r['features'] = [s for s in terms if s.casefold() in title]
        r['score'] = len(r['features'])
    return sorted(result, key=lambda r: (-r['score'], -len(r['hits']), r['title']))


def _suggest(terms, papers):
    focus = ' '.join(terms[:4])[:65]
    anchor = next((r['title'] for r in papers if r['score']), '')
    risk = ('先核对《' + anchor[:96] + '》的方法与消融，防止改动已被覆盖。' if anchor
            else '当前题名证据不足，应先找到同任务的可复现基线。')
    items = [dict(title=f'{focus}：按置信度分配计算量', risk=risk,
                  test='用验证集设两个置信度阈值，低置信样本再走完整路径。与固定预算和随机分流比较，记录主指标、P95 延迟与回退率。',
                  query=focus + ' adaptive computation early exit')]
    if re.search(r'multimodal|modality|多模态', focus, re.I):
        items.append(dict(title='按可用模态动态加权', risk='普通模态丢弃训练也可能带来同样收益。',
                          test='按受试者隔离数据，固定编码器；分别屏蔽单个模态，对照均权融合、随机模态丢弃和可靠度门控，报告各组误差及样本数。',
                          query=focus + ' missing modality reliability gating'))
    elif re.search(r'graph|图神经', focus, re.I):
        items.append(dict(title='以节点度数调整邻居采样量', risk='高阶节点带来的收益可能掩盖低阶节点退化。',
                          test='固定总采样边数，对照均匀采样和按度分配；按节点度数分组报告主指标、方差与显存开销。',
                          query=focus + ' degree adaptive neighbor sampling'))
    else:
        items.append(dict(title=f'{focus}：用扰动一致性筛选样本', risk='收益可能仅来自额外训练步数或数据增强。',
                          test='仅在训练集上按扰动前后的输出差异重新加权。固定训练步数，对照随机重加权与只加扰动，分层报告误差和方差。',
                          query=focus + ' perturbation consistency reweighting'))
    return items


def investigate(topic, model, emit, stop):
    """All events are tool observations, not private model reasoning."""
    text, slug = sources.topic(topic)
    trace, papers, patents, events = [], [], [], []

    def check():
        if stop.is_set():
            raise InterruptedError()

    def note(title, detail, step, warn=False):
        check()
        event = dict(title=title, detail=detail, step=step, warn=warn)
        events.append(event)
        emit(event)

    def lookup(source, q, why, step):
        tag = 'R' + str(len(trace) + 1)
        label = sources.LABELS[source]
        note(f'{tag} · {label}', q, step)
        batch, error = [], None
        try:
            for title, url, year, snippet in sources.search(source, q):
                u = urlsplit(url)
                if (u.scheme not in ('https', 'http') or u.hostname not in
                        {'arxiv.org', 'doi.org', 'patents.google.com', 'europepmc.org'}):
                    continue
                batch.append(dict(title=scout.clean(title)[:400], url=url, source=source,
                                  year=str(year)[:4], hits=[tag], snippet=scout.clean(snippet)[:600]))
        except Exception as exc:
            batch, error = [], sources.reason(exc)
        check()
        target = patents if source in ('patents', 'epmc') else papers
        target.extend(batch)
        trace.append(dict(id=tag, source=source, query=q, reason=why, count=len(batch), error=error))
        note(f'{tag} · {why}', error or f'{label} 返回 {len(batch)} 条', step, bool(error))
        return tag

    note('制定计划', '识别主题、跨库检索、形成候选，再逐项反查论文与专利。', 1)
    repo = None
    keywords = text
    if slug:
        try:
            repo = sources.repo_info(slug)
        except Exception as exc:
            note('仓库元数据不可用', sources.reason(exc) + '，改用仓库名检索。', 1, True)
        if repo:
            note(repo['via'], repo['description'] or '简介为空，使用仓库名。', 1)
        desc = repo['description'] if repo else ''
        keywords = re.sub(r'^(?:\[.*?\]\s*)?(?:official )?(?:implementation|code) (?:of|for) ', '',
                          desc, flags=re.I)[:160] or slug.split('/')[-1]
    terms = _terms(keywords)[:9] or [keywords]
    query = ' '.join(terms)[:170] if re.search('[\u4e00-\u9fff]', keywords) else keywords[:180]
    lookup('crossref', query, '按题名检索', 2)
    arxiv = ' AND '.join('all:"' + term + '"' for term in terms[:4])
    lookup('arxiv', arxiv, '交叉检索预印本', 2)
    first = _rank(papers, terms)
    if not first or not first[0]['score']:
        lookup('crossref', ' '.join(terms[:2])[:150], '题名匹配不足，放宽关键词', 2)
        first = _rank(papers, terms)
    origin = '规则建议'
    ideas = _suggest(terms, first)
    if model:
        note('模型分析', f'使用前 {min(8, len(first))} 条候选题录，生成待验证假设。', 3)
        try:
            ideas = adviser.propose(model, keywords, first)
            origin = '模型建议 · ' + getattr(model, 'name', '兼容服务')
        except Exception as exc:
            note('模型不可用', sources.reason(exc) + '，改用规则分析。', 3, True)
            origin = '规则建议（模型调用失败）'
    note('形成候选', f'{origin} · {len(ideas)} 条待验证思路。', 3)
    for i, idea in enumerate(ideas, 1):
        q = idea['query']
        idea['hits'] = [lookup('crossref', q, f'思路 {i} 论文反查', 4),
                        lookup('patents', q, f'思路 {i} 专利反查', 4)]
    if not patents:
        lookup('epmc', ' '.join(terms[:3])[:120], '补查主题相关专利', 4)
    rows, rights = _rank(papers, terms), _rank(patents, terms)
    for idea in ideas:
        hits = set(idea['hits'])
        idea['review'] = dict(papers=sum(not hits.isdisjoint(r['hits']) for r in rows),
                              patents=sum(not hits.isdisjoint(r['hits']) for r in rights),
                              failures=sum(bool(t['error']) for t in trace if t['id'] in hits))
    failures = sum(bool(t['error']) for t in trace)
    status = 'INCOMPLETE' if failures else ('REVIEW' if rows or rights else 'EMPTY')
    summary = f'按题名去重后有 {len(rows)} 条论文线索和 {len(rights)} 条专利线索。'
    if rows and rows[0]['score']:
        summary += f'建议先核对《{rows[0]["title"]}》中的方法、对照和适用条件。'
    else:
        summary += '缺少直接匹配的论文题名，建议改用核心英文术语重试。'
    if failures:
        summary += f'有 {failures} 次查询未完成。'
    summary += '词面匹配不等于技术相同，未命中也不能证明首创。'
    note('整理证据', f'{len(rows)} 个论文题名，{len(rights)} 个专利题名，{failures} 次查询失败。', 5, bool(failures))
    return dict(mode='live', topic=text, keywords=query, utc=datetime.now(timezone.utc).isoformat(),
                raw=len(papers) + len(patents), papers=rows, patents=rights, trace=trace, coverage=status,
                failures=failures, ideas=ideas, origin=origin, events=events, repo=repo, references=[],
                manual=[], summary=summary)
