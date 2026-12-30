import assert from 'node:assert/strict';
import test from 'node:test';
import axios from 'axios';
import type { AxiosAdapter, AxiosInstance, AxiosRequestConfig, AxiosResponse } from 'axios';
import { createPinia, defineStore, setActivePinia } from 'pinia';
import { NavigationFailureType, createMemoryHistory, createRouter, isNavigationFailure, type Router } from 'vue-router';
import { ApiError, invalidatesAuthSession } from '../src/utils/api-error';
import type { ApiInterceptorUserStore } from '../src/api/interceptor';
import {
  completeLogoutAttempt,
  createAuthSessionState,
  sessionMatches,
  type AuthSessionSnapshot,
  type StorageLike,
} from '../src/utils/auth-session';
import setupUserLoginInfoGuardCore, { initialIdentityUnavailable } from '../src/router/guard/userLoginInfoCore';

function createStorage(): StorageLike {
  const values = new Map<string, string>();
  return {
    getItem: (key) => values.get(key) ?? null,
    setItem: (key, value) => values.set(key, value),
    removeItem: (key) => values.delete(key),
  };
}

Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: createStorage(),
});

const interceptorModule = import('../src/api/interceptor');

interface AdapterResult {
  status: number;
  data: unknown;
  headers?: Record<string, string>;
}

type AdapterHandler = (config: AxiosRequestConfig) => AdapterResult | Promise<AdapterResult>;

function createAdapter(handler: AdapterHandler): AxiosAdapter {
  return async (config) => {
    const result = await handler(config);
    const response: AxiosResponse = {
      config,
      data: result.data,
      headers: result.headers ?? {},
      request: {},
      status: result.status,
      statusText: String(result.status),
    };
    const accepted = config.validateStatus ? config.validateStatus(result.status) : result.status >= 200 && result.status < 300;
    if (accepted) return response;
    return Promise.reject(
      Object.assign(new Error(`Request failed with status code ${result.status}`), {
        config,
        isAxiosError: true,
        name: 'AxiosError',
        request: {},
        response,
        toJSON: () => ({}),
      })
    );
  };
}

function success(data: unknown): AdapterResult {
  return {
    status: 200,
    data: {
      success: true,
      code: 0,
      message: 'OK',
      data,
      request_id: '019fffff-0000-7000-8000-000000000001',
    },
  };
}

function failure(status: number, message: string, errorCode?: string): AdapterResult {
  return {
    status,
    data: {
      success: false,
      code: status,
      message,
      error_code: errorCode,
      request_id: '019fffff-0000-7000-8000-000000000002',
    },
  };
}

function authHeader(config: AxiosRequestConfig) {
  const headers = config.headers as Record<string, unknown> | undefined;
  return headers?.Authorization ?? headers?.authorization;
}

function refreshIdentity(token: string, name = 'Account A refreshed'): Parameters<ApiInterceptorUserStore['setIdentity']>[0] {
  return {
    access_token: token,
    token_type: 'bearer',
    expires_in: 3600,
    user: {
      id: 1,
      name,
      email: 'admin@admin9.dev',
      roles: [],
      is_active: true,
      last_login_at: null,
      last_login_ip: null,
      created_at: null,
      updated_at: null,
    },
    permission_names: ['system.user.view'],
  };
}

function createDeferred() {
  let resolve!: () => void;
  const promise = new Promise<void>((resolvePromise) => {
    resolve = resolvePromise;
  });
  return { promise, resolve };
}

let harnessSequence = 0;

async function createHarness(initialRoute: 'login' | 'protected' | 'unstarted' = 'protected') {
  harnessSequence += 1;
  let generation = 0;
  const sessionState = createAuthSessionState(createStorage(), `session-${harnessSequence}`, `token-${harnessSequence}`, () => {
    generation += 1;
    return `generation-${harnessSequence}-${generation}`;
  });
  const anonymous = sessionState.snapshot();
  const authenticated = sessionState.beginSession('token-a', anonymous.generation);
  assert.ok(authenticated);

  setActivePinia(createPinia());
  let client!: AxiosInstance;
  const useUserStore = defineStore(`auth-runtime-user-${harnessSequence}`, {
    state: () => ({
      identityLoaded: true,
      identityGeneration: authenticated.generation,
      identityToken: authenticated.token,
      identityName: 'Account A',
      logoutCount: 0,
      identitySetCount: 0,
    }),
    actions: {
      identityMatchesSession(session: AuthSessionSnapshot) {
        return (
          this.identityLoaded && sessionMatches(session, { generation: this.identityGeneration, token: this.identityToken })
        );
      },
      setIdentity(identity: ReturnType<typeof refreshIdentity>, requestSession: AuthSessionSnapshot) {
        if (!sessionMatches(sessionState.snapshot(), requestSession)) return false;
        this.identityLoaded = true;
        this.identityGeneration = requestSession.generation;
        this.identityToken = requestSession.token;
        this.identityName = identity.user.name;
        this.identitySetCount += 1;
        return true;
      },
      logoutCallBack(expectedSession: AuthSessionSnapshot) {
        if (!sessionState.clearSession(expectedSession)) return false;
        this.identityLoaded = false;
        this.identityGeneration = '';
        this.identityToken = null;
        this.identityName = '';
        this.logoutCount += 1;
        return true;
      },
      logoutSessionGeneration(expectedGeneration: string) {
        const current = sessionState.snapshot();
        if (current.generation !== expectedGeneration) return false;
        return this.logoutCallBack(current);
      },
      async info() {
        const requestSession = sessionState.snapshot();
        const response = (await client.get('/auth/me')) as unknown as {
          data: ReturnType<typeof refreshIdentity>;
        };
        if (!this.setIdentity(response.data, requestSession)) {
          throw new Error('Authentication session changed while identity was loading');
        }
        return true;
      },
    },
  });
  const useAppStore = defineStore(`auth-runtime-app-${harnessSequence}`, {
    state: () => ({ menuFromServer: true, menuStatus: 'ready', fetchCount: 0 }),
    actions: {
      async fetchServerMenuConfig() {
        this.fetchCount += 1;
        this.menuStatus = 'ready';
      },
    },
  });
  const userStore = useUserStore();
  const appStore = useAppStore();

  const router: Router = createRouter({
    history: createMemoryHistory(),
    routes: [
      { path: '/login', name: 'login', component: {} as never, meta: { requiresAuth: false } },
      { path: '/protected', name: 'protected', component: {} as never, meta: { requiresAuth: true } },
    ],
  });
  if (initialRoute !== 'unstarted') {
    await router.push({ name: initialRoute });
    await router.isReady();
  }

  let handler: AdapterHandler = () => failure(500, 'No adapter handler configured');
  client = axios.create({ adapter: createAdapter((config) => handler(config)) });
  const notifications: ApiError[] = [];
  let loadStoresHook: (() => Promise<void>) | null = null;
  const { installApiInterceptors } = await interceptorModule;
  const cleanup = installApiInterceptors(client, {
    getSessionSnapshot: () => sessionState.snapshot(),
    getPageSessionGeneration: sessionState.pageGeneration,
    replaceToken: (expected, token) => sessionState.replaceToken(expected, token),
    async loadStores() {
      if (loadStoresHook) await loadStoresHook();
      return { appStore, userStore };
    },
    async loadRouter() {
      return router;
    },
    notifyError(error) {
      notifications.push(error);
    },
  });

  return {
    appStore,
    authenticated,
    cleanup,
    client,
    notifications,
    router,
    sessionState,
    setHandler(nextHandler: AdapterHandler) {
      handler = nextHandler;
    },
    setLoadStoresHook(hook: (() => Promise<void>) | null) {
      loadStoresHook = hook;
    },
    userStore,
  };
}

(['before', 'during'] as const).forEach((timing) => {
  test(`canceling a request ${timing} dispatch preserves cancellation and the session without an error toast`, async () => {
    const harness = await createHarness();
    const controller = new AbortController();
    if (timing === 'before') controller.abort();
    harness.setHandler(() => {
      controller.abort();
      return success({ uploaded: true });
    });

    try {
      await assert.rejects(harness.client.post('/files', {}, { signal: controller.signal }), axios.isCancel);
      assert.deepEqual(harness.notifications, []);
      assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
      assert.equal(harness.userStore.logoutCount, 0);
      assert.equal(harness.router.currentRoute.value.name, 'protected');
    } finally {
      harness.cleanup();
    }
  });
});

test('admin business codes do not become HTTP statuses for 2xx errors', async () => {
  const harness = await createHarness();
  harness.setHandler(() => ({
    status: 200,
    data: {
      success: false,
      code: 401,
      message: 'Business rule rejected the request',
      data: {},
      request_id: '019fffff-0000-7000-8000-000000000003',
    },
  }));

  try {
    await assert.rejects(harness.client.get('/data'), (error: unknown) => {
      assert.ok(error instanceof ApiError);
      assert.equal(error.status, 200);
      assert.equal(error.businessCode, 401);
      return true;
    });
    assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
    assert.equal(harness.userStore.logoutCount, 0);
    assert.equal(harness.router.currentRoute.value.name, 'protected');
  } finally {
    harness.cleanup();
  }
});

test('concurrent 401 responses share one refresh and replay with the refreshed token', { timeout: 5000 }, async () => {
  const harness = await createHarness();
  const releaseInitialRequests = createDeferred();
  const bothInitialRequests = createDeferred();
  const refreshStarted = createDeferred();
  const releaseRefresh = createDeferred();
  let initialRequests = 0;
  let refreshRequests = 0;
  const replayTokens: unknown[] = [];
  const requestUrls: string[] = [];
  harness.client.defaults.baseURL = 'https://admin.example.test/manage/v2';

  harness.setHandler(async (config) => {
    requestUrls.push(harness.client.getUri(config));
    if (config.url === '/auth/refresh') {
      refreshRequests += 1;
      refreshStarted.resolve();
      await releaseRefresh.promise;
      return success(refreshIdentity('token-a-refreshed'));
    }
    if (config.url === '/data' && authHeader(config) === 'Bearer token-a') {
      initialRequests += 1;
      if (initialRequests === 2) bothInitialRequests.resolve();
      await releaseInitialRequests.promise;
      return failure(401, 'Unauthenticated');
    }
    if (config.url === '/data') {
      replayTokens.push(authHeader(config));
      return success({ value: 'replayed' });
    }
    return failure(500, 'Unexpected request');
  });

  const first = harness.client.get('/data');
  const second = harness.client.get('/data');
  await bothInitialRequests.promise;
  releaseInitialRequests.resolve();
  await refreshStarted.promise;
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  assert.equal(refreshRequests, 1);
  releaseRefresh.resolve();
  const responses = (await Promise.all([first, second])) as unknown as Array<{ data: { value: string } }>;

  assert.deepEqual(
    responses.map((response) => response.data.value),
    ['replayed', 'replayed']
  );
  assert.equal(refreshRequests, 1);
  assert.deepEqual(replayTokens, ['Bearer token-a-refreshed', 'Bearer token-a-refreshed']);
  assert.deepEqual(requestUrls, [
    'https://admin.example.test/manage/v2/data',
    'https://admin.example.test/manage/v2/data',
    'https://admin.example.test/manage/v2/auth/refresh',
    'https://admin.example.test/manage/v2/data',
    'https://admin.example.test/manage/v2/data',
  ]);
  assert.equal(harness.sessionState.snapshot().token, 'token-a-refreshed');
  assert.equal(harness.userStore.identityName, 'Account A refreshed');
  assert.equal(harness.userStore.identitySetCount, 1);
  assert.equal(harness.appStore.fetchCount, 1);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  harness.cleanup();
});

(['pending', 'failed', 'local'] as const).forEach((menuMode) => {
  test(`a ${menuMode} menu does not block requests after a successful token refresh`, { timeout: 5000 }, async () => {
    const harness = await createHarness();
    const menuResponse = createDeferred();
    let menuLoads = 0;
    harness.appStore.menuFromServer = menuMode !== 'local';
    harness.appStore.fetchServerMenuConfig = async () => {
      menuLoads += 1;
      if (menuMode === 'failed') throw new Error('Menu unavailable');
      await menuResponse.promise;
    };
    harness.setHandler((config) => {
      if (config.url === '/auth/refresh') return success(refreshIdentity('token-a-refreshed'));
      if (authHeader(config) === 'Bearer token-a-refreshed') return success({ value: 'replayed' });
      return failure(401, 'Unauthenticated');
    });

    try {
      const response = (await harness.client.get('/data')) as unknown as { data: { value: string } };
      assert.equal(response.data.value, 'replayed');
      assert.equal(menuLoads, menuMode === 'local' ? 0 : 1);
      assert.equal(harness.userStore.logoutCount, 0);
      assert.equal(harness.router.currentRoute.value.name, 'protected');
    } finally {
      menuResponse.resolve();
      harness.cleanup();
    }
  });
});

test('terminal refresh failure clears Pinia state and redirects to login', async () => {
  const harness = await createHarness();
  let refreshRequests = 0;
  harness.setHandler((config) => {
    if (config.url === '/auth/refresh') {
      refreshRequests += 1;
      return failure(401, 'Unauthenticated');
    }
    return failure(401, 'Unauthenticated');
  });

  await assert.rejects(harness.client.get('/data'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 401);
    return true;
  });

  assert.equal(refreshRequests, 1);
  assert.equal(harness.sessionState.snapshot().token, null);
  assert.equal(harness.userStore.identityLoaded, false);
  assert.equal(harness.userStore.logoutCount, 1);
  assert.equal(harness.router.currentRoute.value.name, 'login');
  assert.equal(harness.notifications.length, 1);
  harness.cleanup();
});

test('transient refresh failure preserves the current session and route', async () => {
  const harness = await createHarness();
  harness.setHandler((config) =>
    config.url === '/auth/refresh' ? failure(503, 'Service Unavailable') : failure(401, 'Unauthenticated')
  );

  await assert.rejects(harness.client.get('/data'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 503);
    return true;
  });

  assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
  assert.equal(harness.userStore.identityLoaded, true);
  assert.equal(harness.userStore.logoutCount, 0);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  harness.cleanup();
});

test('account_inactive clears a same-generation refreshed session', { timeout: 5000 }, async () => {
  const harness = await createHarness();
  const requestStarted = createDeferred();
  const releaseResponse = createDeferred();
  harness.setHandler(async () => {
    requestStarted.resolve();
    await releaseResponse.promise;
    return failure(403, 'Account disabled', 'account_inactive');
  });

  const request = harness.client.get('/data');
  await requestStarted.promise;
  assert.equal(harness.sessionState.replaceToken(harness.authenticated, 'token-a-refreshed'), true);
  releaseResponse.resolve();

  await assert.rejects(request, (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 403);
    assert.equal(error.errorCode, 'account_inactive');
    return true;
  });
  assert.equal(harness.sessionState.snapshot().token, null);
  assert.equal(harness.userStore.logoutCount, 1);
  assert.equal(harness.router.currentRoute.value.name, 'login');
  harness.cleanup();
});

test('a late account_inactive response cannot clear a newer account generation', { timeout: 5000 }, async () => {
  const harness = await createHarness();
  const requestStarted = createDeferred();
  const releaseResponse = createDeferred();
  harness.setHandler(async () => {
    requestStarted.resolve();
    await releaseResponse.promise;
    return failure(403, 'Account disabled', 'account_inactive');
  });

  const accountARequest = harness.client.get('/data');
  await requestStarted.promise;
  const accountB = harness.sessionState.beginSession('token-b', harness.authenticated.generation);
  assert.ok(accountB);
  harness.userStore.identityGeneration = accountB.generation;
  harness.userStore.identityToken = accountB.token;
  harness.userStore.identityName = 'Account B';
  releaseResponse.resolve();

  await assert.rejects(accountARequest, (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.errorCode, 'account_inactive');
    return true;
  });
  assert.deepEqual(harness.sessionState.snapshot(), accountB);
  assert.equal(harness.userStore.identityName, 'Account B');
  assert.equal(harness.userStore.logoutCount, 0);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  harness.cleanup();
});

test('a late 401 from account A cannot refresh, replay, or clear account B', { timeout: 5000 }, async () => {
  const harness = await createHarness();
  const requestStarted = createDeferred();
  const releaseResponse = createDeferred();
  let refreshRequests = 0;
  let replayedWithAccountB = 0;
  harness.setHandler(async (config) => {
    if (config.url === '/auth/refresh') {
      refreshRequests += 1;
      return failure(500, 'Unexpected refresh');
    }
    if (authHeader(config) === 'Bearer token-b') {
      replayedWithAccountB += 1;
      return success({ value: 'wrong-account-replay' });
    }
    requestStarted.resolve();
    await releaseResponse.promise;
    return failure(401, 'Unauthenticated');
  });

  const accountARequest = harness.client.get('/data');
  await requestStarted.promise;
  const accountB = harness.sessionState.beginSession('token-b', harness.authenticated.generation);
  assert.ok(accountB);
  harness.userStore.identityGeneration = accountB.generation;
  harness.userStore.identityToken = accountB.token;
  harness.userStore.identityName = 'Account B';
  releaseResponse.resolve();

  await assert.rejects(accountARequest, (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 401);
    return true;
  });
  assert.equal(refreshRequests, 0);
  assert.equal(replayedWithAccountB, 0);
  assert.deepEqual(harness.sessionState.snapshot(), accountB);
  assert.equal(harness.userStore.identityName, 'Account B');
  assert.equal(harness.userStore.logoutCount, 0);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  harness.cleanup();
});

test('ordinary 403 preserves the session, Pinia identity, and protected route', async () => {
  const harness = await createHarness();
  harness.setHandler(() => failure(403, 'Forbidden', 'permission_denied'));

  await assert.rejects(harness.client.get('/data'), (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.status, 403);
    assert.equal(error.errorCode, 'permission_denied');
    return true;
  });

  assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
  assert.equal(harness.userStore.identityName, 'Account A');
  assert.equal(harness.userStore.logoutCount, 0);
  assert.equal(harness.appStore.fetchCount, 0);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  assert.equal(harness.notifications.length, 1);
  harness.cleanup();
});

test('an expired session on the initial navigation stops before the protected menu guard', async () => {
  const harness = await createHarness('unstarted');
  const { router, sessionState, userStore } = harness;
  router.addRoute({ path: '/', redirect: { name: 'protected' } });
  router.addRoute({ path: '/not-found', name: 'notFound', component: {} });
  userStore.identityLoaded = false;
  const requests: string[] = [];
  harness.setHandler((config) => {
    assert.ok(config.url);
    requests.push(config.url);
    if (config.url === '/menus/tree' && authHeader(config) === 'Bearer new-token') return success([]);
    return failure(401, 'Unauthenticated');
  });
  setupUserLoginInfoGuardCore(router, {
    getUserStore: () => userStore,
    getSessionSnapshot: sessionState.snapshot,
    isLogin: () => !!sessionState.snapshot().token,
    invalidatesAuthSession,
    startProgress: () => undefined,
    doneProgress: () => undefined,
  });
  router.beforeResolve(async (to) => {
    if (to.meta.requiresAuth) {
      try {
        await harness.client.get('/menus/tree');
      } catch {
        return { name: 'notFound' };
      }
    }
    return true;
  });

  try {
    await router.push('/');
    assert.equal(router.currentRoute.value.name, 'login');
    assert.equal(sessionState.snapshot().token, null);
    assert.deepEqual(requests, ['/auth/me', '/auth/refresh']);

    const newSession = sessionState.beginSession('new-token', sessionState.snapshot().generation);
    assert.ok(newSession);
    userStore.setIdentity(refreshIdentity('new-token'), newSession);
    await router.push({ name: 'protected' });
    assert.equal(router.currentRoute.value.name, 'protected');
    assert.deepEqual(requests, ['/auth/me', '/auth/refresh', '/menus/tree']);
  } finally {
    harness.cleanup();
  }
});

test(
  'two back navigations keep the newer route and history position after a delayed identity response',
  { timeout: 5000 },
  async () => {
    const harness = await createHarness('unstarted');
    const { router, sessionState, userStore } = harness;
    const firstRequest = createDeferred();
    const releaseFirst = createDeferred();
    let meRequests = 0;
    harness.setHandler(async (config) => {
      assert.equal(config.url, '/auth/me');
      meRequests += 1;
      if (meRequests === 1) {
        firstRequest.resolve();
        await releaseFirst.promise;
      }
      return success(refreshIdentity('token-a'));
    });
    setupUserLoginInfoGuardCore(router, {
      getUserStore: () => userStore,
      getSessionSnapshot: sessionState.snapshot,
      isLogin: () => !!sessionState.snapshot().token,
      invalidatesAuthSession,
      startProgress: () => undefined,
      doneProgress: () => undefined,
    });
    try {
      await router.push('/protected?page=1');
      await router.push('/protected?page=2');
      await router.push('/protected?page=3');
      userStore.identityLoaded = false;
      const newerFinished = createDeferred();
      const olderFinished = createDeferred();
      router.afterEach((to) => {
        if (to.query.page === '1') newerFinished.resolve();
        if (to.query.page === '2') olderFinished.resolve();
      });
      router.back();
      await firstRequest.promise;
      router.back();
      await newerFinished.promise;
      releaseFirst.resolve();
      await olderFinished.promise;

      assert.equal(meRequests, 2);
      assert.equal(router.currentRoute.value.fullPath, '/protected?page=1');
      assert.equal(router.options.history.location, router.currentRoute.value.fullPath);
    } finally {
      releaseFirst.resolve();
      harness.cleanup();
    }
  }
);

test('a failed initial identity load offers retry and preserves the destination and session', async () => {
  const harness = await createHarness();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/protected', component: {}, meta: { requiresAuth: true } }],
  });
  harness.userStore.identityLoaded = false;
  setupUserLoginInfoGuardCore(router, {
    getUserStore: () => harness.userStore,
    getSessionSnapshot: harness.sessionState.snapshot,
    isLogin: () => true,
    invalidatesAuthSession,
    startProgress: () => undefined,
    doneProgress: () => undefined,
  });
  try {
    harness.setHandler(() => failure(503, 'Temporarily unavailable'));
    await router.push('/protected?tab=2');
    assert.equal(initialIdentityUnavailable.value, true);
    assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
    harness.setHandler(() => success(refreshIdentity('token-a')));
    await router.push('/protected?tab=2');
    assert.equal(initialIdentityUnavailable.value, false);
    assert.equal(router.currentRoute.value.fullPath, '/protected?tab=2');
  } finally {
    harness.cleanup();
  }
});

test('a transient me 503 aborts navigation without logout and a later navigation retries', async () => {
  const harness = await createHarness('login');
  harness.userStore.identityLoaded = false;
  let meRequests = 0;
  let progressDone = 0;
  harness.setHandler(() => {
    meRequests += 1;
    return meRequests === 1 ? failure(503, 'Service Unavailable') : success(refreshIdentity('token-a'));
  });
  setupUserLoginInfoGuardCore(harness.router, {
    getUserStore: () => harness.userStore,
    getSessionSnapshot: () => harness.sessionState.snapshot(),
    isLogin: () => !!harness.sessionState.snapshot().token,
    invalidatesAuthSession,
    startProgress: () => undefined,
    doneProgress: () => {
      progressDone += 1;
    },
  });

  const firstNavigation = await harness.router.push('/protected');
  assert.equal(isNavigationFailure(firstNavigation, NavigationFailureType.aborted), true);
  assert.equal(harness.router.currentRoute.value.name, 'login');
  assert.deepEqual(harness.sessionState.snapshot(), harness.authenticated);
  assert.equal(harness.userStore.logoutCount, 0);
  assert.equal(progressDone, 1);

  await harness.router.push('/protected');
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  assert.equal(harness.userStore.identityLoaded, true);
  assert.equal(meRequests, 2);
  harness.cleanup();
});

test('a late account A refresh never replays with account B credentials', { timeout: 5000 }, async () => {
  const harness = await createHarness();
  const identitySyncStarted = createDeferred();
  const releaseIdentitySync = createDeferred();
  let replayedWithAccountB = 0;
  harness.setLoadStoresHook(async () => {
    identitySyncStarted.resolve();
    await releaseIdentitySync.promise;
  });
  harness.setHandler((config) => {
    if (config.url === '/auth/refresh') return success(refreshIdentity('token-a-refreshed'));
    if (authHeader(config) === 'Bearer token-b') {
      replayedWithAccountB += 1;
      return success({ value: 'wrong-account-replay' });
    }
    return failure(401, 'Unauthenticated');
  });

  const accountARequest = harness.client.get('/data');
  await identitySyncStarted.promise;
  const refreshedAccountA = harness.sessionState.snapshot();
  assert.equal(refreshedAccountA.token, 'token-a-refreshed');
  const accountB = harness.sessionState.beginSession('token-b', refreshedAccountA.generation);
  assert.ok(accountB);
  harness.userStore.identityLoaded = true;
  harness.userStore.identityGeneration = accountB.generation;
  harness.userStore.identityToken = accountB.token;
  harness.userStore.identityName = 'Account B';
  releaseIdentitySync.resolve();

  await assert.rejects(accountARequest, (error: unknown) => {
    assert.ok(error instanceof ApiError);
    assert.equal(error.apiMessage, 'Authentication session changed during refresh');
    return true;
  });
  assert.equal(replayedWithAccountB, 0);
  assert.deepEqual(harness.sessionState.snapshot(), accountB);
  assert.equal(harness.userStore.identityName, 'Account B');
  assert.equal(harness.appStore.fetchCount, 0);
  assert.equal(harness.router.currentRoute.value.name, 'protected');
  harness.cleanup();
});

test('a delayed successful business response cannot return account A data after switching to B', async () => {
  const harness = await createHarness();
  const started = createDeferred();
  const release = createDeferred();
  try {
    harness.setHandler(async () => {
      started.resolve();
      await release.promise;
      return success({ owner: 'A' });
    });
    const pending = harness.client.get('/users');
    await started.promise;
    assert.ok(harness.sessionState.beginSession('token-b', harness.authenticated.generation));
    release.resolve();
    await assert.rejects(pending, axios.isCancel);
  } finally {
    harness.cleanup();
  }
});

test('a late initial identity failure does not hide a newer successful navigation', async () => {
  const harness = await createHarness();
  const router = createRouter({
    history: createMemoryHistory(),
    routes: [{ path: '/protected', component: {} }],
  });
  harness.userStore.identityLoaded = false;
  const started = createDeferred();
  const release = createDeferred();
  let count = 0;
  harness.setHandler(async () => {
    count += 1;
    if (count === 1) {
      started.resolve();
      await release.promise;
      return failure(503, 'Unavailable');
    }
    return success(refreshIdentity('token-a'));
  });
  setupUserLoginInfoGuardCore(router, {
    getUserStore: () => harness.userStore,
    getSessionSnapshot: harness.sessionState.snapshot,
    isLogin: () => true,
    invalidatesAuthSession,
    startProgress: () => undefined,
    doneProgress: () => undefined,
  });
  try {
    const previous = router.push('/protected?tab=1');
    await started.promise;
    await router.push('/protected?tab=2');
    release.resolve();
    await previous;
    assert.equal(router.currentRoute.value.fullPath, '/protected?tab=2');
    assert.equal(initialIdentityUnavailable.value, false);
  } finally {
    harness.cleanup();
  }
});

function logout(harness: Awaited<ReturnType<typeof createHarness>>) {
  const { userStore, client, authenticated } = harness;
  return completeLogoutAttempt(
    () => client.post('/auth/logout'),
    () => userStore.logoutCallBack(authenticated),
    () => userStore.logoutSessionGeneration(authenticated.generation)
  );
}

[200, 401, 503].forEach((status) => {
  test(`logout ${status} after a token rotation clears the same login with one local-only result`, async (t) => {
    const harness = await createHarness();
    t.after(harness.cleanup);
    harness.setHandler((config) => {
      assert.equal(config.url, '/auth/logout');
      assert.ok(harness.sessionState.replaceToken(harness.authenticated, 'rotated'));
      return status === 200 ? success({}) : failure(status, 'Unconfirmed');
    });
    const result = await logout(harness);
    assert.equal(result?.confirmed, false);
    assert.equal(harness.sessionState.snapshot().token, null);
    assert.equal(harness.userStore.logoutCount, 1);
    assert.deepEqual(harness.notifications, []);
    assert.equal(harness.router.currentRoute.value.name, 'protected');
  });

  test(`logout ${status} for an older login leaves the new account alone`, async (t) => {
    const harness = await createHarness();
    t.after(harness.cleanup);
    harness.setHandler(() => {
      assert.ok(harness.sessionState.beginSession('account-b', harness.authenticated.generation));
      return status === 200 ? success({}) : failure(status, 'Unconfirmed');
    });
    assert.equal(await logout(harness), null);
    assert.equal(harness.sessionState.snapshot().token, 'account-b');
    assert.equal(harness.userStore.logoutCount, 0);
    assert.deepEqual(harness.notifications, []);
    assert.equal(harness.router.currentRoute.value.name, 'protected');
  });
});

test('logout 503 reports local cleanup once with the server retry and request details', async () => {
  const harness = await createHarness();
  harness.setHandler(() => ({ ...failure(503, 'Unavailable'), headers: { 'Retry-After': '15' } }));
  const result = await logout(harness);
  assert.ok(result?.error instanceof ApiError);
  assert.equal(result.error.retryAfter, 15);
  assert.equal(result.error.requestId, '019fffff-0000-7000-8000-000000000002');
  assert.equal(harness.sessionState.snapshot().token, null);
  assert.deepEqual(harness.notifications, []);
  harness.cleanup();
});

test('logout 401 redirects exactly once and reports the expired session', async () => {
  const harness = await createHarness();
  harness.setHandler(() => failure(401, 'Unauthenticated'));
  const result = await logout(harness);
  assert.equal(result, null);
  assert.equal(harness.sessionState.snapshot().token, null);
  assert.equal(harness.userStore.logoutCount, 1);
  assert.equal(harness.router.currentRoute.value.name, 'login');
  assert.equal(harness.notifications.length, 1);
  harness.cleanup();
});
