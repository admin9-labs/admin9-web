import assert from 'node:assert/strict';
import test from 'node:test';
import { createSSRApp } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import createVueTestServer from './vue-test-server';

test('only the submitting password dialog receives validation errors', async (t) => {
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: () => JSON.stringify({ generation: 'profile', token: 'fixture' }) },
  });
  const vite = await createVueTestServer();
  t.after(() => vite.close());
  const { default: page } = await vite.ssrLoadModule('/src/views/user/info/index.vue');
  const { adminApi } = await vite.ssrLoadModule('/src/api/client.ts');
  const { ApiError } = await vite.ssrLoadModule('/src/utils/api-error.ts');
  const { routerKey } = await import('vue-router');
  let profile: ReturnType<typeof page.setup>;
  const app = createSSRApp({
    setup() {
      profile = page.setup({}, { expose: () => undefined });
      return () => null;
    },
  });
  app.use((await vite.ssrLoadModule('/src/store/index.ts')).default);
  app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
  app.provide(routerKey, {});
  await renderToString(app);

  const first = Promise.withResolvers<void>();
  const second = Promise.withResolvers<void>();
  const put = t.mock.method(adminApi, 'put', () => second.promise);
  put.mock.mockImplementationOnce(() => first.promise);
  const error = new ApiError('Invalid password', { status: 422, errors: { current_password: ['Incorrect'] } });
  const setFields = t.mock.fn();
  const done = t.mock.fn();
  profile.openPasswordModal();
  profile.passwordFormRef.value = { validate: async () => undefined };
  const oldRequest = profile.submitPassword(done);
  assert.equal(await profile.submitPassword(done), false);
  assert.equal(put.mock.callCount(), 1);
  // Also cover a forced teardown followed by a fresh dialog while the first request is pending.
  profile.passwordVisible.value = false;
  profile.passwordFormRef.value = undefined;
  profile.resetPasswordForm();
  profile.openPasswordModal();
  profile.passwordFormRef.value = { validate: async () => undefined, setFields };
  const currentRequest = profile.submitPassword(done);
  await Promise.resolve();
  first.reject(error);
  await oldRequest;
  assert.equal(setFields.mock.callCount(), 0);
  assert.equal(done.mock.callCount(), 0);
  assert.equal(profile.submitting.value, true);

  second.reject(error);
  await currentRequest;
  assert.equal(put.mock.callCount(), 2);
  assert.deepEqual(setFields.mock.calls[0].arguments, [{ current_password: { status: 'error', message: 'Incorrect' } }]);
  assert.deepEqual(done.mock.calls[0].arguments, [false]);
  assert.equal(profile.submitting.value, false);
});
