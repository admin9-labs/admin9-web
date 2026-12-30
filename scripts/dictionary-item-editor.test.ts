import assert from 'node:assert/strict';
import test, { after, before } from 'node:test';
import type { ViteDevServer } from 'vite';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import { Message } from '@arco-design/web-vue';
import createVueTestServer from './vue-test-server';

let vite: ViteDevServer;
before(async () => {
  vite = await createVueTestServer();
});
after(() => vite.close());

async function createEditor(mock: typeof test.mock) {
  const { default: modal } = await vite.ssrLoadModule('/src/views/system/dictionaries/components/EditDictItemModal.vue');
  const { adminApi } = await vite.ssrLoadModule('/src/api/client.ts');
  mock.method(Message, 'success', () => undefined);

  // Run the real editor setup in a Vue context without rendering the modal portal.
  let editor: ReturnType<typeof modal.setup>;
  const app = createSSRApp({
    setup() {
      editor = modal.setup({ typeId: 7 }, { emit: () => undefined, expose: () => undefined });
      return () => null;
    },
  });
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  await renderToString(app);
  return { editor, adminApi };
}

test('dictionary edits read detail, preserve untouched metadata and ignore superseded loads', async (t) => {
  const { editor, adminApi } = await createEditor(t.mock);
  const patch = t.mock.method(adminApi, 'patch', async () => ({}));
  const late = Promise.withResolvers<unknown>();
  const deep = JSON.parse(`${'['.repeat(510)}1${']'.repeat(510)}`);
  const row = { id: 2, name: 'Current', code: 'current', sort: 1, is_active: true, meta: null };
  const get = t.mock.method(adminApi, 'get', async (url: string) => {
    if (url === '/dictionary-items/1') return late.promise;
    if (url === '/dictionary-items/2') return { data: { ...row, meta: deep } };
    throw new Error('Detail unavailable');
  });
  const save = () => editor.onSave(() => undefined);
  const pending = editor.onEdit({ ...row, id: 1 });
  await save();
  assert.equal(patch.mock.callCount(), 0);
  await editor.onEdit(row);
  assert.equal(get.mock.calls[1].arguments[0], '/dictionary-items/2');
  late.resolve({ data: { ...row, id: 1, name: 'Late' } });
  await pending;
  assert.equal(editor.formData.name, 'Current');
  assert.equal(JSON.stringify(JSON.parse(editor.formData.meta)), JSON.stringify(deep));
  editor.formData.name = 'Renamed';
  await save();
  assert.equal(patch.mock.calls[0].arguments[0], '/dictionary-items/2');
  assert.equal(patch.mock.calls[0].arguments[1].name, 'Renamed');
  assert.equal(Object.hasOwn(patch.mock.calls[0].arguments[1], 'meta'), false);
  const checkReplacement = async (value: string) => {
    await editor.onEdit(row);
    editor.formData.meta = value;
    await save();
    assert.deepEqual(patch.mock.calls.at(-1).arguments[1].meta, value ? JSON.parse(value) : null);
  };
  await checkReplacement('');
  await checkReplacement('{}');
  await checkReplacement('[]');
  await checkReplacement('{"0":"zero","1":"one"}');
  await editor.onEdit({ ...row, id: 3 });
  await save();
  assert.equal(patch.mock.callCount(), 5);
});

test('dictionary metadata rejects unsafe numbers on write but leaves unchanged legacy metadata alone', async (t) => {
  const { editor, adminApi } = await createEditor(t.mock);
  const record = { id: 3, name: 'Legacy', code: 'legacy', meta: { id: Number.MAX_SAFE_INTEGER + 1 } };
  t.mock.method(adminApi, 'get', async () => ({ data: record }));
  const patch = t.mock.method(adminApi, 'patch', async () => ({}));
  const post = t.mock.method(adminApi, 'post', async () => ({}));
  const validate = () => {
    const callback = t.mock.fn();
    editor.formRules.meta[0].validator(editor.formData.meta, callback);
    return callback.mock.calls[0].arguments[0];
  };
  const save = () => editor.onSave(() => undefined);
  await editor.onEdit(record);
  assert.equal(editor.hasUnsafeOriginalMeta.value, true);
  assert.equal(validate(), undefined);
  await save();
  assert.equal(Object.hasOwn(patch.mock.calls[0].arguments[1], 'meta'), false);
  editor.formData.meta = '{"ids":[9007199254740993]}';
  assert.ok(validate());
  await save();
  assert.equal(patch.mock.callCount(), 1);
  editor.onCreate();
  assert.equal(editor.hasUnsafeOriginalMeta.value, false);
  editor.formData.meta = '[{"n":1e400}]';
  assert.ok(validate());
  await save();
  assert.equal(post.mock.callCount(), 0);
  editor.formData.meta = '[9007199254740991, -9007199254740991, 1.5, "9007199254740993"]';
  assert.equal(validate(), undefined);
  await save();
  assert.deepEqual(post.mock.calls[0].arguments[1].meta, JSON.parse(editor.formData.meta));
});

test('dictionary saving locks before validation and releases the lock on failure or success', async (t) => {
  const { editor, adminApi } = await createEditor(t.mock);
  const post = t.mock.method(adminApi, 'post', async () => ({}));
  editor.onCreate();
  const validate = t.mock.fn(async () => undefined);
  editor.formRef.value = { validate };
  const save = () => editor.onSave(() => undefined);
  const first = save();
  const second = save();
  const cancellable = editor.onBeforeCancel();
  await Promise.all([first, second]);
  assert.equal(post.mock.callCount(), 1);
  assert.equal(validate.mock.callCount(), 1);
  assert.equal(cancellable, false);
  assert.equal(editor.onBeforeCancel(), true);
  editor.formRef.value = { validate: async () => ({ name: 'required' }) };
  await save();
  assert.equal(post.mock.callCount(), 1);
  assert.equal(editor.onBeforeCancel(), true);
});
