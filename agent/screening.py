"""Trace-scoped keyword checks on existing metadata; never fetch or infer claims."""
import re

from . import relevance


PHRASES = ('inverse fourth root', 'inverse square root', 'non matrix parameter', 'early exit',
           'adaptive computation', 'neighbor sampling', 'missing modality', 'newton schulz',
           'orthogonalized update', 'partial orthogonalization', 'singular value', 'warm start')
NEGATIVE = {'no','not','without','neither','never','excluding','unlike','cannot','avoid','lacks'}
STATES = {
    'together': ('同一题录命中全部技术词', '核对原文方法或独立权项，确认各步骤是否按同一条件组合。'),
    'split': ('技术词分散在多份题录', '分别核对各来源，再检查是否有把这些步骤组合的明确依据。'),
    'partial': ('部分技术词有线索', '补查未命中词的同义表达，再核对方法、附录或权项。'),
    'absent': ('未见同课题技术词命中', '扩大检索词并补读原文，不能据此判断首创。'),
    'unavailable': ('直接反查未完成', '没有可用的直接反查结果。'),
    'unspecified': ('缺少独立技术词', '补充区别于课题名称的技术步骤再查。'),
}


def features(topic, query):
    omit = set(relevance.terms(topic)) | relevance.STOP | relevance.FILLER
    if 'muon' in omit:
        omit.add('optimizer')
    words = relevance.tokens(query)
    groups = []
    while words:
        phrase = next((p for p in PHRASES if words[:len(p.split())]==p.split()), words[0])
        size = len(phrase.split())
        if len(phrase)>1 and set(words[:size])-omit and phrase not in groups:
            groups.append(phrase)
        words = words[size:]
    return groups


def witness(row, phrase):
    needle = phrase.split()
    found = False
    for field in (row['title'], row.get('snippet','')):
        for sentence in re.split(r'[.;!?。；！？]',field):
            words = relevance.tokens(sentence)
            for i,word in enumerate(words):
                if word!=needle[0] or words[i:i+len(needle)]!=needle:
                    continue
                if NEGATIVE.intersection(words[max(0,i-4):i]):
                    return 'caution'
                found = True
    return 'hit' if found else ''


def check(idea, topic, rows, trace, background):
    checks = [t for t in trace if t['id'] in idea['hits']]
    failed = [t['id'] for t in checks if t['error']]
    valid = {t['id'] for t in checks if not t['error']}
    groups = [dict(term=t, direct=[], background=[], caution=[]) for t in features(topic,idea['query'])]
    joint = []
    for row in rows:
        if not row['relevance']['anchored']:
            continue
        direct = not valid.isdisjoint(row['hits'])
        if not direct and background.isdisjoint(row['hits']):
            continue
        for group in groups:
            match = witness(row,group['term'])
            if match:
                kind = 'caution' if match=='caution' else 'direct' if direct else 'background'
                group[kind].append(row['ref'])
        if groups and all(row['ref'] in g['direct'] for g in groups):
            joint.append(row['ref'])
    missing = [g['term'] for g in groups if not g['direct']]
    if not valid:
        state = 'unavailable'
    elif not groups:
        state = 'unspecified'
    elif joint:
        state = 'together'
    elif not missing:
        state = 'split'
    else:
        state = 'partial' if len(missing)<len(groups) else 'absent'
    label, action = STATES[state]
    if failed:
        action = '先补查 '+ '、'.join(failed)+'。'+action
    return dict(state=state, label=label, features=groups, joint=joint, missing=missing, failed=failed, next=action)
