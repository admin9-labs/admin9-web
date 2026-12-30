import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { ViteDevServer } from 'vite';
import { setImmediate } from 'node:timers/promises';
import { createSSRApp, type Slots, type VNode } from 'vue';
import { renderToString } from 'vue/server-renderer';
import { createI18n } from 'vue-i18n';
import ArcoIcons from '@arco-design/web-vue/es/icon';
import ArcoVue from '@arco-design/web-vue';
import createVueTestServer from './vue-test-server';

let vite: ViteDevServer;
before(async () => {
  // The member page imports the session store during setup.
  const storage = new Map<string, string>();
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: (key: string) => storage.get(key) ?? null,
      setItem: (key: string, value: string) => storage.set(key, value),
      removeItem: (key: string) => storage.delete(key),
    },
  });
  vite = await createVueTestServer();
  await vite.ssrLoadModule('/src/api/interceptor.ts');
});
after(() => vite.close());

[
  {
    page: '/src/views/system/members/index.vue',
    endpoint: '/members',
    key: 'is_active',
    labels: ['system.member.filter.active', 'system.member.filter.inactive'],
    input: 'system.member.search.placeholder',
    query: { page: '1', page_size: '15', keyword: 'member' },
    expected: ['true', 'false'],
  },
  {
    page: '/src/views/system/log/components/LoginLogTable.vue',
    endpoint: '/login-logs',
    key: 'successful',
    labels: ['system.log.status.success', 'system.log.status.failure'],
    input: 'system.log.filter.account',
    query: { page: '1', page_size: '20', account: 'member' },
    expected: ['1', '0'],
  },
].forEach(({ page, endpoint, key, labels, input, query, expected }) => {
  test(`${endpoint}: both status options and clear preserve the other filter without duplicate parameters`, async (t) => {
    const { default: component } = await vite.ssrLoadModule(page);
    const { adminApi } = (await vite.ssrLoadModule('/src/api/client.ts')) as typeof import('../src/api/client');
    const requests: URL[] = [];
    const originalAdapter = adminApi.defaults.adapter;
    t.after(() => {
      adminApi.defaults.adapter = originalAdapter;
    });
    adminApi.defaults.adapter = async (config) => {
      requests.push(new URL(adminApi.getUri(config), 'http://localhost'));
      return {
        config,
        status: 200,
        statusText: 'OK',
        headers: {},
        data: { success: true, code: 0, data: [], meta: { page: 1, page_size: 15, total: 0 } },
      };
    };

    const app = createSSRApp(component);
    app.use((await vite.ssrLoadModule('/src/store/index.ts')).default);
    app.use(createI18n({ legacy: false, missingWarn: false, fallbackWarn: false }));
    app.use(ArcoVue);
    app.use(ArcoIcons);
    app.directive('permission', {});
    app.component('Grid', (_, { slots }) => slots.default?.());
    app.component('GridToolbar', (_, { slots }) => slots.extra?.());
    app.component('GridTable', () => null);

    // Members supply options as props, login logs render a-option slots.
    let setKeyword!: () => void;
    let select!: (label: string) => void;
    let clear!: () => void;
    let submitSearch: (() => void) | undefined;
    app.mixin({
      created() {
        if (this.$options.name === 'Input' && this.$props.placeholder === input) {
          setKeyword = () => this.$emit('update:modelValue', endpoint === '/members' ? ' member ' : 'member');
        }
        if (this.$options.name === 'Select') {
          const options =
            this.$slots.default?.().map((option: VNode) => ({
              label: (option.children as Slots).default?.()[0].children,
              value: option.props?.value,
            })) ?? this.$props.options;
          select = (label) => {
            const option = options.find((item: { label: string }) => item.label === label);
            assert.ok(option, `Missing rendered option: ${label}`);
            this.$emit('update:modelValue', option.value);
            this.$emit('change', option.value);
          };
        }
        if (this.$options.name === 'SelectView' && this.$props.allowClear) {
          clear = () => this.$emit('clear');
        }
        if (this.$options.name === 'Button' && this.$props.type === 'primary') {
          submitSearch = () => this.$emit('click');
        }
      },
    });
    await renderToString(app);
    setKeyword();
    const checkSearch = async (value?: string) => {
      submitSearch?.();
      await setImmediate();
      assert.equal(requests.length, 1);
      const request = requests.shift()!;
      assert.ok(request.pathname.endsWith(endpoint));
      const filters = value === undefined ? query : { ...query, [key]: value };
      assert.deepEqual([...request.searchParams.entries()].sort(), Object.entries(filters).sort());
    };
    select(labels[0]);
    await checkSearch(expected[0]);
    clear();
    await checkSearch();
    select(labels[1]);
    await checkSearch(expected[1]);
    clear();
    await checkSearch();
  });
});
