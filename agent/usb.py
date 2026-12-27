"""Interactive USB bridge for one authorized Android device and one local session."""
from contextlib import contextmanager
from functools import partial
import os
from pathlib import Path
import re
import subprocess
from threading import Thread

from . import web

PORT = 8878
SOCKET = f'tcp:{PORT}'


class UsbError(RuntimeError):
    pass


def find_adb():
    folders = [Path(os.environ[k]) / 'platform-tools' for k in ('ANDROID_HOME', 'ANDROID_SDK_ROOT')
               if os.environ.get(k)]
    if os.environ.get('LOCALAPPDATA'):
        folders.append(Path(os.environ['LOCALAPPDATA']) / 'Android/Sdk/platform-tools')
    folders.extend(Path(p.strip('"')) for p in os.environ.get('PATH', '').split(os.pathsep) if p)
    for folder in folders:
        # Never look for an executable alongside a downloaded launch script.
        if not folder.is_absolute() or folder.resolve() == Path.cwd():
            continue
        candidate = folder / ('adb.exe' if os.name == 'nt' else 'adb')
        if candidate.is_file():
            return str(candidate)
    raise UsbError('未找到 ADB。请从 Android 官网获取 SDK Platform-Tools，将 platform-tools 目录加入 PATH 后重新打开。\n'
                   'https://developer.android.com/tools/releases/platform-tools')


def run_adb(executable, *args):
    if any(os.environ.get(k) for k in ('ADB_SERVER_SOCKET', 'ANDROID_ADB_SERVER_ADDRESS', 'ANDROID_ADB_SERVER_PORT')):
        raise UsbError('请使用本机默认 ADB 服务，已停止连接。')
    try:
        result = subprocess.run([executable, *args], capture_output=True, timeout=10,
                                encoding='utf-8', errors='replace', stdin=subprocess.DEVNULL)
    except subprocess.TimeoutExpired as exc:
        raise UsbError('ADB 超时，请检查数据线、授权和设备状态。') from exc
    except OSError as exc:
        raise UsbError('无法启动 ADB，请检查 Android SDK Platform-Tools。') from exc
    if result.returncode:
        raise UsbError('ADB 操作失败。请确认仅连接一台已授权的 USB 手机，且工具支持端口转发。')
    return result.stdout.strip()


def select_device(adb):
    lines = adb('devices', '-l').strip().splitlines()
    if not lines or lines[0].strip() != 'List of devices attached':
        raise UsbError('无法识别 ADB 设备列表，请检查 Platform-Tools 版本。')
    devices = [line.split() for line in lines[1:] if line.strip()]
    if not devices:
        raise UsbError('未检测到设备。请检查数据线、驱动和 USB 调试。')
    if len(devices) != 1:
        raise UsbError('检测到多台设备。请断开模拟器、无线调试和其他设备后重试。')
    entry = devices[0]
    if len(entry) < 2 or entry[1] != 'device':
        raise UsbError('设备离线或未授权。请在自己的手机上核对电脑并确认 USB 调试。')
    ids = [x.split(':')[1] for x in entry[2:] if re.fullmatch(r'transport_id:[0-9]+', x)]
    if len(ids) != 1 or adb('-d', 'get-serialno') != entry[0]:
        raise UsbError('无法确认唯一的 USB 连接，请检查数据线和 Platform-Tools。')
    return ids[0]


@contextmanager
def companion(port=PORT):
    try:
        server = web.make_server(port, companion=True)
    except OSError as exc:
        raise UsbError('无法独占 8878 端口，请关闭先前的手机服务后重试。') from exc
    with server:
        worker = Thread(target=server.serve_forever, args=(.1,), daemon=True)
        worker.start()
        try:
            if not web.same_instance(server.server_port, companion=True):
                raise UsbError('手机专用服务校验失败，未转发。')
            yield server.server_port
        finally:
            server.shutdown()
            worker.join()


@contextmanager
def reverse(adb, transport):
    command = partial(adb, '-t', transport, 'reverse')

    def destination():
        rows = [line.split() for line in command('--list').splitlines() if line.strip()]
        if any(len(row) < 2 for row in rows):
            raise UsbError('无法确认已有端口映射。')
        return next((row[-1] for row in rows if row[-2] == SOCKET), None)

    if destination() is not None:
        raise UsbError('手机的 8878 已有映射，未覆盖。请先检查原有连接。')
    command('--no-rebind', SOCKET, SOCKET)
    try:
        if destination() != SOCKET:
            raise UsbError('未能确认手机端口映射。')
        yield
    finally:
        current = destination()
        if current == SOCKET:
            command('--remove', SOCKET)
            if destination() is not None:
                raise UsbError('请检查手机的 8878 映射，未能确认断开。')
        elif current is not None:
            raise UsbError('映射已被其他程序更改，未删除。')


def connect(adb):
    device = select_device(adb)
    if input('已识别一台已授权 USB 设备。确认是自己的手机并连接？[y/N] ').strip().lower() != 'y':
        return
    if select_device(adb) != device:
        raise UsbError('连接已变化，请重新确认设备。')
    with companion(), reverse(adb, device):
        print(f'在手机浏览器打开 http://127.0.0.1:{PORT}/ ，核对“我的 → 设备自检 → 手机专用”。')
        print('仅使用规则检索。手机其他应用也可能访问该端口，请勿输入敏感信息。')
        input('导出所需报告后，在这里按回车断开，再拔线。')
    print('已断开，手机专用服务已关闭。')


def main():
    try:
        connect(partial(run_adb, find_adb()))
    except UsbError as exc:
        print(exc)
        print('如连接异常中止，请拔线并检查手机的调试授权。')
        return 1
    except (KeyboardInterrupt, EOFError):
        print('操作已中止。请拔线并检查手机的调试授权。')
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
