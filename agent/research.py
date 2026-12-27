"""Research orchestration with a self-contained public demonstration."""
from datetime import datetime, timezone
import re
from urllib.parse import urlsplit

from . import adviser, relevance, scout, screening, sources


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
STOP = relevance.STOP


def _terms(text):
    words = re.findall(r'[a-zA-Z0-9][a-zA-Z0-9-]*', text)
    terms = [s for s in words if s.lower() not in STOP and len(s) > 1]
    terms.extend(en for zh, en in VOCAB.items() if zh in text)
    return list(dict.fromkeys(terms)) or re.findall(r'\w+', text)


def _merged(rows):
    result = scout.merge(rows)
    for row in result:
        row.setdefault('snippet','')
    return result


def _rank(rows, terms):
    return relevance.rank(_merged(rows), ' '.join(terms))


def rank_results(rows, rights, topic, ideas):
    queries = {tag:idea['query'] for idea in ideas for tag in idea['hits']}
    context = ' '.join(idea['query'] for idea in ideas)
    if relevance.optimizer_context(relevance.terms(topic), rows, context):
        context += ' optimizer'
    for group in (rows, rights):
        relevance.rank(group, topic, context=context, queries=queries)


def review_live(data):
    """Recompute only derived fields; keep source records, times and failed requests intact."""
    if data['mode']!='live':
        raise ValueError('请使用联网研究结果')
    rows, rights, ideas = ([dict(r) for r in data[field]] for field in ('papers','patents','ideas'))
    trace = data['trace']
    rank_results(rows, rights, data['keywords'], ideas)
    for prefix,group in [('P',rows),('T',rights)]:
        for n,row in enumerate(group,1):
            row['ref'] = f'{prefix}{n:02d}'
    queries = {tag for idea in ideas for tag in idea['hits']}
    background = {t['id'] for t in trace if not t['error'] and t['id'] not in queries}
    for idea in ideas:
        hits = set(idea['hits'])
        idea['review'] = dict(papers=sum(not hits.isdisjoint(r['hits']) for r in rows),
                              patents=sum(not hits.isdisjoint(r['hits']) for r in rights),
                              failures=sum(bool(t['error']) for t in trace if t['id'] in hits))
        idea['screen'] = screening.check(idea,data['keywords'],rows+rights,trace,background)
    counts = {level:sum(r['relevance']['level']==level for r in rows+rights) for level in relevance.LABELS}
    primary = [r for r in rows+rights if r['relevance']['level']=='priority']
    summary = f'去重后有 {len(rows)} 条论文、{len(rights)} 条专利线索。'
    if primary:
        summary += f'建议先核对《{primary[0]["title"]}》的技术步骤与适用条件。'
    else:
        summary += '暂无优先复核项，建议补充研究对象和技术关键词。'
    if data['failures']:
        summary += f"有 {data['failures']} 次查询未完成。"
    summary += '题录命中不等于技术相同，未命中也不能证明首创。'
    return dict(data,papers=rows,patents=rights,ideas=ideas,summary=summary,levels=counts)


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
        record = dict(id=tag, source=source, query=q, reason=why)
        batch, error = [], None
        try:
            try:
                rows = sources.search(source, q)
            except OSError as exc:
                if source != 's2pat' or not sources.retryable_search(exc):
                    raise
                record['firstError'] = sources.reason(exc)
                note(f'{tag} · 专利重试', record['firstError'] + '，等待 1 秒后重试一次。', step, True)
                if stop.wait(1):
                    raise InterruptedError()
                rows = sources.search(source, q)
            for title, url, year, snippet in rows:
                u = urlsplit(url)
                if (u.scheme not in ('https', 'http') or u.hostname not in
                        {'arxiv.org', 'doi.org', 'patents.google.com', 'europepmc.org','api.semanticscholar.org'}):
                    continue
                batch.append(dict(title=scout.clean(title)[:400], url=url, source=source,
                                  year=str(year)[:4], hits=[tag], snippet=scout.clean(snippet)[:600]))
        except InterruptedError:
            raise
        except Exception as exc:
            batch, error = [], sources.reason(exc)
        check()
        target = patents if source in ('patents', 'epmc', 's2pat') else papers
        target.extend(batch)
        record.update(count=len(batch), error=error)
        trace.append(record)
        note(f'{tag} · {why}', error or f'{label} 返回 {len(batch)} 条', step, bool(error))
        return record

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
    focus = [t for t in terms if t.casefold() not in relevance.FILLER] or terms
    ideas = _suggest(focus, first)
    if model:
        evidence = [r for r in first if r['score']][:8]
        note('模型分析', f'使用 {len(evidence)} 条相关候选题录，生成待验证假设。', 3)
        try:
            ideas = adviser.propose(model, keywords, evidence)
            origin = '模型建议 · ' + getattr(model, 'name', '兼容服务')
        except Exception as exc:
            note('模型不可用', sources.reason(exc) + '，改用规则分析。', 3, True)
            origin = '规则建议（模型调用失败）'
    note('形成候选', f'{origin} · {len(ideas)} 条待验证思路。', 3)
    for i, idea in enumerate(ideas, 1):
        q = idea['query']
        paper = lookup('crossref', q, f'思路 {i} 论文反查', 4)
        primary = lookup('s2pat', q, f'思路 {i} 专利反查', 4)
        idea['hits'] = [paper['id'], primary['id']]
        if primary['error']:
            backup = lookup('epmc', q, f"思路 {i} 专利补查（{primary['id']} 未完成）", 4)
            primary['fallback'] = backup['id']
            idea['hits'].append(backup['id'])
    if not patents:
        lookup('epmc', ' '.join(terms[:3])[:120], '补查主题相关专利', 4)
    rows, rights = _merged(papers), _merged(patents)
    failures = sum(bool(t['error']) for t in trace)
    status = 'INCOMPLETE' if failures else ('REVIEW' if rows or rights else 'EMPTY')
    note('整理证据', f'{len(rows)} 个论文题名，{len(rights)} 个专利题名，{failures} 次查询失败。', 5, bool(failures))
    return review_live(dict(mode='live', topic=text, keywords=query, utc=datetime.now(timezone.utc).isoformat(),
                raw=len(papers) + len(patents), papers=rows, patents=rights, trace=trace, coverage=status,
                failures=failures, ideas=ideas, origin=origin, events=events, repo=repo, references=[],
                manual=[]))
