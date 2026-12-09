import ast
import contextlib
import datetime
import io
import json
import os
from pathlib import Path
import re
import sys
import tempfile
import unittest
from unittest.mock import patch
import urllib.error
import urllib.request


SCRIPT = Path(__file__).resolve().parents[1] / 'packages/changyuan-sync/lib/chanjet-expense-sync.py'


def remote_sync_program():
    tree = ast.parse(SCRIPT.read_text(encoding='utf-8'), filename=str(SCRIPT))
    source = next(
        ast.literal_eval(node.value) for node in tree.body
        if isinstance(node, ast.Assign)
        and any(isinstance(target, ast.Name) and target.id == 'REMOTE_SYNC' for target in node.targets)
    )
    return compile(source, str(SCRIPT), 'exec')


class FeishuFixture:
    types = {
        '单据编码': 1, '单据日期': 1, '审核状态': 3, '单据状态': 3,
        '支付状态': 3, '支付日期': 5, '报销单ID': 1,
        '收款公司': 1, '收款公司开户银行': 1, '收款公司银行账号': 1,
    }

    def __init__(self, existing, failures=None, keep_stale_payment=False):
        self.records = {record_id: fields.copy() for record_id, fields in existing.items()}
        self.failures = failures or {}
        self.keep_stale_payment = keep_stale_payment
        self.writes = {}

    def request(self, request, data=None, timeout=None):
        path = request.full_url.split('?', 1)[0]
        body = json.loads(data) if data else None
        result = {'code': 0}
        if path.endswith('/auth/v3/tenant_access_token/internal') and request.method == 'POST':
            result['tenant_access_token'] = 'test-token'
        elif path.endswith('/expense/fields') and request.method == 'GET':
            result['data'] = {'items': [
                {'field_name': name, 'type': kind} for name, kind in self.types.items()
            ]}
        elif path.endswith('/apply/records') and request.method == 'GET':
            result['data'] = {'items': []}
        elif path.endswith('/expense/records') and request.method == 'GET':
            result['data'] = {'total': len(self.records), 'items': [
                {'record_id': record_id, 'fields': fields} for record_id, fields in self.records.items()
            ]}
        elif request.method == 'POST' and path.endswith(('/batch_create', '/batch_update', '/batch_delete')):
            result = self.write_batch(path.rsplit('/', 1)[-1], body['records'])
        else:
            raise AssertionError(f'Unexpected request: {request.method} {path}')
        return io.BytesIO(json.dumps(result).encode())

    def write_batch(self, method, records):
        if method == 'batch_create':
            stage = 'create'
        elif method == 'batch_delete':
            stage = 'delete'
        else:
            stage = 'full_update' if '单据编码' in records[0]['fields'] else 'limited_update'
        self.writes[stage] = records
        if stage in self.failures:
            return {'code': self.failures[stage]}
        if stage == 'delete':
            for record_id in records:
                del self.records[record_id]
        else:
            for record in records:
                fields = record['fields'].copy()
                if not fields.keys() <= self.types.keys():
                    raise AssertionError('The write contained an unknown Feishu field')
                record_id = record.get('record_id', 'new-' + str(len(self.records)))
                if self.keep_stale_payment and stage == 'limited_update':
                    fields.pop('支付状态', None)
                self.records.setdefault(record_id, {}).update(fields)
        return {'code': 0}


class ExpenseSyncTest(unittest.TestCase):
    def setUp(self):
        self.rows = [
            {'单据编码': f'BX-20260102-{i:03d}', '单据日期': '2026-01-02',
             '审核状态': '审核完成', '单据状态': '有效', '支付状态': '支付完成',
             '支付日期': date, '收款公司': '测试供应商', '本币税额合计': 8.5}
            for i, date in enumerate(('2026-01-02', '2026-01-02 09:30:00', '2026-01-02T08:00:00+08:00'), 1)
        ]
        self.existing = {
            'pending': {'单据编码': self.rows[1]['单据编码'], '审核状态': '未审核', '支付状态': '未支付'},
            'reviewed': {'单据编码': self.rows[2]['单据编码'], '审核状态': '审核完成', '支付状态': '未支付'},
        }

    def run_sync(self, feishu, handler=None):
        inputs = {
            'rows': self.rows,
            'vendors': {'测试供应商': {'收款公司开户银行': '测试银行', '收款公司银行账号': 'fixture-account'}},
            'ids': {row['单据编码']: f'fixture-{idx}' for idx, row in enumerate(self.rows)},
            'credentials': {'app_id': 'fixture-app', 'app_secret': 'fixture-only',
                            'base': 'fixture-base', 'expenseTable': 'expense', 'applyTable': 'apply'},
        }
        with tempfile.TemporaryDirectory() as folder:
            paths = []
            for key, value in inputs.items():
                path = Path(folder) / f'{key}.json'
                path.write_text(json.dumps(value), encoding='utf-8')
                paths.append(str(path))
            output = io.StringIO()
            with patch.object(sys, 'argv', ['expense-sync', *paths]), \
                 patch.object(urllib.request, 'urlopen', handler or feishu.request), \
                 contextlib.redirect_stdout(output):
                exec(remote_sync_program(), {})
            return json.loads(output.getvalue())

    def test_omits_unmapped_columns_and_converts_date_fields(self):
        feishu = FeishuFixture(self.existing)
        stats = self.run_sync(feishu)
        create = feishu.writes['create'][0]['fields']
        full = feishu.writes['full_update'][0]['fields']
        limited = feishu.writes['limited_update'][0]['fields']
        utc = datetime.timezone.utc
        self.assertEqual(create['支付日期'], int(datetime.datetime(2026, 1, 1, 16, tzinfo=utc).timestamp() * 1000))
        self.assertEqual(full['支付日期'], int(datetime.datetime(2026, 1, 2, 1, 30, tzinfo=utc).timestamp() * 1000))
        self.assertEqual(limited['支付日期'], int(datetime.datetime(2026, 1, 2, tzinfo=utc).timestamp() * 1000))
        self.assertEqual(create['单据日期'], '2026-01-02')
        self.assertNotIn('本币税额合计', create)
        self.assertEqual(stats['unmapped_fields'], ['本币税额合计'])
        self.assertEqual([stats[k] for k in ('create', 'full_update', 'limited_update', 'limited_with_paydate')], [1, 1, 1, 1])
        self.assertEqual(stats['expense_id']['filled'], 3)
        self.assertEqual(stats['errors'], [])

    def test_rejected_batches_are_not_counted_as_writes(self):
        extra_code = 'BX-20260102-099'
        self.existing['extra'] = {'单据编码': extra_code}
        feishu = FeishuFixture(self.existing, failures={'create': 1254045, 'limited_update': 1254064})
        stats = self.run_sync(feishu)
        self.assertEqual([stats[k] for k in ('create', 'full_update', 'limited_update', 'limited_with_paydate')], [0, 1, 0, 0])
        self.assertNotIn('delete', feishu.writes)
        self.assertEqual(stats['delete']['deleted'], [])
        self.assertEqual(stats['delete']['candidates'], 1)
        self.assertEqual(stats['expense_id']['filled'], 1)
        self.assertEqual(stats['bank']['filled'], 1)
        self.assertIn({'create': {'code': 1254045}}, stats['errors'])
        self.assertIn({'limited_update': {'code': 1254064}}, stats['errors'])
        self.assertNotIn({'delete': {'code': 1254302}}, stats['errors'])
        self.assertEqual(stats['verify']['missing'], 1)
        self.assertEqual(stats['verify']['status_mismatches'], 1)
        self.assertEqual(stats['verify']['residual'], [extra_code])

    def test_accepted_status_update_with_stale_readback_fails_verification(self):
        feishu = FeishuFixture(self.existing, keep_stale_payment=True)
        stats = self.run_sync(feishu)
        self.assertEqual(stats['limited_update'], 1)
        self.assertEqual(stats['verify']['missing'], 0)
        self.assertEqual(stats['verify']['status_mismatches'], 1)
        self.assertIn({'verify': stats['verify']}, stats['errors'])

    def test_invalid_date_stops_before_any_record_write(self):
        self.rows[2]['支付日期'] = '日期无效'
        feishu = FeishuFixture(self.existing)
        with self.assertRaisesRegex(ValueError, '飞书日期字段格式无效：支付日期'):
            self.run_sync(feishu)
        self.assertEqual(feishu.writes, {})

    def test_readback_retries_once_after_a_network_error(self):
        feishu = FeishuFixture(self.existing)
        readbacks = []

        def flaky(request, data=None, timeout=None):
            if request.method == 'GET' and request.full_url.split('?', 1)[0].endswith('/expense/records'):
                readbacks.append(request)
                if len(readbacks) == 2:
                    raise urllib.error.URLError('timed out')
            return feishu.request(request, data, timeout)

        stats = self.run_sync(feishu, flaky)
        self.assertEqual(len(readbacks), 3)
        self.assertEqual(stats['create'], 1)
        self.assertEqual(stats['verify']['coded'], 3)
        self.assertEqual(stats['errors'], [])

    def test_batch_create_is_not_retried(self):
        feishu = FeishuFixture(self.existing)
        creates = []

        def flaky(request, data=None, timeout=None):
            if request.method == 'POST' and request.full_url.endswith('/batch_create'):
                creates.append(request)
                raise urllib.error.URLError('timed out')
            return feishu.request(request, data, timeout)

        with self.assertRaises(urllib.error.URLError):
            self.run_sync(feishu, flaky)
        self.assertEqual(len(creates), 1)


def ego_space_id_function():
    tree = ast.parse(SCRIPT.read_text(encoding='utf-8'), filename=str(SCRIPT))
    source = next(
        node for node in tree.body
        if isinstance(node, ast.FunctionDef) and node.name == 'ego_space_id'
    )
    namespace = {'os': os, 're': re}
    exec(compile(ast.Module(body=[source], type_ignores=[]), str(SCRIPT), 'exec'), namespace)
    return namespace['ego_space_id'], namespace


class EgoSpaceIdTest(unittest.TestCase):
    def resolve(self, env, config=''):
        function, namespace = ego_space_id_function()
        namespace['CHANJET'] = {'egoSpaceId': config}
        with patch.dict(os.environ, {'CHANJET_EGO_SPACE_ID': env}):
            return function()

    def test_blank_or_zero_means_find_or_create_a_space(self):
        self.assertIsNone(self.resolve('', ''))
        self.assertIsNone(self.resolve('0'))
        self.assertIsNone(self.resolve(' 0 ', '7'))

    def test_positive_id_pins_the_space(self):
        self.assertEqual(self.resolve('5'), 5)
        self.assertEqual(self.resolve('', '12'), 12)

    def test_other_values_are_rejected(self):
        for value in ('abc', '-1', '1.5', '99999999999999999'):
            with self.subTest(value=value), self.assertRaisesRegex(RuntimeError, 'Ego Lite 工作区 ID'):
                self.resolve(value)


if __name__ == '__main__':
    unittest.main()
