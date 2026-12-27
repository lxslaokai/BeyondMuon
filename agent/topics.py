"""Explicit subscriptions. Browser requests contain opaque picks, not paper text."""
from hashlib import sha256
import json
from pathlib import Path
import re
import secrets
from threading import RLock, BoundedSemaphore
import time

from . import catalog, reading

ROOT = Path(__file__).resolve().parents[1]/'runs'/'topics'


class Library:
    def __init__(self, folder=ROOT, scanner=catalog.scan):
        self.folder = folder
        self.scanner = scanner
        self.lock = RLock()
        self.slot = BoundedSemaphore(1)
        self.sessions = {}

    def _remember(self, result):
        with self.lock:
            if len(self.sessions)>=24:
                self.sessions.pop(next(iter(self.sessions)))
            token = secrets.token_hex(16)
            self.sessions[token] = result
            return dict(result,token=token)

    def _get(self, token):
        with self.lock:
            if not isinstance(token,str) or token not in self.sessions:
                raise reading.Problem('这组结果已过期，请重新检索。')
            return self.sessions[token]

    def search(self, topic, idea='', page=1, recent=False, *, only_patents=False):
        if not self.slot.acquire(blocking=False):
            raise reading.Problem('已有检索在运行，请稍后再试。')
        try:
            options = {'only_patents':True} if only_patents else {}
            return self._remember(self.scanner(topic,idea,page,recent,**options))
        finally:
            self.slot.release()

    def _load(self,key):
        if not isinstance(key,str) or not re.fullmatch('[a-f0-9]{32}',key):
            raise reading.Problem('课题编号无效。')
        try:
            return json.loads((self.folder/(key+'.json')).read_text('utf-8'))
        except (FileNotFoundError,ValueError) as exc:
            raise reading.Problem('课题记录不可用，未覆盖旧文件。') from exc

    def _save(self, record):
        self.folder.mkdir(parents=True, exist_ok=True)
        tmp = self.folder/(record['key']+'.'+secrets.token_hex(6)+'.tmp')
        tmp.write_text(json.dumps(record,ensure_ascii=False),encoding='utf-8')
        tmp.replace(self.folder/(record['key']+'.json'))

    def listing(self):
        items=[]
        with self.lock:
            for path in self.folder.glob('*.json'):
                try:
                    r = self._load(path.stem)
                    items.append({k:r[k] for k in ('key','topic','idea','paused','checked','runs')})
                except (KeyError,ValueError,OSError):
                    continue
        return sorted(items,key=lambda x:-x['checked'])

    def _record(self, record, result):
        seen = record['seen']
        baseline = not seen
        rows = []
        for row in result['rows']:
            known = [seen[k] for k in row['aliases'] if k in seen]
            change = ('baseline' if baseline else 'new' if not known else
                      'revised' if row['version']>max(known) and max(known)>0 else 'known')
            for alias in row['aliases']:
                seen[alias] = max(seen.get(alias,0), row['version'])
            rows.append(dict(row,change=change))
        if rows:
            record['last'] = dict(result,rows=rows)
        record['attempt'] = {k:v for k,v in result.items() if k!='rows'}
        record['checked'] = time.time()
        summary = dict(at=result['at'], status=result['status'],count=len(rows),
                       new=sum(r['change']=='new' for r in rows),revised=sum(r['change']=='revised' for r in rows))
        record['runs'] = [summary]+record['runs'][:29]
        self._save(record)

    def follow(self,token):
        result = self._get(token)
        if result.get('onlyPatents') or result.get('direction'):
            raise reading.Problem('请从课题检索结果建立追踪。')
        if result['page']!=1:
            raise reading.Problem('请从第一页建立追踪。')
        name = (result['topic']+'\n'+result['idea']).casefold()
        key = sha256(name.encode()).hexdigest()[:32]
        with self.lock:
            if (self.folder/(key+'.json')).exists():
                self.pause(key,False)
            else:
                self._record(dict(key=key,topic=result['topic'],idea=result['idea'],paused=False,
                                  seen={},runs=[],last=None),result)
        return key

    def open(self,key):
        with self.lock:
            r = self._load(key)
            last = r['last']
            return self._remember(dict(r['attempt'],key=key,paused=r['paused'],runs=r['runs'],
                                       fallback=last['at'] if last and last['at']!=r['attempt']['at'] else '',
                                       rows=last['rows'] if last else []))

    def pause(self,key,value):
        if type(value) is not bool:
            raise reading.Problem('请指定追踪状态。')
        with self.lock:
            r = self._load(key)
            r['paused']=value
            self._save(r)

    def refresh(self,key):
        with self.lock:
            r = self._load(key)
        run = self.search(r['topic'],r['idea'],recent=True)
        with self.lock:
            self._record(self._load(key),self._get(run['token']))
            return self.open(key)

    def due(self,now=None):
        now = time.time() if now is None else now
        return [r['key'] for r in self.listing() if not r['paused'] and now-r['checked']>=86400]

    def watch(self):
        while True:
            for key in self.due():
                try:
                    if not self._load(key)['paused']:
                        self.refresh(key)
                except (OSError,ValueError):
                    continue
            time.sleep(300)

    def read(self,token,indices,shelf):
        r = self._get(token)
        if not (isinstance(indices,list) and 1<=len(indices)<=8 and
                all(type(i) is int and 0<=i<len(r['rows']) and r['rows'][i]['kind']=='paper' for i in indices)
                and len(set(indices))==len(indices)):
            raise reading.Problem('请选择 1 至 8 篇不同的论文。')
        papers=[]
        for i in indices:
            row = r['rows'][i]
            parts = [dict(label='摘要',text=row['abstract'])] if row['abstract'] else []
            papers.append(dict(title=row['title'],venue=' · '.join(row['sources']),year=row['published'][:4],
                               doi=row['doi'],url=row['url'],parts=parts))
        return shelf.store(r['topic'],papers)

    def inspect(self,op,d):
        result = self._get(d.get('token'))
        index = d.get('index')
        if type(index) is not int or not 0<=index<len(result['rows']):
            raise reading.Problem('请选择当前结果中的一项。')
        if not self.slot.acquire(blocking=False):
            raise reading.Problem('已有检索在运行，请稍后再试。')
        try:
            if op=='links':
                return self._remember(catalog.links(result,result['rows'][index],d.get('direction')))
            return catalog.claims(result['rows'][index])
        finally:
            self.slot.release()

    def dispatch(self,op,d,shelf):
        key = d.get('key')
        if op in ('search','patents','claims','links','follow','refresh','pause') and d.get('confirmed') is not True:
            raise reading.Problem('请确认操作。')
        if op in ('search','patents'):
            return self.search(d.get('topic'),d.get('idea',''),d.get('page',1),d.get('recent',False),
                               only_patents=op=='patents')
        if op in ('claims','links'):
            return self.inspect(op,d)
        if op=='open':
            return self.open(key)
        if op=='follow':
            return self.open(self.follow(d.get('token')))
        if op=='refresh':
            return self.refresh(key)
        if op=='pause':
            self.pause(key,d.get('paused'))
            return self.open(key)
        if op=='read':
            return self.read(d.get('token'),d.get('indices'),shelf)
        raise reading.Problem('未知课题操作。')
