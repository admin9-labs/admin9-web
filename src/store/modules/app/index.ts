import { defineStore } from 'pinia';
import type { RouteRecordNormalized } from 'vue-router';
import defaultSettings from '@/config/settings.json';
import { getMenuList } from '@/api/user';
import { appRoutes } from '@/router/routes';
import { filterLocalAdminMenus, isCurrentMenuRequest } from '@/utils/admin-menu';
import { getSessionSnapshot } from '@/utils/auth';
import { AppState, type AppSettings } from './types';

// Pinia devtools wraps each action in a distinct proxy. The store state is stable across calls.
const pendingServerMenuLoads = new WeakMap<object, { controller: AbortController; promise: Promise<void> }>();

const useAppStore = defineStore('app', {
  state: (): AppState => ({
    ...defaultSettings,
    serverMenu: [] as RouteRecordNormalized[],
    serverMenuStatus: 'idle',
    serverMenuRequestId: 0,
  }),
  getters: {
    appCurrentSetting(state: AppState): AppState {
      return { ...state };
    },
    appDevice(state: AppState) {
      return state.device;
    },
    appAsyncMenus(state: AppState): RouteRecordNormalized[] {
      return state.serverMenu as RouteRecordNormalized[];
    },
  },
  actions: {
    updateSettings(partial: Partial<AppSettings>) {
      this.$patch(partial);
    },
    toggleTheme(dark: boolean) {
      this.theme = dark ? 'dark' : 'light';
      if (dark) document.body.setAttribute('arco-theme', 'dark');
      else document.body.removeAttribute('arco-theme');
    },
    toggleDevice(device: string) {
      this.device = device;
    },
    toggleMenu(value: boolean) {
      this.hideMenu = value;
    },
    async fetchServerMenuConfig({ force = false } = {}) {
      const pending = pendingServerMenuLoads.get(this.$state);
      if (!force && pending) {
        await pending.promise;
        return;
      }
      pending?.controller.abort();
      const controller = new AbortController();
      const requestId = this.serverMenuRequestId + 1;
      const requestSession = getSessionSnapshot();
      this.serverMenuRequestId = requestId;
      this.serverMenuStatus = 'loading';

      const fetchForSession = async (
        activeRequestId: number,
        activeRequestSession: ReturnType<typeof getSessionSnapshot>
      ): Promise<void> => {
        try {
          const response = await getMenuList(controller.signal);
          if (isCurrentMenuRequest(this.serverMenuRequestId, activeRequestId, activeRequestSession, getSessionSnapshot())) {
            this.serverMenu = filterLocalAdminMenus(appRoutes, response.data);
            this.serverMenuStatus = 'ready';
            return;
          }
        } catch (error) {
          if (isCurrentMenuRequest(this.serverMenuRequestId, activeRequestId, activeRequestSession, getSessionSnapshot())) {
            this.serverMenuStatus = 'error';
            throw error;
          }
        }

        const currentSession = getSessionSnapshot();
        if (this.serverMenuRequestId !== activeRequestId) {
          // A guard waiting on a superseded load must follow the replacement request.
          if (activeRequestSession.generation === currentSession.generation)
            await pendingServerMenuLoads.get(this.$state)?.promise;
          return;
        }
        if (!currentSession.token) {
          this.clearServerMenu();
          return;
        }
        const nextRequestId = activeRequestId + 1;
        this.serverMenuRequestId = nextRequestId;
        await fetchForSession(nextRequestId, currentSession);
      };

      const pendingLoad = fetchForSession(requestId, requestSession);
      pendingServerMenuLoads.set(this.$state, { controller, promise: pendingLoad });
      try {
        await pendingLoad;
      } finally {
        if (pendingServerMenuLoads.get(this.$state)?.controller === controller) pendingServerMenuLoads.delete(this.$state);
      }
    },
    clearServerMenu() {
      pendingServerMenuLoads.get(this.$state)?.controller.abort();
      pendingServerMenuLoads.delete(this.$state);
      this.serverMenuRequestId += 1;
      this.serverMenu = [];
      this.serverMenuStatus = 'idle';
    },
  },
});

export default useAppStore;
