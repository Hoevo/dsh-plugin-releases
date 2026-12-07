#!/usr/bin/env python3
"""导出畅捷通好会计申请单列表。只复用固定 session，不新开第二组标签。"""
import glob
import json
import os
import sys
import time
import urllib.request

from runtime_config import accounting_page, load_chanjet

DAEMON = 'http://127.0.0.1:10086'
GROUP = '畅捷通申请单导出'
DL_DIR = os.path.expanduser('~/Downloads/表格')
SESSION = 'chanjet-apply-export'
PAGE = accounting_page(load_chanjet())
URL = (
    PAGE
    + '#/hkj-reimburse-apply-custom-history?pageId=hkj-reimburse-apply-custom-history'
    + '&pageParams=%7B%22refresh%22%3A0%2C%22routeId%22%3A%22hkj-reimburse-apply-custom-history%22%2C%22path%22%3A%22hkj-reimburse-apply-custom-history%22%2C%22tabLabel%22%3A%22%E7%94%B3%E8%AF%B7%E5%8D%95%E5%88%97%E8%A1%A8%22%2C%22originalName%22%3A%22%E7%94%B3%E8%AF%B7%E5%8D%95%E5%88%97%E8%A1%A8%22%2C%22menuNodeId%22%3A13161%2C%22menuInfo%22%3A%7B%22publishSourceType%22%3A%22%22%2C%22userDefine%22%3Afalse%2C%22routeParams%22%3A%7B%7D%7D%2C%22traceRoute%22%3Afalse%2C%22routeParams%22%3A%7B%7D%2C%22activeFromTab%22%3Atrue%2C%22jumpPageOptions%22%3A%7B%7D%7D'
    + '&tabId=hkj-reimburse-apply-custom-history&_k=skb8n3'
)


def cmd(action, args):
    body = json.dumps({'action': action, 'args': args, 'session': SESSION}).encode()
    request = urllib.request.Request(DAEMON + '/command', data=body, headers={'Content-Type': 'application/json'})
    with urllib.request.urlopen(request, timeout=60) as response:
        return json.load(response)


def walk(nodes):
    for node in nodes:
        if isinstance(node, list):
            yield from walk(node)
        elif isinstance(node, dict):
            yield node
            yield from walk(node.get('children', []))


def snapshot():
    data = cmd('snapshot', {})
    if not data.get('ok'):
        raise RuntimeError(str(data.get('error', data)))
    return list(walk(data['data']['tree'])), data['data'].get('title', '')


def die(message):
    print('FAIL: ' + message, file=sys.stderr)
    sys.exit(1)


def open_or_reuse_tab():
    found = cmd('find_tab', {'url': PAGE, 'active': False})
    if found.get('ok'):
        return
    listed = cmd('list_tabs', {})
    tabs = (listed.get('data') or {}).get('tabs') or []
    if tabs:
        current = (tabs[0].get('url') or '').split('#')[0]
        picked = cmd('find_tab', {'url': current, 'active': False})
        if not picked.get('ok'):
            die(f'固定 session 已有标签但无法选中，不新开: {picked}')
        before = picked.get('data', {}).get('tabId')
        nav = cmd('navigate', {'url': URL})
        after = (nav.get('data') or {}).get('tabId')
        if not nav.get('ok') or after != before:
            die(f'原地打开失败（不得新开标签）: before={before} nav={nav}')
        return
    nav = cmd('navigate', {'url': URL, 'newTab': True, 'group_title': GROUP})
    if not nav.get('ok'):
        die(f'navigate 失败: {nav}')


def main():
    baseline = set(glob.glob(os.path.join(DL_DIR, '单据列表*.xlsx')))
    open_or_reuse_tab()
    nodes = []
    for _ in range(15):
        time.sleep(2)
        try:
            nodes, title = snapshot()
        except RuntimeError as error:
            print(f'等待页面渲染（{error}）')
            continue
        ready = title == '好会计' and any('BQ-' in str(node.get('name', '')) for node in nodes)
        if ready and any(node.get('role') == 'button' and node.get('name') == '导出' for node in nodes):
            break
    button = next((node['ref'] for node in nodes if node.get('role') == 'button' and node.get('name') == '导出'), None)
    if not button:
        die('30 秒内没有出现「导出」按钮（未登录或页面改版）')
    if not cmd('click', {'selector': button}).get('ok'):
        die('点击「导出」失败')
    link = None
    for _ in range(30):
        time.sleep(2)
        try:
            nodes, _title = snapshot()
        except RuntimeError:
            continue
        link = next((node['ref'] for node in nodes if node.get('role') == 'link' and '鼠标右击链接' in str(node.get('name', ''))), None)
        if link:
            break
    if not link:
        die('60 秒内没有出现「导出成功」下载链接')
    if not cmd('click', {'selector': link}).get('ok'):
        die('点击下载链接失败')
    for _ in range(30):
        time.sleep(2)
        fresh = [
            path for path in glob.glob(os.path.join(DL_DIR, '单据列表-*.xlsx'))
            if path not in baseline and not path.endswith('合并列.xlsx') and not glob.glob(path + '*.crdownload')
        ]
        if fresh and os.path.exists(fresh[0]):
            print(json.dumps({'file': fresh[0], 'session': SESSION}, ensure_ascii=False))
            return
    die('60 秒内没有检测到新下载的申请单 xlsx')


if __name__ == '__main__':
    main()
