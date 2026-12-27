"""One opt-in model profile, protected by Windows DPAPI for the current user."""
import ctypes as ct
import json
import os
from pathlib import Path
import secrets
import tempfile
import threading

from . import adviser


class ProfileError(ValueError):
    """Safe to display; never include a path, OS error or credential."""


class _Blob(ct.Structure):
    _fields_ = [('size', ct.c_uint32), ('data', ct.c_void_p)]


def _dpapi(data, *, decrypt=False):
    if os.name != 'nt':
        raise OSError('DPAPI unavailable')
    crypto = ct.WinDLL('crypt32', use_last_error=True)
    transform = crypto.CryptUnprotectData if decrypt else crypto.CryptProtectData
    transform.argtypes = [ct.POINTER(_Blob), ct.c_void_p, ct.POINTER(_Blob), ct.c_void_p,
                          ct.c_void_p, ct.c_uint32, ct.POINTER(_Blob)]
    transform.restype = ct.c_int
    free = ct.WinDLL('kernel32').LocalFree
    free.argtypes = [ct.c_void_p]
    free.restype = ct.c_void_p
    buf = ct.create_string_buffer(data)
    source, result = _Blob(len(data), ct.addressof(buf)), _Blob()
    try:
        # CRYPTPROTECT_UI_FORBIDDEN only. Never use the machine-wide scope.
        if not transform(ct.byref(source), None, None, None, None, 1, ct.byref(result)):
            raise ct.WinError(ct.get_last_error())
        return ct.string_at(result.data, result.size)
    finally:
        ct.memset(source.data, 0, source.size)
        if result.data:
            ct.memset(result.data, 0, result.size)
            free(result.data)


def current_user():
    root = os.getenv('LOCALAPPDATA')
    if os.name == 'nt' and root and Path(root).is_absolute():
        path = Path(root).resolve() / 'BeyondMuon' / 'model.dpapi'
        if not path.is_relative_to(Path(__file__).resolve().parents[1]):
            return Store(path)
    return Store(None)


class Store:
    def __init__(self, path):
        self.path = path
        self.lock = threading.RLock()

    def _read(self):
        if self.path is None:
            return None
        try:
            with self.path.open('rb') as f:
                raw = f.read(32769)
            if not 0 < len(raw) <= 32768:
                raise ValueError
            profile = json.loads(_dpapi(raw, decrypt=True))
            if (not isinstance(profile, dict) or type(profile.get('enabled')) is not bool or
                    any(not isinstance(profile.get(k), str) or not profile[k]
                        for k in ('endpoint', 'name', 'key', 'savedId'))):
                raise ValueError
            return profile
        except FileNotFoundError:
            return None
        except (OSError, ValueError, RecursionError):
            raise ProfileError('无法解密本机设置，请重新填写并保存，或删除本机设置。') from None

    def public(self):
        info = dict(adviser.defaults(), canSave=self.path is not None, saved=None, savedError='')
        with self.lock:
            try:
                profile = self._read()
            except ProfileError as exc:
                info['savedError'] = str(exc)
            else:
                if profile:
                    info['saved'] = {k: profile[k] for k in ('enabled', 'endpoint', 'name', 'savedId')}
        return info

    def _bound_key(self, data):
        profile = self._read()
        if not profile or any(profile[k] != data.get(k) for k in ('savedId', 'endpoint')):
            raise ProfileError('本机设置已更改或接口不匹配，请重新打开模型设置。')
        return profile['key']

    def configure(self, data):
        if data.get('enabled') and data.get('savedId') and not data.get('key'):
            with self.lock:
                data = dict(data, key=self._bound_key(data))
        return adviser.configure(data)

    def save(self, data):
        with self.lock:
            if self.path is None:
                raise ProfileError('无法使用 Windows 加密，本次未保存。')
            endpoint, name = data.get('endpoint', '').strip(), data.get('name', '').strip()
            key = data.get('key', '').strip()
            if not key and data.get('savedId'):
                key = self._bound_key(data)
            if (type(data.get('enabled')) is not bool or not endpoint or not name or not key
                    or len(endpoint) > 2048 or key in name or key in endpoint):
                raise ProfileError('请检查接口、模型名和 API Key，密钥只能填在密钥栏。')
            profile = dict(endpoint=endpoint, name=name, key=key, enabled=data['enabled'],
                           savedId=secrets.token_hex(16))
            adviser.configure(dict(profile, enabled=True))
            try:
                protected = _dpapi(json.dumps(profile).encode())
                self.path.parent.mkdir(parents=True, exist_ok=True)
                tmp = None
                try:
                    with tempfile.NamedTemporaryFile(dir=self.path.parent, delete=False) as f:
                        tmp = Path(f.name)
                        f.write(protected)
                    os.replace(tmp, self.path)
                finally:
                    if tmp:
                        tmp.unlink(missing_ok=True)
            except OSError:
                raise ProfileError('本机加密保存失败，请检查 Windows 账户和写入权限。') from None
            return self.public()

    def clear(self):
        with self.lock:
            if self.path:
                try:
                    self.path.unlink(missing_ok=True)
                except OSError:
                    raise ProfileError('本机设置删除失败，请检查写入权限。') from None
            return self.public()
