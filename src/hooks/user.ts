import { useI18n } from 'vue-i18n';
import { useRouter } from 'vue-router';
import { Message } from '@arco-design/web-vue';

import { useUserStore } from '@/store';

export default function useUser() {
  const { t } = useI18n();
  const router = useRouter();
  const userStore = useUserStore();
  const logout = async (logoutTo?: string) => {
    const loggedOut = await userStore.logout();
    if (!loggedOut) return;
    const currentRoute = router.currentRoute.value;
    if (!loggedOut.confirmed) {
      const detail = loggedOut.error instanceof Error ? loggedOut.error.message : '';
      Message.warning({ content: t('logout.localOnly', { detail }), duration: 5000 });
    } else {
      Message.success(t('logout.success'));
    }
    router.push({
      name: logoutTo && typeof logoutTo === 'string' ? logoutTo : 'login',
      query: {
        ...router.currentRoute.value.query,
        redirect: currentRoute.name as string,
      },
    });
  };
  return {
    logout,
  };
}
