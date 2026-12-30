import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import createVueTestServer from './vue-test-server';
import { adminApi } from '../src/api/client';
import { isCurrentEditorRequest } from '../src/utils/async-editor';
import buildRoleWritePayload, { saveUserRolesIfChanged } from '../src/utils/role';

test('an old detail response cannot commit after another target opens', () => {
  const oldRequest = { generation: 1, target: 10 };
  const newRequest = { generation: 2, target: 20 };

  assert.equal(isCurrentEditorRequest(2, 20, oldRequest), false);
  assert.equal(isCurrentEditorRequest(2, 20, newRequest), true);
  assert.equal(isCurrentEditorRequest(3, undefined, newRequest), false);
});

test('role writes omit permissions when the catalog is not authorized', () => {
  assert.deepEqual(buildRoleWritePayload('support'), { name: 'support' });
  assert.equal(Object.hasOwn(buildRoleWritePayload('support'), 'permission_ids'), false);
});

test('role writes include selected permissions when the catalog is authorized', () => {
  assert.deepEqual(buildRoleWritePayload('support', [7, 12]), {
    name: 'support',
    permission_ids: [7, 12],
  });
  assert.deepEqual(buildRoleWritePayload('support', []), { name: 'support', permission_ids: [] });
});

test('renaming a role preserves its grants and an intentional clear replaces them', () => {
  const existing = new Set([7, 12]);
  assert.deepEqual(buildRoleWritePayload('renamed', [12, 7], existing), { name: 'renamed' });
  assert.deepEqual(buildRoleWritePayload('renamed', [], existing), { name: 'renamed', permission_ids: [] });
});

test('confirming an unchanged administrator role set does not overwrite concurrent assignments', async (t) => {
  const put = t.mock.method(adminApi, 'put', async () => assert.fail('Unchanged roles must not be replaced'));
  const original = new Set([3, 5]);
  assert.equal(await saveUserRolesIfChanged(18, original, [3, 5]), false);
  assert.equal(await saveUserRolesIfChanged(18, original, [5, 3]), false);
  assert.equal(await saveUserRolesIfChanged(18, new Set(), []), false);
  assert.equal(put.mock.callCount(), 0);
});

test('administrator role changes send the full integer ID list including an explicit clear', async (t) => {
  const put = t.mock.method(adminApi, 'put', async () => ({ data: { id: 18, roles: [] } }));
  const original = new Set([3, 5]);
  assert.equal(await saveUserRolesIfChanged(18, original, [3, 7]), true);
  await saveUserRolesIfChanged(18, original, [3, 5, 7]);
  await saveUserRolesIfChanged(18, original, [3]);
  await saveUserRolesIfChanged(18, original, []);
  assert.deepEqual(
    put.mock.calls.map((call) => call.arguments),
    [
      ['/users/18/roles', { role_ids: [3, 7] }],
      ['/users/18/roles', { role_ids: [3, 5, 7] }],
      ['/users/18/roles', { role_ids: [3] }],
      ['/users/18/roles', { role_ids: [] }],
    ]
  );
});

test('an administrator edit locks during validation and sends only changed profile fields', async (t) => {
  const session = { generation: 'editor', token: 'local' };
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify(session) },
  });
  const vite = await createVueTestServer();
  t.after(() => vite.close());
  const { default: modal } = await vite.ssrLoadModule('/src/views/system/users/components/EditUserModal.vue');
  const { adminApi: client } = await vite.ssrLoadModule('/src/api/client.ts');
  const emit = t.mock.fn();
  t.mock.method(Message, 'success', () => undefined);
  let editor: ReturnType<typeof modal.setup>;
  const app = createSSRApp({
    setup() {
      editor = modal.setup({}, { emit, expose: () => undefined });
      return () => null;
    },
  });
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  await renderToString(app);
  const user = { name: 'Original', email: 'original@example.test' };
  t.mock.method(client, 'get', async () => ({ data: user }));
  const response = Promise.withResolvers<unknown>();
  const patch = t.mock.method(client, 'patch', () => response.promise);
  const save = () => editor.onSave(() => undefined);
  await editor.onEdit(7);
  editor.formData.email = 'changed@example.test';
  const pending = Promise.all([save(), save()]);
  await Promise.resolve();
  assert.equal(patch.mock.callCount(), 1);
  assert.equal(editor.onBeforeCancel(), false);
  assert.deepEqual(patch.mock.calls[0].arguments, ['/users/7', { email: 'changed@example.test' }]);
  response.resolve({ data: { ...user, email: 'changed@example.test' } });
  await pending;
  assert.equal(editor.onBeforeCancel(), true);
  assert.deepEqual(emit.mock.calls[0].arguments, [
    'success',
    { userId: 7, authenticationInvalidated: true, requestSession: session },
  ]);

  await editor.onEdit(7);
  editor.formData.name = 'Renamed';
  patch.mock.mockImplementationOnce(async () => {
    throw new Error('Unavailable');
  });
  await save();
  assert.deepEqual(patch.mock.calls[1].arguments, ['/users/7', { name: 'Renamed' }]);
  assert.equal(editor.onBeforeCancel(), true);
  assert.equal(emit.mock.callCount(), 1);
});
