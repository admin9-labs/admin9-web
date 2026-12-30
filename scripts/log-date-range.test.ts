import assert from 'node:assert/strict';
import test from 'node:test';
import { adminApi } from '../src/api/client';
import { queryActivityLogList, queryLoginLogList, toDateRange } from '../src/api/system/log';

test('clearing either log date filter omits the date range from the query', () => {
  assert.deepEqual(toDateRange(['2026-01-01', '2026-01-02']), ['2026-01-01', '2026-01-02']);
  assert.equal(toDateRange(undefined), undefined);
  assert.equal(toDateRange([]), undefined);
});

test('log filters serialize both UTC dates and retain the failed-login value', async (t) => {
  const get = t.mock.method(adminApi, 'get', async () => ({ data: [] }));
  const range = toDateRange(['2026-11-12', '2026-11-13']);
  await queryActivityLogList({ created_at: range, causer_id: 800 });
  await queryLoginLogList({ created_at: range, successful: false });
  await queryLoginLogList({ created_at: undefined, successful: undefined });
  const requests = get.mock.calls.map(({ arguments: [url, config] }) => {
    const endpoint = new URL(adminApi.getUri({ ...config, url }), 'http://localhost');
    return [url, endpoint.searchParams.getAll('created_at[]'), endpoint.searchParams.get('successful')];
  });
  assert.deepEqual(requests, [
    ['/activity-logs', range, null],
    ['/login-logs', range, '0'],
    ['/login-logs', [], null],
  ]);
});
