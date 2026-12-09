#!/usr/bin/env python3
"""通过 Ego Lite 的已登录标签页导出好会计报销单，同步到飞书「小畅报销单」。

使用宿主配置指定的 Ego Lite 工作区。
飞书同步宿主、凭证文件路径和表标识从宿主配置读取。
"""
import calendar
import datetime
import glob
import importlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import warnings
from pathlib import Path
from urllib.parse import urlencode

from runtime_config import accounting_page, load_chanjet

warnings.filterwarnings('ignore')

HOME = os.path.expanduser('~')
CHANJET = load_chanjet()
FEISHU = CHANJET.get('feishu', {})
ACCOUNTING_PAGE = accounting_page(CHANJET)
ACCOUNTING_PATH = ACCOUNTING_PAGE.removeprefix('https://cloud2.chanjet.com').removesuffix('/index.html')
DL_DIR = os.path.join(HOME, 'Downloads', '表格')
EGO_DRIVER = Path(__file__).with_name('chanjet-ego.mjs')
EGO_RESULT = 'CHANGYUAN_EGO_RESULT '
TOKEN_KEY = 'currentAuthToken_' + ACCOUNTING_PATH.rsplit('/', 1)[-1]
API_BASE = ACCOUNTING_PATH + '/data/grid/ExpenseReimbursementDetailVoucher.detailList'


class Stop(Exception):
    def __init__(self, code=1):
        self.code = code


def log(msg):
    print(msg, flush=True)


def die(msg):
    print('FAIL: ' + msg, file=sys.stderr, flush=True)
    sys.exit(1)


def stop(msg):
    print('FAIL: ' + msg, file=sys.stderr)
    raise Stop()


def ego_space_id():
    """固定的工作区 ID；留空或 0 表示自动：先找其他工作区，没有就新建，用完关闭。"""
    value = str(os.environ.get('CHANJET_EGO_SPACE_ID') or CHANJET.get('egoSpaceId', '')).strip()
    if value in ('', '0'):
        return None
    if not re.fullmatch(r'[0-9]+', value) or int(value) > 2**53 - 1:
        raise RuntimeError('请在宿主配置填写 Ego Lite 工作区 ID（chanjet.egoSpaceId）')
    return int(value)


def run_ego(space_id, action, timeout, **args):
    executable = shutil.which('ego-browser')
    if not executable:
        candidate = os.path.join(HOME, '.local', 'bin', 'ego-browser')
        if not os.access(candidate, os.X_OK):
            raise RuntimeError('找不到 ego-browser，请在 DSH 宿主安装并启动 Ego Lite')
        executable = candidate
    request = dict(spaceId=space_id, action=action, accountingPage=ACCOUNTING_PAGE, **args)
    source = 'const request = ' + json.dumps(request) + ';\n' + EGO_DRIVER.read_text(encoding='utf-8')
    try:
        result = subprocess.run(
            [executable, 'nodejs'], input=source, capture_output=True, text=True, timeout=timeout,
        )
    except subprocess.TimeoutExpired:
        raise RuntimeError('Ego Lite 操作超时，请确认工作区授权及好会计页面状态') from None
    lines = (result.stdout + '\n' + result.stderr).splitlines()
    line = next((line for line in reversed(lines) if line.startswith(EGO_RESULT)), '')
    if result.returncode or not line:
        raise RuntimeError('Ego Lite 没有返回结果，请确认 Ego Lite 正在运行')
    response = json.loads(line.removeprefix(EGO_RESULT))
    if not response['ok']:
        raise RuntimeError(response['error'])
    return response


def merge_workbook(src):
    import openpyxl
    dst = src[:-5] + '-合并列.xlsx'
    wb = openpyxl.load_workbook(src)
    ws = wb[wb.sheetnames[0]]
    hdr = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
    if not ws.merged_cells.ranges and '收款公司' not in hdr:
        print(f'平表模板: {ws.max_column} 列，直接作为合并结果')
        shutil.copyfile(src, dst)
        return dst
    if ws.max_column != 63:
        die(f'未知报销单模板 {ws.max_column} 列，已停止，没有写入飞书')
    merges = [(str(item), item.min_row, item.min_col, item.max_row, item.max_col, ws.cell(item.min_row, item.min_col).value)
              for item in list(ws.merged_cells.ranges)]
    for label, *_ in merges:
        ws.unmerge_cells(label)
    for _, row1, col1, row2, col2, value in merges:
        for row in range(row1, row2 + 1):
            for col in range(col1, col2 + 1):
                ws.cell(row, col).value = value
    hdr = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
    expect = {29: '合同信息', 30: '合同信息', 31: '合同信息', 32: '合同信息', 33: '合同信息', 34: '合同信息',
              58: '合同信息', 59: '合同信息', 60: '合同信息', 61: '合同信息',
              39: '收款公司', 40: '收款公司', 41: '收款公司', 42: '收款公司', 43: '收款公司', 44: '收款公司',
              45: '收款公司', 46: '收款公司', 57: '收款公司', 62: '收款公司',
              47: '付款账号类型', 48: '付款账号类型', 49: '付款账号类型', 50: '付款账号类型', 51: '付款账号类型',
              52: '付款账号类型', 53: '付款账号类型', 54: '付款账号类型', 55: '付款账号类型', 56: '付款账号类型', 63: '付款账号类型',
              26: '往来单位', 27: '采购', 28: '工作联系单类别'}
    bad = {f'C{col}': (hdr[col - 1], name) for col, name in expect.items() if hdr[col - 1] != name}
    if bad:
        die(f'报销单列布局变了，已停止，没有写入飞书: {bad}')
    groups = {'收款公司': [39, 40, 41, 42, 43, 44, 45, 46, 57, 62],
              '付款账号类型': [47, 48, 49, 50, 51, 52, 53, 54, 55, 56, 63],
              '合同信息': [29, 30, 31, 32, 33, 34, 58, 59, 60, 61]}
    for cols in groups.values():
        for row in range(2, ws.max_row + 1):
            values = []
            for col in cols:
                value = ws.cell(row, col).value
                if value not in (None, '') and value not in values:
                    values.append(value)
            for index, col in enumerate(cols):
                ws.cell(row, col).value = '/'.join(map(str, values)) if index == 0 and values else None
    for col in sorted({col for cols in groups.values() for col in cols[1:]}, reverse=True):
        ws.delete_cols(col)
    wb.save(dst)
    print(f'已合并列: {os.path.basename(dst)}')
    return dst


def cell_value(name, value):
    if value is None or value == '':
        return None
    if isinstance(value, datetime.datetime):
        return value.strftime('%Y-%m-%d %H:%M:%S') if value.hour or value.minute or value.second else value.strftime('%Y-%m-%d')
    if isinstance(value, datetime.date):
        return value.strftime('%Y-%m-%d')
    if name == '发票及附件数' and isinstance(value, (int, float)):
        return str(int(value))
    return value


def rows_from(path):
    import openpyxl
    ws = openpyxl.load_workbook(path, data_only=True).worksheets[0]
    headers = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
    rows = []
    for row in range(2, ws.max_row + 1):
        record = {}
        for index, name in enumerate(headers):
            if not name:
                continue
            record[name] = cell_value(name, ws.cell(row, index + 1).value)
        if str(record.get('单据编码') or '').strip():
            rows.append(record)
    return rows


def vendor_map():
    files = sorted(glob.glob(os.path.join(DL_DIR, '往来单位-*.xlsx')), key=os.path.getmtime)
    warning = None
    if not files:
        return {}, '没有供应商档案，银行信息这次不回填'
    age = (time.time() - os.path.getmtime(files[-1])) / 86400
    if age > 7:
        warning = f'供应商档案已 {age:.0f} 天未更新，新供应商银行可能填不上'
    import openpyxl
    ws = openpyxl.load_workbook(files[-1], data_only=True).worksheets[0]
    headers = [ws.cell(1, col).value for col in range(1, ws.max_column + 1)]
    name_col = headers.index('往来单位名称') + 1
    bank_col = headers.index('开户银行') + 1
    account_col = headers.index('银行账号') + 1
    mapped = {}
    for row in range(2, ws.max_row + 1):
        name = ws.cell(row, name_col).value
        if not name:
            continue
        bank = ws.cell(row, bank_col).value
        account = ws.cell(row, account_col).value
        mapped[str(name)] = {
            '收款公司开户银行': None if bank in (None, '#N/A') else str(bank),
            '收款公司银行账号': None if account in (None, '#N/A') else str(account),
        }
    print(f'供应商对照 {len(mapped)} 条，来自 {os.path.basename(files[-1])}')
    return mapped, warning


def epoch(date_text, end=False):
    stamp = datetime.datetime.strptime(date_text, '%Y-%m-%d')
    if end:
        stamp += datetime.timedelta(days=1)
        return calendar.timegm(stamp.timetuple()) - 8 * 3600 - 1
    return calendar.timegm(stamp.timetuple()) - 8 * 3600


def fetch_ids(rows, space_id, target_id):
    dates = sorted(str(row.get('单据日期') or '').split()[0] for row in rows if re.fullmatch(r'\d{4}-\d{2}-\d{2}', str(row.get('单据日期') or '').split()[0]))
    if not dates:
        return {}, 'xlsx 没有单据日期，报销单 ID 这次不回填'
    script = f'''
(async () => {{
  const token = sessionStorage.getItem({json.dumps(TOKEN_KEY)});
  if (!token) return JSON.stringify({{error: 'no token'}});
  const qs = {{pageSize: 500, take: 500, skip: 0, page: 1,
    sort: [{{field: 'sequenceNum', dir: 'asc'}}, {{field: 'masterVoucherId.code', dir: 'asc'}}],
    bindVars: {{V0: {epoch(dates[0])}, V1: {epoch(dates[-1], True)}}},
    criteriaStr: 'masterVoucherId.bizDate >= FROM_UNIXTIME(:V0) AND masterVoucherId.bizDate <= FROM_UNIXTIME(:V1)'}};
  const map = {{}}; let total = null, got = 0;
  for (let page = 1; page <= 20; page++) {{
    qs.page = page; qs.skip = (page - 1) * 500;
    const response = await fetch({json.dumps(API_BASE + "?" + urlencode(CHANJET.get("expenseQuery", {})))}, {{
      method: 'POST',
      headers: {{'Content-Type': 'application/json;charset=UTF-8', 'Authorization': 'Bearer ' + token}},
      body: JSON.stringify(qs)}});
    if (response.status !== 200) return JSON.stringify({{error: 'http ' + response.status}});
    const body = await response.json();
    if (!body.data) return JSON.stringify({{error: 'api'}});
    total = body.total; got += body.data.length;
    for (const row of body.data) {{
      const code = row['masterVoucherId.code'];
      if (code && !(code in map)) map[code] = String(row['masterVoucherId.id']);
    }}
    if (got >= total) break;
  }}
  return JSON.stringify({{total, got, map}});
}})()
'''
    response = run_ego(space_id, 'ids', 130, targetId=target_id, script=script)
    result = json.loads(response['result'])
    if result.get('error'):
        return {}, '报销单 ID 没抓到: ' + result['error']
    print(f"报销单 ID {len(result.get('map') or {})} 条")
    return result.get('map') or {}, None


def credentials():
    try:
        with open(os.path.expanduser(FEISHU.get('expenseCredentialsFile', '')), encoding='utf-8') as config:
            text = config.read()
    except OSError:
        die('找不到宿主配置中的报销单飞书凭证文件')
    app_id = re.search(r'\| 应用 app_id \| `([^`]+)` \|', text)
    app_secret = re.search(r'\| 应用 app_secret \| `([^`]+)` \|', text)
    if not app_id or not app_secret:
        die('报销单飞书凭证不完整')
    return {'app_id': app_id.group(1), 'app_secret': app_secret.group(1)}


REMOTE_SYNC = r'''
import datetime, json, os, re, socket, sys, urllib.error, urllib.request
rows_path, vendor_path, ids_path, cred_path = sys.argv[1:5]
cred = json.load(open(cred_path))
APP, SECRET = cred['app_id'], cred['app_secret']
BASE = cred['base']
TABLE = cred['expenseTable']
APPLY_TABLE = cred['applyTable']

def req(method, url, token=None, body=None):
    # 回读和 batch_update 可以重试；batch_create 重试会重复建行。
    repeatable = method == 'GET' or url.endswith('/batch_update')
    for attempt in range(2):
        request = urllib.request.Request(url, method=method)
        if token:
            request.add_header('Authorization', 'Bearer ' + token)
        data = None
        if body is not None:
            request.add_header('Content-Type', 'application/json')
            data = json.dumps(body).encode()
        try:
            with urllib.request.urlopen(request, data, timeout=60) as response:
                return json.load(response)
        except (urllib.error.URLError, socket.timeout):
            if attempt or not repeatable:
                raise

try:
    token = req('POST', 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
                body={'app_id': APP, 'app_secret': SECRET})['tenant_access_token']
    API = f'https://open.feishu.cn/open-apis/bitable/v1/apps/{BASE}/tables/{TABLE}/records'
    table_fields = {}
    page = None
    while True:
        url = API.removesuffix('/records') + '/fields?page_size=100' + (f'&page_token={page}' if page else '')
        data = req('GET', url, token)
        assert data['code'] == 0, data
        table_fields.update({item['field_name']: item['type'] for item in data['data'].get('items') or []})
        if not data['data'].get('has_more'):
            break
        page = data['data']['page_token']
    required = {'单据编码', '支付状态', '单据状态'}
    if not required <= table_fields.keys():
        raise ValueError('飞书报销单表缺少必需字段：' + '、'.join(sorted(required - table_fields.keys())))

    existing = {}
    page = None
    while True:
        url = API + '?page_size=500' + (f'&page_token={page}' if page else '')
        data = req('GET', url, token)
        assert data['code'] == 0, data
        for item in data['data'].get('items') or []:
            fields = item['fields']
            code = fields.get('单据编码')
            if isinstance(code, str) and code.strip():
                existing[code.strip()] = {
                    'id': item['record_id'], '审核状态': fields.get('审核状态'),
                    '收款公司开户银行': fields.get('收款公司开户银行'),
                    '收款公司银行账号': fields.get('收款公司银行账号'),
                    '申请金额': fields.get('申请金额'), '申请单事由': fields.get('申请单事由'),
                    '报销单ID': fields.get('报销单ID')}
        if not data['data'].get('has_more'):
            break
        page = data['data']['page_token']

    def to_num(value):
        if isinstance(value, str):
            try:
                return float(value)
            except ValueError:
                return value
        return value

    amap = {}
    page = None
    while True:
        url = f'https://open.feishu.cn/open-apis/bitable/v1/apps/{BASE}/tables/{APPLY_TABLE}/records?page_size=500' + (f'&page_token={page}' if page else '')
        data = req('GET', url, token)
        assert data['code'] == 0, data
        for item in data['data'].get('items') or []:
            fields = item['fields']
            code = fields.get('单据编码')
            if isinstance(code, str) and code.strip():
                amap[code.strip()] = {'申请金额': to_num(fields.get('申请金额')), '申请单事由': fields.get('事由')}
        if not data['data'].get('has_more'):
            break
        page = data['data']['page_token']

    vmap = json.load(open(vendor_path))
    idmap = json.load(open(ids_path))
    rows = json.load(open(rows_path))
    unmapped = sorted(set().union(*(row.keys() for row in rows)) - table_fields.keys())
    BANK = ('收款公司开户银行', '收款公司银行账号')
    APPLY = ('申请金额', '申请单事由')

    def bank_fill(row, current):
        if row.get('审核状态') != '审核完成':
            return {}
        payee = str(row.get('收款公司') or '').strip()
        vendor = vmap.get(payee) if payee else None
        return {key: vendor[key] for key in BANK if vendor and vendor.get(key) and not current.get(key)}

    def apply_fill(row, current):
        code = str(row.get('申请单编码') or '').strip()
        found = amap.get(code) if code else None
        return {key: found[key] for key in APPLY if found and found.get(key) is not None and current.get(key) is None}

    def id_fill(code, current):
        found = idmap.get(code)
        return {'报销单ID': str(found)} if found and not current.get('报销单ID') else {}

    to_create, full_upd, limited_upd = [], [], []
    bank_stat = {'filled': 0, 'already_filled': 0, 'no_vendor': [], 'no_bank_info': []}
    apply_stat = {'filled': 0, 'already_filled': 0, 'no_match': []}
    id_stat = {'filled': 0, 'already_filled': 0, 'missing': []}
    for row in rows:
        code = str(row.get('单据编码') or '').strip()
        if not code:
            continue
        current = existing.get(code)
        fill = bank_fill(row, current or {})
        afill = apply_fill(row, current or {})
        ifill = id_fill(code, current or {})
        if row.get('审核状态') == '审核完成' and not fill:
            if current and (current.get(BANK[0]) or current.get(BANK[1])):
                bank_stat['already_filled'] += 1
            else:
                payee = str(row.get('收款公司') or '').strip() or '(空)'
                (bank_stat['no_bank_info'] if payee in vmap else bank_stat['no_vendor']).append(payee)
        acode = str(row.get('申请单编码') or '').strip()
        if acode and not afill:
            if current and current.get(APPLY[0]) is not None:
                apply_stat['already_filled'] += 1
            elif acode not in amap:
                apply_stat['no_match'].append(acode)
        if idmap.get(code):
            if not ifill and current and current.get('报销单ID'):
                id_stat['already_filled'] += 1
        else:
            id_stat['missing'].append(code)
        enrichments = tuple(bool(table_fields.keys() & values.keys()) for values in (fill, afill, ifill))
        if not current:
            to_create.append(({'fields': {**row, **fill, **afill, **ifill}}, enrichments))
        elif current['审核状态'] == '审核完成':
            fields = {key: row[key] for key in ('支付状态', '单据状态')}
            if row.get('支付状态') == '支付完成' and row.get('支付日期'):
                fields['支付日期'] = row['支付日期']
            fields.update(fill); fields.update(afill); fields.update(ifill)
            limited_upd.append(({'record_id': current['id'], 'fields': fields}, enrichments))
        else:
            full_upd.append(({'record_id': current['id'], 'fields': {**row, **fill, **afill, **ifill}}, enrichments))
    for key in ('no_vendor', 'no_bank_info'):
        bank_stat[key] = sorted(set(bank_stat[key]))
    apply_stat['no_match'] = sorted(set(apply_stat['no_match']))
    id_stat['missing'] = sorted(set(id_stat['missing']))
    stats = {'existing_total': len(existing), 'create': 0, 'full_update': 0,
             'limited_update': 0, 'limited_with_paydate': 0, 'unmapped_fields': unmapped,
             'bank': bank_stat, 'apply': apply_stat, 'expense_id': id_stat, 'errors': []}
    china_time = datetime.timezone(datetime.timedelta(hours=8))

    def encode_records(records):
        encoded = []
        for record, enrichments in records:
            values = {}
            for key, value in record['fields'].items():
                if key not in table_fields:
                    continue
                if table_fields[key] == 5 and isinstance(value, str):
                    try:
                        stamp = datetime.datetime.fromisoformat(value)
                    except ValueError:
                        raise ValueError(f'飞书日期字段格式无效：{key}') from None
                    if stamp.tzinfo is None:
                        stamp = stamp.replace(tzinfo=china_time)
                    value = int(stamp.timestamp() * 1000)
                values[key] = value
            encoded.append(({**record, 'fields': values}, enrichments))
        return encoded

    to_create, full_upd, limited_upd = map(encode_records, (to_create, full_upd, limited_upd))
    codes = {str(row.get('单据编码') or '').strip() for row in rows if str(row.get('单据编码') or '').strip()}
    dates = sorted(str(row['单据日期']).replace('-', '') for row in rows if row.get('单据日期'))
    assert dates, 'xlsx 无单据日期，删除判定失效'
    start, end = dates[0], dates[-1]
    def code_date(code):
        matched = re.match(r'^BX-(\d{8})-', code)
        return matched.group(1) if matched else None
    in_range, unparsable = [], []
    for code in existing:
        found = code_date(code)
        if found and start <= found <= end:
            in_range.append(code)
        elif not found:
            unparsable.append(code)
    retained = [code for code in in_range if code not in codes]
    threshold = max(5, len(in_range) // 10)
    delete_stat = {'deleted': [], 'candidates': len(retained), 'in_range': len(in_range), 'threshold': threshold,
                   'out_of_range_kept': len(existing) - len(in_range) - len(unparsable), 'unparsable_kept': unparsable}
    stats['delete'] = delete_stat

    def batch(url, records, tag):
        for offset in range(0, len(records), 500):
            chunk = records[offset:offset + 500]
            data = req('POST', url, token, {'records': [record for record, _ in chunk]})
            if data['code'] != 0:
                stats['errors'].append({tag: {'code': data['code']}})
                continue
            stats[tag] += len(chunk)
            for record, (bank, apply, expense_id) in chunk:
                bank_stat['filled'] += bank
                apply_stat['filled'] += apply
                id_stat['filled'] += expense_id
                if tag == 'limited_update' and '支付日期' in record['fields']:
                    stats['limited_with_paydate'] += 1
    if to_create:
        batch(API + '/batch_create', to_create, 'create')
    if full_upd:
        batch(API + '/batch_update', full_upd, 'full_update')
    if limited_upd:
        batch(API + '/batch_update', limited_upd, 'limited_update')

    total = None
    items = []
    page = None
    while True:
        url = API + '?page_size=500' + (f'&page_token={page}' if page else '')
        data = req('GET', url, token)
        assert data['code'] == 0, data
        total = data['data']['total']
        items += data['data'].get('items') or []
        if not data['data'].get('has_more'):
            break
        page = data['data']['page_token']
    table = {}
    for item in items:
        code = item['fields'].get('单据编码')
        if isinstance(code, str) and code.strip():
            table[code.strip()] = item['fields']
    residual = []
    for code in table:
        if code in codes:
            continue
        matched = re.match(r'^BX-(\d{8})-', code)
        if matched and start <= matched.group(1) <= end:
            residual.append(code)
    expected = stats['existing_total'] + stats['create'] - len(delete_stat['deleted'])
    coded = len(table)
    status_mismatches = sum(
        any(table[code].get(field) != row.get(field) for field in ('支付状态', '单据状态'))
        for row in rows if (code := str(row.get('单据编码') or '').strip()) in table
    )
    missing = len(codes - table.keys())
    stats['verify'] = {'coded': coded, 'api_total': total, 'expected': expected, 'residual': residual,
                       'missing': missing, 'status_mismatches': status_mismatches, 'xlsx_codes': len(codes)}
    if coded != expected or residual or missing or status_mismatches:
        stats['errors'].append({'verify': stats['verify']})
    print(json.dumps(stats, ensure_ascii=False))
finally:
    for path in (rows_path, vendor_path, ids_path, cred_path):
        if path.startswith('/tmp/'):
            try:
                os.remove(path)
            except OSError:
                pass
'''


def sync_feishu(rows, vendors, ids):
    host = FEISHU.get('sshHost', '')
    tables = {name: FEISHU.get(name, '') for name in ('base', 'expenseTable', 'applyTable')}
    if not re.fullmatch(r'[A-Za-z0-9][A-Za-z0-9._@-]*', host) or not all(
            re.fullmatch(r'[A-Za-z0-9_-]+', value) for value in tables.values()):
        stop('请在宿主配置中填写报销单飞书表和 SSH 主机')
    cred = {**credentials(), **tables}
    folder = tempfile.mkdtemp(prefix='chanjet-expense-')
    stamp = str(time.time_ns())
    names = {
        'rows': f'chanjet-expense-rows-{stamp}.json',
        'vendor': f'chanjet-expense-vendor-{stamp}.json',
        'ids': f'chanjet-expense-ids-{stamp}.json',
        'cred': f'chanjet-expense-cred-{stamp}.json',
    }
    paths = {key: os.path.join(folder, name) for key, name in names.items()}
    json.dump(rows, open(paths['rows'], 'w'), ensure_ascii=False)
    json.dump(vendors, open(paths['vendor'], 'w'), ensure_ascii=False)
    json.dump(ids, open(paths['ids'], 'w'), ensure_ascii=False)
    with open(paths['cred'], 'w') as cred_file:
        json.dump(cred, cred_file)
    os.chmod(paths['cred'], 0o600)
    try:
        copied = subprocess.run(['scp', '-q', *paths.values(), f'{host}:/tmp/'], capture_output=True, text=True, timeout=60)
        if copied.returncode != 0:
            stop('上传到飞书同步宿主失败: ' + (copied.stderr or copied.stdout).strip()[:200])
        remote = ['/tmp/' + names[key] for key in ('rows', 'vendor', 'ids', 'cred')]
        result = subprocess.run(
            ['ssh', '-o', 'BatchMode=yes', host, 'python3', '-s', '-', *remote],
            input=REMOTE_SYNC, capture_output=True, text=True, timeout=180)
        if result.returncode != 0:
            # traceback 最后一行才是真正的异常，前面都是调用栈。
            lines = [line.strip() for line in (result.stderr or result.stdout).splitlines() if line.strip()]
            stop('飞书同步失败: ' + (lines[-1] if lines else '没有输出')[:300])
        match = re.search(r'\{.*\}\s*$', result.stdout, re.S)
        if not match:
            stop('飞书同步没有返回结果: ' + result.stdout.strip()[:300])
        return json.loads(match.group(0))
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def main():
    mode = sys.argv[1] if len(sys.argv) > 1 else 'sync'
    try:
        run_once(mode)
    except Stop as error:
        sys.exit(error.code)
    except RuntimeError as error:
        die(str(error))


def run_once(mode):
    space_id = ego_space_id()
    if mode == 'check':
        run_ego(space_id, 'check', 100)
        log('已连接 Ego Lite 中的好会计报销单列表')
        print(json.dumps({'ok': True, 'mode': 'check'}, ensure_ascii=False))
        return

    try:
        importlib.import_module('openpyxl')
    except ImportError:
        raise RuntimeError('报销单同步需要 openpyxl，请设置 CHANJET_PYTHON 指向已安装该依赖的 Python') from None

    os.makedirs(DL_DIR, exist_ok=True)
    downloaded = os.path.join(DL_DIR, f'单据列表-ego-{time.time_ns()}.xlsx')
    download_only = mode == 'download'
    result = run_ego(space_id, 'export', 220, destination=downloaded, keepControl=not download_only)
    try:
        if not os.path.isfile(downloaded) or not os.path.getsize(downloaded):
            die('Ego Lite 未保存报销单 Excel 文件')
        log('已下载 ' + os.path.basename(downloaded))
        merged = merge_workbook(downloaded)
        rows = rows_from(merged)
        log(f'有效单据 {len(rows)} 行')
        if download_only:
            print(json.dumps({'ok': True, 'mode': 'download', 'file': merged, 'rows': len(rows)}, ensure_ascii=False))
            return
        ids, id_warning = fetch_ids(rows, result.get('spaceId', space_id), result['targetId'])
    finally:
        if not download_only:
            try:
                run_ego(result.get('spaceId', space_id), 'release', 15, keep=result.get('keep', []))
            except RuntimeError as error:
                log(f'WARNING: {error}')

    vendors, vendor_warning = vendor_map()
    warnings_out = [item for item in (vendor_warning, id_warning) if item]
    for item in warnings_out:
        log(f'WARNING: {item}')
    stats = sync_feishu(rows, vendors, ids)
    print(json.dumps({
        'ok': not stats.get('errors'),
        'file': merged,
        'rows': len(rows),
        'warnings': warnings_out,
        'sync': stats,
    }, ensure_ascii=False))
    if stats.get('errors'):
        raise Stop()


if __name__ == '__main__':
    main()
