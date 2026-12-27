"""Local-only, short-lived PDF worker. Input and output are pipes, not filenames."""
from hashlib import sha256
from io import BytesIO
import json
import re
from itertools import islice
from pathlib import Path
import sys


HEADINGS = re.compile(r'(?im)^[ \t]*(?:(?:\d+(?:\.\d+)*|[IVX]+)[.、]?[ \t]*)?'
                      r'(abstract|introduction|(?:proposed |materials and )?method(?:s|ology)?|approach|'
                      r'data ?sets?|experimental setup|experiments?|evaluation metrics?|metrics?|evaluation|'
                      r'(?:experimental )?results?|ablation(?: stud(?:y|ies)| experiments?)?|discussion|'
                      r'limitations?|conclusions?(?: and limitations)?|references|bibliography|'
                      r'appendix(?: [a-z](?:[.:] [^\n]{1,72})?)?|'
                      r'(?-i:[A-Z]\. (?:Derivation|Proof|Detailed|Additional|Supplementary|Implementation|Experimental|Ablation|Extended|Further|More |Newton)[^\n]{0,72})|'
                      r'摘要|引言|研究方法|方法|数据集|'
                      r'评价指标|评估指标|实验(?:设置|结果)?|消融(?:实验|研究)|局限性|讨论|结论|参考文献|附录)'
                      r'(?=[ \t]*(?:[.。]?[ \t]*$|[:：]))')
PRIORITY = re.compile(r'method|approach|data|metric|result|ablation|limitation|方法|数据|指标|结果|消融|局限')


def index_pages(pages, count):
    budget = 600000
    clipped = count>160
    full, picks, samples = [], {}, []
    bibliography = False
    scanned = 0
    for number, raw in enumerate(islice(pages,160),1):
        scanned = number
        limit = min(16000,budget//max(1,min(160,count)-number+1)) if count>60 else min(16000,budget)
        # Reserve space for late results even if the first pages are unusually dense.
        limit = min(16000,max(0,budget-1000*(min(160,count)-number))) if count<=60 else limit
        clean = (raw or '').strip()
        clipped |= len(clean)>limit
        clean = clean[:limit]
        text = ' '.join(clean.split())
        if not text:
            continue
        budget -= len(clean)
        headings = list(HEADINGS.finditer(clean))
        page = dict(page=number,text=text,headings=[m[1] for m in headings][:12])
        full.append(page)
        spans, start = [], None if bibliography else 0
        for i, match in enumerate(headings):
            label = match[1].casefold()
            if label in ('references','bibliography','参考文献'):
                if start is not None:
                    spans.append((start,match.start()))
                start = None
                bibliography = True
                continue
            if bibliography and (label.startswith(('appendix','附录')) or re.match(r'[a-z]\. ',label)):
                bibliography = False
                start = match.start()
            if bibliography:
                continue
            end = headings[i+1].start() if i+1<len(headings) else len(clean)
            if not clean[match.end():end].strip(' \t\r\n:：.。'):
                continue
            picks.setdefault(label,dict(page=number,label=f'第 {number} 页 · {match[1]}',
                                        text=' '.join(clean[match.start():end].split())[:800]))
        if start is not None:
            spans.append((start,len(clean)))
        # Search keeps the entire page. Local comparison skips recognized bibliography runs.
        # JS string offsets count UTF-16 code units, including both halves of non-BMP characters.
        ranges = []
        for a,b in spans:
            excerpt = ' '.join(clean[a:b].split())
            if not excerpt:
                continue
            offset = len((' '.join(clean[:a].split())+' ').encode('utf-16-le'))//2 if a else 0
            ranges.append([offset,offset+len(excerpt.encode('utf-16-le'))//2])
            samples.append(dict(page=number,text=excerpt[:800]))
        page['analysisRanges'] = ranges
        # Keep the original index for search, but do not count a recognized abstract as body evidence.
        cutoff = 0
        if number == 1:
            abstract = next((i for i,m in enumerate(headings) if m[1].lower() in ('abstract','摘要')),None)
            if abstract is not None:
                end = headings[abstract+1].start() if abstract+1<len(headings) else len(clean)
                cutoff = len((' '.join(clean[:end].split())+' ').encode('utf-16-le'))//2
        page['bodyRanges'] = [[max(a,cutoff),b] for a,b in ranges if b>cutoff]
    selected = sorted(picks,key=lambda k:not PRIORITY.search(k))[:8]
    chosen = [row for key,row in picks.items() if key in selected]
    if samples:
        for fraction in (0,1,.5,.25,.75,.125,.375,.625,.875):
            row = samples[round((len(samples)-1)*fraction)]
            if len(chosen)<10 and all(x['page']!=row['page'] for x in chosen):
                chosen.append(dict(page=row['page'],label=f"第 {row['page']} 页",text=row['text'][:800]))
    parts = [dict(label=x['label'],text=x['text']) for x in sorted(chosen,key=lambda x:x['page'])]
    return dict(pages=count,scanned=scanned,clipped=clipped,textPages=full,parts=parts)


def main():
    wheel = Path(__file__).with_name('pypdf-7.4.0-py3-none-any.whl')
    if sha256(wheel.read_bytes()).hexdigest() != '3a424a03c8eb7fee05a7224b74db97f117b2fadb1627bfdee0cf5b27561492e9':
        raise ValueError('PDF reader integrity')
    sys.path.insert(0, str(wheel))
    from pypdf import PdfReader
    reader = PdfReader(BytesIO(sys.stdin.buffer.read(12*1024*1024+1)))
    if reader.is_encrypted:
        raise ValueError('encrypted')
    count = len(reader.pages)
    result = index_pages((page.extract_text() for page in reader.pages),count)
    sys.stdout.buffer.write(json.dumps(result,ensure_ascii=False).encode('utf-8'))


if __name__ == '__main__':
    main()
