import json
import os
import re


def load_chanjet():
    path = os.environ.get('CHANGYUAN_SYNC_CONFIG')
    if not path:
        return {}
    with open(os.path.expanduser(path), encoding='utf-8') as config:
        return json.load(config).get('chanjet', {})


def accounting_page(config):
    page = config.get('accountingPage', '')
    if not re.fullmatch(r'https://cloud2\.chanjet\.com/accounting/[A-Za-z0-9_-]+/[A-Za-z0-9_-]+/index\.html', page):
        raise ValueError('请在宿主配置中填写好会计账套首页')
    return page
