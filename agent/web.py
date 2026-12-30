"""Loopback API with bounded, in-memory jobs and explicit static file routes."""
import argparse
from datetime import datetime, timezone
import hashlib
from http.client import HTTPConnection, HTTPException
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
from pathlib import Path
import re
import secrets
import threading
import webbrowser
from urllib.parse import parse_qs, urlsplit

from . import originals, reading, reporting, research, sources, topics, vault

UI = Path(__file__).resolve().parent / 'ui'
# A running pre-profile server must not be mistaken for an upgraded installation.
VERSION = '10.2'
INSTANCE = hashlib.sha256((str(UI) + ':patent-v' + VERSION).encode()).hexdigest()[:20]
FILES = {'/': ('workbench.html', 'text/html'), '/style.css': ('style.css', 'text/css'),
         '/reading.css': ('reading.css','text/css'), '/evidence.js': ('evidence.js','text/javascript'),
         '/lens.js': ('lens.js','text/javascript'), '/lens-ui.js': ('lens-ui.js','text/javascript'),
         '/review.mjs': ('review.mjs','text/javascript'), '/review-ui.mjs': ('review-ui.mjs','text/javascript'),
         '/innovation.mjs': ('innovation.mjs','text/javascript'),
         '/innovation-ui.mjs': ('innovation-ui.mjs','text/javascript'),
         '/mechanism.mjs': ('mechanism.mjs','text/javascript'),
         '/mechanism-ui.mjs': ('mechanism-ui.mjs','text/javascript'),
         '/batch.mjs': ('batch.mjs','text/javascript'), '/batch-ui.mjs': ('batch-ui.mjs','text/javascript'),
         '/desk.js': ('desk.js','text/javascript'),
         '/topics.js': ('topics.js','text/javascript'),
         '/manifest.webmanifest': ('manifest.webmanifest', 'application/manifest+json'),
         '/sw.js': ('sw.js', 'text/javascript'), '/icon-192.png': ('icon-192.png', 'image/png'),
         '/icon-512.png': ('icon-512.png', 'image/png'),
         '/mobile.css': ('mobile.css', 'text/css'), '/mobile.js': ('mobile.js', 'text/javascript'),
         '/app.js': ('app.js', 'text/javascript'), '/icons.js': ('icons.js', 'text/javascript')}


def health(companion):
    return dict(app='BeyondMuon', version=VERSION, instance=INSTANCE,
                companion=companion, originals=not companion, innovation=not companion, batch=not companion,
                mechanism=not companion)


class Jobs:
    def __init__(self, companion=False):
        self.settings = None if companion else vault.current_user()
        self.reading = None if companion else reading.Shelf()
        self.topics = None if companion else topics.Library()
        self.lock = threading.Lock()
        self.entries = {}
        self.documents = {}
        self.loading = set()
        self.stop = None

    def _completed(self, key):
        job = self.entries.get(key) if isinstance(key, str) else None
        if not job or job['status'] != 'done' or self.settings is None:
            raise reading.Problem('任务已过期或尚未完成。')
        return job['result']

    def originals(self, key):
        with self.lock:
            self._completed(key)
            return list(self.documents.get(key, {}).values())

    def reading_plan(self, key):
        with self.lock:
            data = self._completed(key)
            targets = {row['ref']:target for row in data['papers']+data['patents']
                       if (target := originals.target(row))}
            return dict(limit=originals.DOCUMENT_LIMIT, taken=list(self.documents.get(key, {})),
                        busy=key in self.loading, targets=targets)

    def original(self, key, ref, raw=None, *, forget=False):
        with self.lock:
            data = self._completed(key)
            row = next((r for r in data['papers']+data['patents'] if r['ref']==ref), None)
            if not row:
                raise reading.Problem('此编号不在本次任务中。')
            docs = self.documents.setdefault(key, {})
            if key in self.loading:
                raise reading.Problem('本任务已有原文在读取，请稍后再试。')
            if forget:
                docs.pop(ref, None)
                return {'removed':ref}
            if ref in docs:
                if raw is not None:
                    raise reading.Problem('请先移除旧材料再导入。')
                return docs[ref]
            if len(docs)>=originals.DOCUMENT_LIMIT:
                raise reading.Problem(f'每个任务最多保留 {originals.DOCUMENT_LIMIT} 份原文，请先移除一份。')
            self.loading.add(key)
        try:
            doc = originals.resolve(row, raw)
            with self.lock:
                self._completed(key)
                docs[ref] = doc
                return doc
        finally:
            with self.lock:
                self.loading.discard(key)

    def history(self):
        with self.lock:
            return [{k: entry[k] for k in ('id', 'topic', 'status', 'created')}
                    for entry in reversed(self.entries.values())]

    def get(self, key, cancel=False):
        with self.lock:
            entry = self.entries.get(key)
            if entry is None:
                return None
            if cancel and entry['status'] == 'running':
                self.stop.set()
                entry.update(status='cancelled')
            return dict(entry, events=list(entry['events']))

    def start(self, data):
        topic, _ = sources.topic(data.get('topic'))
        model = None if self.settings is None else self.settings.configure(data.get('model', {}))
        with self.lock:
            if any(e['status'] == 'running' for e in self.entries.values()):
                return None
            if len(self.entries) >= 12:
                expired = next(iter(self.entries))
                self.entries.pop(expired)
                self.documents.pop(expired, None)
            key = secrets.token_hex(8)
            self.stop = threading.Event()
            entry = dict(id=key, topic=topic, status='running', events=[], result=None,
                         created=datetime.now(timezone.utc).isoformat())
            self.entries[key] = entry
            threading.Thread(target=self._run, args=(entry, model, self.stop), daemon=True).start()
            return dict(id=key, topic=topic)

    def _run(self, entry, model, stop):
        def emit(event):
            with self.lock:
                if not stop.is_set():
                    entry['events'].append(event)
        try:
            result = research.investigate(entry['topic'], model, emit, stop)
            with self.lock:
                if not stop.is_set():
                    entry.update(status='done', result=result)
        except Exception as exc:
            with self.lock:
                if not stop.is_set():
                    entry.update(status='failed', error='任务中断：' + sources.reason(exc))


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def reply(self, status, value, mime='application/json', filename=None):
        if mime == 'application/json':
            value = json.dumps(value, ensure_ascii=False).encode()
        self.send_response(status)
        self.send_header('Content-Type', mime if mime == 'image/png' else mime + '; charset=utf-8')
        self.send_header('Content-Length', str(len(value)))
        self.send_header('Cache-Control', 'no-store')
        self.send_header('X-Content-Type-Options', 'nosniff')
        self.send_header('Referrer-Policy', 'no-referrer')
        self.send_header('Cross-Origin-Resource-Policy', 'same-origin')
        self.send_header('Content-Security-Policy', "default-src 'self'; style-src 'self' 'unsafe-inline'; "
                         "object-src 'none'; base-uri 'none'; frame-ancestors 'none'; form-action 'self'")
        if filename:
            self.send_header('Content-Disposition', f'attachment; filename="{filename}.md"')
        try:
            self.end_headers()
            self.wfile.write(value)
        except (ConnectionAbortedError, ConnectionResetError, BrokenPipeError):
            # The browser may cancel an in-flight probe when switching offline.
            self.close_connection = True

    def report(self, data, key):
        body = reporting.markdown(data).encode('utf-8-sig')
        return self.reply(200, body, 'text/markdown', 'BeyondMuon-' + key)

    def dispatch(self):
        post = self.command == 'POST'
        host = f'127.0.0.1:{self.server.server_port}'
        origin = self.headers.get('Origin')
        if self.headers.get('Host') != host or ((origin or post) and origin != 'http://' + host):
            return self.reply(403, {'error': '仅允许本机同源访问'})
        jobs = self.server.jobs
        try:
            url = urlsplit(self.path)
            path = url.path
            companion = jobs.settings is None
            if companion and (path.startswith(('/api/settings', '/api/reading/','/api/topics/')) or path == '/api/exit'):
                return self.reply(403, {'error': '手机服务不提供桌面管理操作'})
            if post:
                size = int(self.headers.get('Content-Length', 0))
                if path in ('/api/reading/pdf','/api/reading/original-pdf'):
                    if self.headers.get_content_type() != 'application/pdf' or not 0 < size <= originals.PDF_LIMIT:
                        return self.reply(400, {'error':'请选用 12 MB 以内的 PDF。'})
                    self.connection.settimeout(25)
                    if path.endswith('/original-pdf'):
                        return self.reply(200,jobs.original(self.headers.get('X-Job'),self.headers.get('X-Ref'),self.rfile.read(size)))
                    return self.reply(200, jobs.reading.pdf(self.rfile.read(size), self.headers.get('X-Study', '')))
                if self.headers.get_content_type() != 'application/json' or not 0 < size <= 12000:
                    return self.reply(400, {'error': '请求格式或长度有误'})
                data = json.loads(self.rfile.read(size))
                if not isinstance(data, dict) or not isinstance(data.get('model', {}), dict):
                    return self.reply(400, {'error': '参数格式无效'})
                if companion and data.get('model'):
                    return self.reply(403, {'error': '手机服务只允许规则检索'})
                if path.startswith('/api/topics/'):
                    return self.reply(200,jobs.topics.dispatch(path.split('/')[-1],data,jobs.reading))
                if path in ('/api/reading/original','/api/reading/forget'):
                    forget = path.endswith('/forget')
                    fields = {'job','ref'} if forget else {'job','ref','confirmed'}
                    if set(data)!=fields or (not forget and data['confirmed'] is not True):
                        raise reading.Problem('请确认本次操作及来源编号。')
                    return self.reply(200,jobs.original(data['job'],data['ref'],forget=forget))
                if path.startswith('/api/reading/'):
                    return self.reply(200, jobs.reading.run(path.split('/')[-1], data, jobs.settings))
                if path == '/api/settings/save':
                    return self.reply(200, jobs.settings.save(data.get('model', {})))
                if path == '/api/settings/clear':
                    return self.reply(200, jobs.settings.clear())
                if path == '/api/jobs':
                    job = jobs.start(data)
                    return self.reply(202, job) if job else self.reply(409, {'error': '已有研究任务在运行'})
                if path == '/api/exit':
                    self.reply(200, {'status': 'stopping'})
                    threading.Thread(target=self.server.shutdown, daemon=True).start()
                    return
            elif path in FILES:
                name, mime = FILES[path]
                return self.reply(200, (UI / name).read_bytes(), mime)
            elif path == '/sample.json':
                return self.reply(200, research.replay())
            elif path == '/api/reading/originals':
                return self.reply(200,jobs.originals(parse_qs(url.query).get('job',[''])[0]))
            elif path == '/api/reading/plan':
                return self.reply(200,jobs.reading_plan(parse_qs(url.query).get('job',[''])[0]))
            elif path == '/api/topics/list':
                return self.reply(200,jobs.topics.listing())
            elif path == '/v5.json':
                return self.reply(200, research.public_lab())
            elif path == '/api/health':
                return self.reply(200, health(companion))
            elif path == '/api/settings':
                return self.reply(200, jobs.settings.public())
            elif path == '/api/jobs':
                return self.reply(200, jobs.history())
            elif path in ('/api/demo', '/api/demo/report'):
                margin = float(parse_qs(url.query).get('margin', ['.01'])[0])
                result = research.replay(margin)
                return self.report(result, 'demo') if path.endswith('/report') else self.reply(200, result)
            match = re.fullmatch(r'/api/jobs/([0-9a-f]{16})(/cancel|/report)?', path)
            if match and post == (match[2] == '/cancel'):
                job = jobs.get(match[1], post)
                if job and match[2] == '/report':
                    if job['status'] != 'done':
                        return self.reply(409, {'error': '任务尚未完成'})
                    return self.report(job['result'], match[1])
                if job:
                    return self.reply(200, job)
            return self.reply(404, {'error': '未找到页面或任务已过期'})
        except (vault.ProfileError, reading.Problem) as exc:
            return self.reply(400, {'error': str(exc)})
        except OSError:
            return self.reply(500, {'error':'本机文件读写失败，请检查目录权限。'})
        except (TypeError, AttributeError, ValueError, OverflowError) as exc:
            msg = str(exc) if type(exc) is ValueError and str(exc).startswith(('请', '模型')) else '请检查输入参数'
            return self.reply(400, {'error': msg})

    do_GET = do_POST = dispatch


def make_server(port, companion=False):
    server = ThreadingHTTPServer(('127.0.0.1', port), Handler, bind_and_activate=False)
    server.allow_reuse_address = False
    try:
        server.server_bind()
        server.server_activate()
    except OSError:
        server.server_close()
        raise
    server.jobs = Jobs(companion)
    return server


def same_instance(port, companion=False):
    conn = HTTPConnection('127.0.0.1', port, timeout=.7)
    try:
        conn.request('GET', '/api/health')
        response = conn.getresponse()
        return response.status == 200 and json.loads(response.read(1024)) == health(companion)
    except (OSError, ValueError, HTTPException):
        return False
    finally:
        conn.close()


def locate(first=8765, companion=False):
    # Never silently redirect an existing phone port mapping to a different service.
    for port in range(first, min(first + (1 if companion else 30), 65536)):
        try:
            server = make_server(port, companion)
            return server, server.server_port
        except OSError:
            if same_instance(port, companion):
                return None, port
    if companion:
        raise OSError('手机专用端口被占用，未启用。请勿转发此端口。')
    raise OSError('没有找到可用端口，请关闭旧工作台后重试。')


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument('--no-browser', action='store_true')
    parser.add_argument('--companion', action='store_true', help='isolated rules-only service for USB forwarding')
    parser.add_argument('--port', type=int)
    args = parser.parse_args()
    first = args.port if args.port is not None else (8878 if args.companion else 8765)
    server, port = locate(first, args.companion)
    url = f'http://127.0.0.1:{port}/'
    print('BeyondMuon USB |' if args.companion else 'BeyondMuon |', url, flush=True)
    if not args.no_browser:
        webbrowser.open(url if args.companion else url+'?topics=1#deep')
    if server:
        if not args.companion:
            threading.Thread(target=server.jobs.topics.watch,daemon=True).start()
        print('Keep this window open. Press Ctrl+C to stop the local server.', flush=True)
        with server:
            try:
                server.serve_forever(.25)
            except KeyboardInterrupt:
                pass


if __name__ == '__main__':
    main()
