import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import createVueTestServer from './vue-test-server';

test('a menu mutation supersedes stale lists and a navigation retry does not resubmit the mutation', async (t) => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify({ generation: 'test', token: 'test-token' }) },
  });
  const vite = await createVueTestServer();
  t.after(() => vite.close());
  const { default: page } = await vite.ssrLoadModule('/src/views/system/menus/index.vue');
  const { default: drawer } = await vite.ssrLoadModule('/src/views/system/menus/components/EditMenuModal.vue');
  const { adminApi } = await vite.ssrLoadModule('/src/api/client.ts');
  const store = await vite.ssrLoadModule('/src/store/index.ts');
  let menus: ReturnType<typeof page.setup>;
  let editor: ReturnType<typeof drawer.setup>;
  let refreshed: Promise<unknown> | undefined;
  t.mock.method(Message, 'success', () => undefined);
  const app = createSSRApp({
    setup() {
      menus = page.setup({}, { expose: () => undefined });
      editor = drawer.setup(
        {},
        {
          expose: () => undefined,
          emit: (_event: string, bindingsChanged: boolean) => {
            refreshed = menus.handleMenuMutationSuccess(bindingsChanged);
          },
        }
      );
      return () => null;
    },
  });
  app.use(store.default);
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  await renderToString(app);
  const appStore = store.useAppStore();
  const late = Promise.withResolvers<unknown>();
  const row = { id: 1, parent_id: null, code: 'system', type: 'directory' };
  const get = t.mock.method(adminApi, 'get', async (url: string) => {
    if (url === '/menus/tree') throw new Error('Unavailable');
    return { data: [{ ...row, name: 'Updated' }] };
  });
  get.mock.mockImplementationOnce(() => late.promise);
  const initialLoad = menus.fetchData();
  appStore.serverMenu = [{ name: 'previous' }];
  const write = Promise.withResolvers<void>();
  const patch = t.mock.method(adminApi, 'patch', () => write.promise);
  editor.onEdit({ ...row, name: 'Old', permissions: [{ id: 1 }] }, [], false);
  editor.formData.name = 'Updated';
  editor.canEditPermissionBinding.value = true;
  editor.formData.permission_ids = [];
  const done = t.mock.fn();
  const saving = editor.onSave(done);
  await editor.onSave(() => undefined);
  assert.equal(patch.mock.callCount(), 1);
  assert.equal(editor.onBeforeCancel(), false);
  assert.deepEqual(patch.mock.calls[0].arguments[1].permission_ids, []);
  write.resolve();
  await saving;
  assert.ok(refreshed);
  await refreshed;
  assert.equal(done.mock.calls[0].arguments[0], true);
  assert.equal(editor.onBeforeCancel(), true);
  assert.deepEqual(appStore.serverMenu, []);
  assert.equal(appStore.serverMenuStatus, 'error');
  assert.equal(get.mock.calls[0].arguments[1].signal.aborted, true);
  late.resolve({ data: [{ ...row, name: 'Outdated' }] });
  await initialLoad;
  assert.equal(menus.tableData.value[0].name, 'Updated');
  assert.equal(menus.loading.value, false);
  get.mock.mockImplementation(async () => ({ data: [] }));
  await menus.refreshMenus();
  assert.equal(appStore.serverMenuStatus, 'ready');
  assert.equal(patch.mock.callCount(), 1);
  assert.deepEqual(
    get.mock.calls.map((call: { arguments: unknown[] }) => call.arguments[0]),
    ['/menus', '/menus', '/menus/tree', '/menus', '/menus/tree']
  );
});
