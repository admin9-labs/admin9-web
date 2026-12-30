import assert from 'node:assert/strict';
import test from 'node:test';
import { adminApi } from '../src/api/client';
import {
  createSystemConfig,
  deleteSystemConfig,
  querySystemConfigDetail,
  querySystemConfigList,
  serializeSystemConfigValue,
  serializeSystemConfigPayload,
  updateSystemConfig,
} from '../src/api/system/config';

test('system config writes serialize typed values and preserve null', () => {
  assert.equal(serializeSystemConfigValue('example', 'text'), 'example');
  assert.equal(serializeSystemConfigValue(0, 'integer'), '0');
  assert.equal(serializeSystemConfigValue(false, 'boolean'), 'false');
  assert.equal(serializeSystemConfigValue(null, 'boolean'), null);
  assert.equal(serializeSystemConfigValue({ count: 0 }, 'json'), '{"count":0}');
  assert.equal(serializeSystemConfigValue([], 'json'), '[]');
});

test('system configs use direct resources and PATCH omits unrelated settings', async (t) => {
  const data = { name: 'Example', key: 'example', type: 'boolean', value: false, config_group: 'general' } as const;
  const record = { ...data, id: 7 };
  const post = t.mock.method(adminApi, 'post', async () => ({ data: record }));
  const get = t.mock.method(adminApi, 'get', async () => ({ data: record }));
  t.mock.method(adminApi, 'put', async () => assert.fail('Resource updates must use PATCH'));
  const patch = t.mock.method(adminApi, 'patch', async () => ({ data: { ...record, sort: 1 } }));
  const remove = t.mock.method(adminApi, 'delete', async () => ({ data: {} }));

  assert.equal((await createSystemConfig(data)).data.id, 7);
  assert.deepEqual(post.mock.calls[0].arguments, ['/system-configs', { ...data, value: 'false' }]);
  assert.equal((await querySystemConfigDetail(7)).data.value, false);
  assert.deepEqual(get.mock.calls[0].arguments, ['/system-configs/7']);
  const params = { keyword: 'example', is_public: false, is_active: true, page: 1, page_size: 10 };
  await querySystemConfigList(params);
  assert.deepEqual(get.mock.calls[1].arguments, ['/system-configs', { params }]);
  assert.equal((await updateSystemConfig(7, { sort: 1 })).data.sort, 1);
  await updateSystemConfig(7, { type: 'json', value: { items: [] } });
  await updateSystemConfig(7, { value: null });
  assert.deepEqual(
    patch.mock.calls.map((call) => call.arguments),
    [
      ['/system-configs/7', { sort: 1 }],
      ['/system-configs/7', { type: 'json', value: '{"items":[]}' }],
      ['/system-configs/7', { value: null }],
    ]
  );
  await deleteSystemConfig(7);
  assert.deepEqual(remove.mock.calls[0].arguments, ['/system-configs/7']);
});

test('JSON scalar strings round-trip with an explicit type and ambiguous writes are rejected', () => {
  assert.deepEqual(serializeSystemConfigPayload({ type: 'json', value: 'true' }), { type: 'json', value: '"true"' });
  assert.deepEqual(serializeSystemConfigPayload({ type: 'string', value: 'true' }), { type: 'string', value: 'true' });
  // @ts-expect-error A caller supplying a value must specify how it should be encoded.
  assert.throws(() => serializeSystemConfigPayload({ value: 'true' }), /type/);
  // @ts-expect-error Untyped objects would be stored as plain strings on create.
  assert.throws(() => serializeSystemConfigPayload({ name: 'Object', key: 'obj', value: {} }), /type/);
});

test('config writes reject mismatched values before sending a request', (t) => {
  const post = t.mock.method(adminApi, 'post', async () => undefined);
  const patch = t.mock.method(adminApi, 'patch', async () => undefined);
  // @ts-expect-error Objects are not valid scalar configuration values.
  assert.throws(() => createSystemConfig({ name: 'Example', key: 'example', type: 'string', value: {} }), TypeError);
  // @ts-expect-error Arrays cannot be coerced to a comma-separated text setting.
  assert.throws(() => updateSystemConfig(7, { type: 'text', value: [1, 2] }), TypeError);
  // @ts-expect-error The scalar serializer also enforces the selected type.
  assert.throws(() => serializeSystemConfigValue([1], 'integer'), TypeError);
  // @ts-expect-error A boolean configuration cannot contain an object.
  assert.throws(() => updateSystemConfig(7, { type: 'boolean', value: {} }), TypeError);
  [1.5, NaN, Infinity, '01', '1e3', '', '3.5'].forEach((value) => {
    assert.throws(() => updateSystemConfig(7, { type: 'integer', value }), TypeError);
  });
  assert.throws(() => updateSystemConfig(7, { type: 'boolean', value: 'falsey' }), TypeError);
  assert.throws(() => updateSystemConfig(7, { type: 'json', value: { n: NaN } }), TypeError);
  assert.throws(() => updateSystemConfig(7, { type: 'json', value: [undefined] }), TypeError);
  assert.equal(post.mock.callCount(), 0);
  assert.equal(patch.mock.callCount(), 0);
});

test('config writes accept integer and boolean forms supported by Laravel', () => {
  assert.equal(serializeSystemConfigValue('-42', 'integer'), '-42');
  assert.equal(serializeSystemConfigValue('+7', 'integer'), '+7');
  assert.equal(serializeSystemConfigValue('NO', 'boolean'), 'NO');
  assert.equal(serializeSystemConfigValue(0, 'boolean'), '0');
  assert.equal(serializeSystemConfigValue('on', 'boolean'), 'on');
  assert.equal(serializeSystemConfigValue({ nested: [null, false, 'true', 0] }, 'json'), '{"nested":[null,false,"true",0]}');
});

test('integer strings and nested JSON integers obey the safe round-trip range', () => {
  [Number.MIN_SAFE_INTEGER, Number.MAX_SAFE_INTEGER].forEach((limit) => {
    assert.equal(serializeSystemConfigValue(String(limit), 'integer'), String(limit));
    assert.equal(serializeSystemConfigValue(limit, 'integer'), String(limit));
    assert.equal(serializeSystemConfigValue([limit, 1.5], 'json'), JSON.stringify([limit, 1.5]));
    const outside = limit + Math.sign(limit);
    assert.throws(() => serializeSystemConfigValue(String(outside), 'integer'), TypeError);
    assert.throws(() => serializeSystemConfigValue(outside, 'integer'), TypeError);
    assert.throws(() => serializeSystemConfigValue(outside, 'json'), TypeError);
    assert.throws(() => serializeSystemConfigValue({ nested: [outside] }, 'json'), TypeError);
  });
  assert.throws(() => serializeSystemConfigValue('9007199254740993', 'integer'), TypeError);
  assert.equal(serializeSystemConfigValue('9007199254740993', 'json'), '"9007199254740993"');
});
