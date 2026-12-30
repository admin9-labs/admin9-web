import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import createVueTestServer from './vue-test-server';

test('select all and clear all only change permissions in the visible catalog', async (t) => {
  const vite = await createVueTestServer();
  t.after(() => vite.close());
  t.mock.method(Message, 'success', () => undefined);
  const { adminApi } = await vite.ssrLoadModule('/src/api/client.ts');
  const { default: drawer } = await vite.ssrLoadModule('/src/views/system/roles/components/EditRoleDrawer.vue');
  let role: ReturnType<typeof drawer.setup>;
  const app = createSSRApp({
    setup() {
      role = drawer.setup({}, { emit: () => undefined, expose: () => undefined });
      return () => null;
    },
  });
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  await renderToString(app);

  const record = { id: 3, name: 'staff', permissions: [{ id: 1 }] };
  const catalog = [{ id: 1 }, { id: 2 }];
  const detail = { ...record, permissions: [...record.permissions, { id: 9 }] };
  t.mock.method(adminApi, 'get', async () => ({ data: detail }));
  const patch = t.mock.method(adminApi, 'patch', async () => undefined);
  await role.onEdit(record, catalog);
  role.handleSelectAllChange(true);
  assert.deepEqual(new Set(role.formData.permission_ids), new Set([1, 2, 9]));
  role.handleSelectAllChange(false);
  await role.onSave(() => undefined);
  assert.deepEqual(patch.mock.calls[0].arguments[1].permission_ids, [9]);

  await role.onEdit(record, detail.permissions);
  role.handleSelectAllChange(false);
  await role.onSave(() => undefined);
  assert.deepEqual(patch.mock.calls[1].arguments[1].permission_ids, []);
});

test('role assignment and editing can cancel reads but lock until their write settles', async (t) => {
  const vite = await createVueTestServer();
  t.after(() => vite.close());
  t.mock.method(Message, 'success', () => undefined);
  const { adminApi } = await vite.ssrLoadModule('/src/api/client.ts');
  const { default: modal } = await vite.ssrLoadModule('/src/views/system/users/components/AssignRolesModal.vue');
  const { default: drawer } = await vite.ssrLoadModule('/src/views/system/roles/components/EditRoleDrawer.vue');
  const emit = t.mock.fn();
  const context = { emit, expose: () => undefined };
  let assignment: ReturnType<typeof modal.setup>;
  let role: ReturnType<typeof drawer.setup>;
  const app = createSSRApp({
    setup() {
      assignment = modal.setup({}, context);
      role = drawer.setup({}, context);
      return () => null;
    },
  });
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  await renderToString(app);

  const detail = Promise.withResolvers<void>();
  const record = { id: 3, name: 'staff', permissions: [] };
  t.mock.method(adminApi, 'get', async (url: string) => {
    await detail.promise;
    if (url === '/roles') return { data: [record] };
    return { data: url === '/roles/3' ? record : { roles: [record] } };
  });
  const loading = Promise.all([assignment.onEdit(7, true), role.onEdit(record, [])]);
  assert.equal(assignment.onBeforeCancel(), true);
  assert.equal(role.onBeforeCancel(), true);
  detail.resolve();
  await loading;

  const write = Promise.withResolvers<void>();
  const put = t.mock.method(adminApi, 'put', () => write.promise);
  const patch = t.mock.method(adminApi, 'patch', () => write.promise);
  const unchanged = t.mock.fn();
  await assignment.onSave(unchanged);
  assert.equal(put.mock.callCount(), 0);
  assert.equal(emit.mock.callCount(), 0);
  assert.deepEqual(unchanged.mock.calls[0].arguments, [true]);
  assignment.formData.role_ids = [];
  role.formData.name = 'renamed';
  const done = t.mock.fn();
  const saving = Promise.all([assignment.onSave(done), role.onSave(done)]);
  await Promise.all([assignment.onSave(() => undefined), role.onSave(() => undefined)]);
  assert.equal(assignment.onBeforeCancel(), false);
  assert.equal(role.onBeforeCancel(), false);
  assert.equal(put.mock.callCount(), 1);
  assert.equal(patch.mock.callCount(), 1);
  assert.equal(emit.mock.callCount(), 0);
  write.resolve();
  await saving;
  assert.equal(assignment.onBeforeCancel(), true);
  assert.equal(role.onBeforeCancel(), true);
  assert.equal(done.mock.callCount(), 2);
  assert.equal(emit.mock.callCount(), 2);
  assert.ok(emit.mock.calls.some(({ arguments: args }) => args[0] === 'success' && args[1] === 7));

  const rejected = t.mock.fn();
  put.mock.mockImplementationOnce(async () => {
    throw new Error('Unavailable');
  });
  patch.mock.mockImplementationOnce(async () => {
    throw new Error('Unavailable');
  });
  await Promise.all([assignment.onSave(rejected), role.onSave(rejected)]);
  assert.deepEqual(
    rejected.mock.calls.map((call) => call.arguments),
    [[false], [false]]
  );
  assert.equal(assignment.onBeforeCancel(), true);
  assert.equal(role.onBeforeCancel(), true);
  assert.equal(emit.mock.callCount(), 2);
});
