#!/usr/bin/env python3
"""用无头 Chrome 导出好会计报销单，并同步到飞书「小畅报销单」。

使用已正常登录好会计的独立 Chrome profile。
飞书同步宿主、凭证文件路径和表标识从宿主配置读取。
"""
import base64
import calendar
import datetime
import glob
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
import time
import warnings
from urllib.parse import urlencode

from runtime_config import accounting_page, load_chanjet

warnings.filterwarnings('ignore')

HOME = os.path.expanduser('~')
CHANJET = load_chanjet()
FEISHU = CHANJET.get('feishu', {})
ACCOUNTING_PAGE = accounting_page(CHANJET)
ACCOUNTING_PATH = ACCOUNTING_PAGE.removeprefix('https://cloud2.chanjet.com').removesuffix('/index.html')
DL_DIR = os.path.join(HOME, 'Downloads', '表格')
CHROME = '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'
SESSION = 'hoevo-chanjet-expense'
BROWSER_PROFILE = os.path.expanduser(os.environ.get(
    'CHANJET_BROWSER_PROFILE', '~/.dsh/chanjet-browser'))
LIST_URL = (
    ACCOUNTING_PAGE
    +
    '#/expenseReimbursementVoucher-history-detail?pageId=expenseReimbursementVoucher-history-detail'
    '&pageParams=%7B%22routeId%22%3A%22expenseReimbursementVoucher-history-detail%22%2C%22path%22%3A'
    '%22expenseReimbursementVoucher-history-detail%22%2C%22tabLabel%22%3A%22%E6%8A%A5%E9%94%80%E5%8D%95'
    '%E5%88%97%E8%A1%A8%22%2C%22originalName%22%3A%22%E6%8A%A5%E9%94%80%E5%8D%95%E5%88%97%E8%A1%A8%22'
    '%2C%22menuNodeId%22%3A11919%2C%22menuInfo%22%3A%7B%22publishSourceType%22%3A%22%22%2C%22userDefine%22'
    '%3Afalse%2C%22routeParams%22%3A%7B%7D%7D%2C%22traceRoute%22%3Atrue%2C%22routeParams%22%3A%7B%7D%7D'
    '&tabId=expenseReimbursementVoucher-history-detail&_k=7l34qs'
)
TOKEN_KEY = 'currentAuthToken_' + ACCOUNTING_PATH.rsplit('/', 1)[-1]
API_BASE = ACCOUNTING_PATH + '/data/grid/ExpenseReimbursementDetailVoucher.detailList'
CHROME_EPOCH = 11644473600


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


def agent_browser():
    for cand in (os.path.expanduser('~/.bun/bin/agent-browser'), '/opt/homebrew/bin/agent-browser'):
        if os.path.isfile(cand):
            return cand
    found = shutil.which('agent-browser')
    if found:
        return found
    die('找不到 agent-browser，无法启动无头浏览器')


def ab(*args, stdin=None, timeout=60):
    prefix = [agent_browser(), '--session', SESSION]
    if args and args[0] == 'open':
        prefix += ['--profile', BROWSER_PROFILE, '--executable-path', CHROME,
                   '--download-path', DL_DIR, '--headed', 'false']
    return subprocess.run([*prefix, *args], input=stdin, capture_output=True, text=True, timeout=timeout)


def close_browser():
    try:
        ab('close', timeout=8)
    except (OSError, subprocess.TimeoutExpired):
        pass


def command_text(result):
    lines = [line.strip() for line in ((result.stdout or '') + '\n' + (result.stderr or '')).splitlines()]
    lines = [line for line in lines if line and not line.startswith('⚠') and not line.startswith('✓')]
    return '\n'.join(lines).strip()


def parse_eval_text(text):
    try:
        parsed = json.loads(text)
    except json.JSONDecodeError:
        return None
    if isinstance(parsed, str):
        try:
            parsed = json.loads(parsed)
        except json.JSONDecodeError:
            return None
    return parsed if isinstance(parsed, (dict, list)) else None


def eval_json(script, timeout=60, soft=False):
    encoded = base64.b64encode(script.encode()).decode()
    try:
        result = ab('eval', '-b', encoded, timeout=timeout)
    except subprocess.TimeoutExpired:
        if soft:
            return {'_read_error': '页面脚本超时'}
        die('无头页面脚本超时')
    text = command_text(result)
    parsed = parse_eval_text(text.splitlines()[-1] if text else '')
    if result.returncode != 0 or parsed is None:
        if soft:
            return {'_read_error': text[:180] or '页面脚本没有返回'}
        die('无头页面脚本失败: ' + text[:300])
    return parsed


def page_state():
    parsed = eval_json(soft=True, timeout=25, script=r'''
(() => {
  try {
    const text = document.body ? String(document.body.innerText || '') : '';
    let detail = false;
    for (const el of document.querySelectorAll('label,span')) {
      if ((el.innerText || '').trim() !== '显示明细') continue;
      const label = el.closest('label');
      const input = el.querySelector('input') || (label && label.querySelector('input'));
      detail = !!(input && input.checked);
      break;
    }
    return JSON.stringify({
      title: document.title || '',
      href: String(location.href || '').slice(0, 220),
      login: /登录|密码|扫码/.test(text.slice(0, 800)),
      export: text.indexOf('导出') >= 0,
      bx: text.indexOf('BX-') >= 0,
      list: text.indexOf('报销单列表') >= 0,
      detail: detail
    });
  } catch (error) {
    return JSON.stringify({error: String(error && error.message || error)});
  }
})()
''')
    if parsed and not parsed.get('_read_error'):
        parsed['via'] = '页面脚本'
        return parsed
    script_error = (parsed or {}).get('_read_error') or '页面脚本没有返回'
    try:
        title = ab('get', 'title', timeout=15)
        url = ab('get', 'url', timeout=15)
        body = ab('get', 'text', 'body', timeout=25)
    except subprocess.TimeoutExpired:
        return {'error': '读取页面超时', 'via': '标题和正文', 'script_error': script_error}
    text = command_text(body)
    if title.returncode != 0 and url.returncode != 0 and not text:
        raw = command_text(title) or command_text(url) or command_text(body)
        return {'error': raw[:180] or '没有读到页面', 'via': '标题和正文', 'script_error': script_error}
    return {
        'title': command_text(title).strip('"'),
        'href': command_text(url)[:220],
        'login': bool(re.search(r'登录|密码|扫码', text[:800])),
        'export': '导出' in text,
        'bx': 'BX-' in text,
        'list': '报销单列表' in text,
        'detail': False,
        'via': '标题和正文',
        'script_error': script_error,
    }


def list_ready(state):
    return bool(state.get('bx') and state.get('export') and (state.get('list') or '好会计' in str(state.get('title') or '')))


def describe_state(state):
    if state.get('error') and not state.get('title'):
        extra = state.get('script_error')
        return '没有读到页面：' + str(state.get('error'))[:120] + (('；脚本：' + str(extra)[:80]) if extra else '')
    flags = []
    if state.get('list'):
        flags.append('有报销单列表')
    if state.get('export'):
        flags.append('有导出')
    if state.get('bx'):
        flags.append('有单据号')
    if state.get('login'):
        flags.append('像登录页')
    if state.get('detail'):
        flags.append('显示明细开着')
    line = '标题「' + str(state.get('title') or '无标题') + '」，' + ('、'.join(flags) or '列表还没出来')
    href = str(state.get('href') or '')
    if href:
        line += '，' + href[:90]
    if state.get('via'):
        line += '，读取方式 ' + str(state.get('via'))
    if state.get('script_error'):
        line += '，脚本：' + str(state.get('script_error'))[:80]
    return line


def wait_for_list():
    state = {}
    reopened = False
    for attempt in range(20):
        time.sleep(2)
        try:
            state = page_state() or {}
        except SystemExit:
            raise
        except Exception as error:
            state = {'error': str(error)[:180]}
        log(f'第 {attempt + 1} 次读取：{describe_state(state)}')
        if list_ready(state):
            return state
        if state.get('login') and 'chanjet.com/accounting' not in str(state.get('href')):
            log('页面停在 ' + str(state.get('href') or '')[:160])
            die('独立 Chrome profile 尚未登录好会计。请按插件安装说明完成登录后重试')
        if not reopened and 'closed' in str(state.get('error') or '') + str(state.get('script_error') or ''):
            reopened = True
            log('无头页面已关闭，正在重新打开报销单列表')
            ab('open', LIST_URL, timeout=90)
    detail = state.get('error') or describe_state(state)
    die('没有读到报销单列表。' + str(detail)[:220])


def uncheck_detail():
    eval_json(r'''
(() => {
  const lab = [...document.querySelectorAll('label,span')].find(el => (el.innerText || '').trim() === '显示明细');
  const input = lab && (lab.querySelector('input') || (lab.closest('label') && lab.closest('label').querySelector('input')));
  if (input && input.checked) input.click();
  return JSON.stringify({ok: true});
})()
''')


def click_export_and_download():
    clicked = ab('find', 'role', 'button', 'click', '--name', '导出', timeout=30)
    if clicked.returncode != 0:
        clicked = ab('find', 'text', '导出', 'click', '--exact', timeout=30)
    if clicked.returncode != 0:
        die('无头浏览器点击「导出」失败: ' + (clicked.stderr or clicked.stdout).strip()[:200])
    for _ in range(30):
        time.sleep(2)
        state = eval_json(r'''
JSON.stringify({ready: (document.body.innerText || '').includes('鼠标右击链接')})
''', soft=True) or {}
        if state.get('ready'):
            break
    else:
        die('60 秒内未出现「导出成功」下载链接')
    marked = eval_json(r'''
(() => {
  const link = [...document.querySelectorAll('a,button,span')].find(el => (el.innerText || '').includes('鼠标右击链接'));
  if (!link) return JSON.stringify({ok: false});
  link.id = 'chanjet-expense-download';
  return JSON.stringify({ok: true});
})()
''')
    if not marked.get('ok'):
        die('导出成功了，但没有拿到下载链接')
    dest = os.path.join(DL_DIR, time.strftime('单据列表-headless-%Y%m%d-%H%M%S.xlsx'))
    saved = ab('download', '#chanjet-expense-download', dest, timeout=60)
    if saved.returncode != 0:
        die('无头浏览器下载失败: ' + (saved.stderr or saved.stdout).strip()[:200])
    for _ in range(15):
        if os.path.isfile(dest) and os.path.getsize(dest) > 0 and not os.path.exists(dest + '.crdownload'):
            return dest
        time.sleep(1)
    die('下载命令已执行，但没有看到 ' + os.path.basename(dest))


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


def fetch_ids(rows):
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
    result = eval_json(script, timeout=120)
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
import json, os, re, sys, urllib.request
rows_path, vendor_path, ids_path, cred_path = sys.argv[1:5]
cred = json.load(open(cred_path))
APP, SECRET = cred['app_id'], cred['app_secret']
BASE = cred['base']
TABLE = cred['expenseTable']
APPLY_TABLE = cred['applyTable']

def req(method, url, token=None, body=None):
    request = urllib.request.Request(url, method=method)
    if token:
        request.add_header('Authorization', 'Bearer ' + token)
    data = None
    if body is not None:
        request.add_header('Content-Type', 'application/json')
        data = json.dumps(body).encode()
    with urllib.request.urlopen(request, data, timeout=60) as response:
        return json.load(response)

try:
    token = req('POST', 'https://open.feishu.cn/open-apis/auth/v3/tenant_access_token/internal',
                body={'app_id': APP, 'app_secret': SECRET})['tenant_access_token']
    API = f'https://open.feishu.cn/open-apis/bitable/v1/apps/{BASE}/tables/{TABLE}/records'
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
    paydate = 0
    for row in rows:
        code = str(row.get('单据编码') or '').strip()
        if not code:
            continue
        current = existing.get(code)
        fill = bank_fill(row, current or {})
        afill = apply_fill(row, current or {})
        ifill = id_fill(code, current or {})
        if row.get('审核状态') == '审核完成':
            if fill:
                bank_stat['filled'] += 1
            elif current and (current.get(BANK[0]) or current.get(BANK[1])):
                bank_stat['already_filled'] += 1
            else:
                payee = str(row.get('收款公司') or '').strip() or '(空)'
                (bank_stat['no_bank_info'] if payee in vmap else bank_stat['no_vendor']).append(payee)
        acode = str(row.get('申请单编码') or '').strip()
        if acode:
            if afill:
                apply_stat['filled'] += 1
            elif current and current.get(APPLY[0]) is not None:
                apply_stat['already_filled'] += 1
            elif acode not in amap:
                apply_stat['no_match'].append(acode)
        if idmap.get(code):
            if ifill:
                id_stat['filled'] += 1
            elif current and current.get('报销单ID'):
                id_stat['already_filled'] += 1
        else:
            id_stat['missing'].append(code)
        if not current:
            to_create.append({'fields': {**row, **fill, **afill, **ifill}})
        elif current['审核状态'] == '审核完成':
            fields = {key: row[key] for key in ('支付状态', '单据状态')}
            if row.get('支付状态') == '支付完成' and row.get('支付日期'):
                fields['支付日期'] = row['支付日期']
                paydate += 1
            fields.update(fill); fields.update(afill); fields.update(ifill)
            limited_upd.append({'record_id': current['id'], 'fields': fields})
        else:
            full_upd.append({'record_id': current['id'], 'fields': {**row, **fill, **afill, **ifill}})
    for key in ('no_vendor', 'no_bank_info'):
        bank_stat[key] = sorted(set(bank_stat[key]))
    apply_stat['no_match'] = sorted(set(apply_stat['no_match']))
    id_stat['missing'] = sorted(set(id_stat['missing']))
    stats = {'existing_total': len(existing), 'create': len(to_create), 'full_update': len(full_upd),
             'limited_update': len(limited_upd), 'limited_with_paydate': paydate,
             'bank': bank_stat, 'apply': apply_stat, 'expense_id': id_stat, 'errors': []}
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
    to_delete = [code for code in in_range if code not in codes]
    threshold = max(5, len(in_range) // 10)
    delete_stat = {'deleted': [], 'candidates': len(to_delete), 'in_range': len(in_range), 'threshold': threshold,
                   'out_of_range_kept': len(existing) - len(in_range) - len(unparsable), 'unparsable_kept': unparsable}
    if len(to_delete) > threshold:
        stats['errors'].append({'delete_blocked': {'candidates': to_delete, **delete_stat}})
    else:
        ids = [existing[code]['id'] for code in to_delete]
        for offset in range(0, len(ids), 500):
            data = req('POST', API + '/batch_delete', token, {'records': ids[offset:offset + 500]})
            if data['code'] != 0:
                stats['errors'].append({'delete': data})
        delete_stat['deleted'] = to_delete
    stats['delete'] = delete_stat

    def batch(url, records, tag):
        for offset in range(0, len(records), 500):
            data = req('POST', url, token, {'records': records[offset:offset + 500]})
            if data['code'] != 0:
                stats['errors'].append({tag: data})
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
    stats['verify'] = {'coded': coded, 'api_total': total, 'expected': expected, 'residual': residual, 'xlsx_codes': len(codes)}
    if coded != expected or residual:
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
            stop('飞书同步失败: ' + (result.stderr or result.stdout).strip()[:400])
        match = re.search(r'\{.*\}\s*$', result.stdout, re.S)
        if not match:
            stop('飞书同步没有返回结果: ' + result.stdout.strip()[:300])
        return json.loads(match.group(0))
    finally:
        shutil.rmtree(folder, ignore_errors=True)


def open_headless():
    close_browser()
    log('正在用无头 Chrome 打开报销单列表')
    opened = ab('open', LIST_URL, timeout=90)
    if opened.returncode != 0:
        die('无头 Chrome 没有打开报销单列表: ' + (opened.stderr or opened.stdout).strip()[:200])
    log('报销单页面已导航：' + command_text(opened).splitlines()[-1][:140])
    ab('set', 'viewport', '1440', '900', timeout=20)
    return wait_for_list()


def main():
    check_only = len(sys.argv) > 1 and sys.argv[1] == 'check'
    os.makedirs(DL_DIR, exist_ok=True)
    if not os.path.isfile(CHROME):
        die('找不到 Google Chrome，无法启动无头浏览器')
    if not os.path.isdir(BROWSER_PROFILE):
        die('未找到好会计浏览器 profile。请按插件安装说明完成登录。')
    for attempt in range(2):
        try:
            run_once(check_only)
            return
        except Stop as error:
            sys.exit(error.code)
        except SystemExit as error:
            if error.code in (0, None) or attempt == 1:
                raise
            print('无头浏览器中断，正在重试')
            close_browser()


def run_once(check_only):
    try:
        state = open_headless()
        print('无头报销单列表已打开，标题「好会计」')
        if check_only:
            print(json.dumps({'ok': True, 'mode': 'check', 'title': state.get('title')}, ensure_ascii=False))
            return
        download_only = len(sys.argv) > 1 and sys.argv[1] == 'download'
        if state.get('detail'):
            uncheck_detail()
            print('已取消「显示明细」')
            time.sleep(2)
        downloaded = click_export_and_download()
        print('已下载 ' + os.path.basename(downloaded))
        merged = merge_workbook(downloaded)
        rows = rows_from(merged)
        print(f'有效单据 {len(rows)} 行')
        if download_only:
            print(json.dumps({'ok': True, 'mode': 'download', 'file': merged, 'rows': len(rows)}, ensure_ascii=False))
            return
        vendors, vendor_warning = vendor_map()
        ids, id_warning = fetch_ids(rows)
        warnings_out = [item for item in (vendor_warning, id_warning) if item]
        for item in warnings_out:
            print('WARNING: ' + item)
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
    finally:
        close_browser()


if __name__ == '__main__':
    main()
