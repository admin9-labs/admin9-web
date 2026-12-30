<template>
  <div v-permission="['system.config.view']" class="page-container">
    <Grid>
      <a-alert v-if="loadError" type="warning" class="settings-alert">
        {{ $t('system.config.loadError') }}
        <template #action>
          <a-button size="small" @click="loadSettings">{{ $t('system.config.retry') }}</a-button>
        </template>
      </a-alert>
      <a-alert v-else-if="!canUpdate" type="info" class="settings-alert">
        {{ $t('system.config.readonly') }}
      </a-alert>

      <a-spin :loading="loading" class="settings-loading">
        <a-tabs :active-key="activeTab" type="line" @change="handleTabChange">
          <a-tab-pane key="basic" :title="$t('system.config.tabs.basic')">
            <a-form ref="basicFormRef" :model="basicForm" :rules="basicRules" layout="vertical" class="settings-form">
              <section class="setting-section">
                <div class="setting-section-meta">
                  <h3>{{ $t('system.config.sections.identity.title') }}</h3>
                  <p>{{ $t('system.config.sections.identity.description') }}</p>
                </div>
                <div class="setting-section-body">
                  <a-form-item :label="$t('system.config.fields.systemName')" field="systemName">
                    <a-input
                      v-model="basicForm.systemName"
                      :disabled="!canEdit"
                      :max-length="100"
                      :placeholder="$t('system.config.placeholders.systemName')"
                      show-word-limit
                    />
                  </a-form-item>
                </div>
              </section>
              <section class="setting-section">
                <div class="setting-section-meta">
                  <h3>{{ $t('system.config.sections.copyright.title') }}</h3>
                  <p>{{ $t('system.config.sections.copyright.description') }}</p>
                </div>
                <div class="setting-section-body">
                  <a-form-item :label="$t('system.config.fields.copyright')" field="copyright">
                    <a-input
                      v-model="basicForm.copyright"
                      :disabled="!canEdit"
                      :max-length="1000"
                      :placeholder="$t('system.config.placeholders.copyright')"
                      show-word-limit
                    />
                  </a-form-item>
                  <a-form-item :label="$t('system.config.fields.icpFilingNumber')" field="icpFilingNumber">
                    <a-input
                      v-model="basicForm.icpFilingNumber"
                      :disabled="!canEdit"
                      :max-length="100"
                      :placeholder="$t('system.config.placeholders.icpFilingNumber')"
                      show-word-limit
                    />
                  </a-form-item>
                </div>
              </section>
              <div v-if="canUpdate" class="form-actions">
                <a-button type="primary" :loading="basicSaving" :disabled="!canEdit || !basicDirty" @click="saveBasic">
                  <template #icon><icon-save /></template>
                  {{ $t('system.config.save.basic') }}
                </a-button>
                <span v-if="settingsLoaded && basicDirty" class="save-state">{{ $t('system.config.unsavedChanges') }}</span>
              </div>
            </a-form>
          </a-tab-pane>

          <a-tab-pane key="brand" :title="$t('system.config.tabs.brand')">
            <a-form ref="brandFormRef" :model="brandForm" :rules="brandRules" layout="vertical" class="settings-form">
              <section class="setting-section">
                <div class="setting-section-meta">
                  <h3>{{ $t('system.config.sections.navigation.title') }}</h3>
                  <p>{{ $t('system.config.sections.navigation.description') }}</p>
                </div>
                <div class="setting-section-body">
                  <BrandAssetField
                    :asset="brandForm.navigationLogo"
                    :label="$t('system.config.fields.navigationLogo')"
                    field="navigationLogo.url"
                    :description="$t('system.config.descriptions.navigationLogo')"
                    :readonly="!canEdit"
                    @change="brandFormRef?.validateField($event)"
                    @update:asset="brandForm.navigationLogo = $event"
                  />
                  <BrandAssetField
                    :asset="brandForm.favicon"
                    :label="$t('system.config.fields.favicon')"
                    field="favicon.url"
                    :description="$t('system.config.descriptions.favicon')"
                    variant="favicon"
                    :readonly="!canEdit"
                    @change="brandFormRef?.validateField($event)"
                    @update:asset="brandForm.favicon = $event"
                  />
                </div>
              </section>
              <section class="setting-section">
                <div class="setting-section-meta">
                  <h3>{{ $t('system.config.sections.login.title') }}</h3>
                  <p>{{ $t('system.config.sections.login.description') }}</p>
                </div>
                <div class="setting-section-body">
                  <BrandAssetField
                    :asset="brandForm.loginLogo"
                    :label="$t('system.config.fields.loginLogo')"
                    field="loginLogo.url"
                    :description="$t('system.config.descriptions.loginLogo')"
                    :readonly="!canEdit"
                    @change="brandFormRef?.validateField($event)"
                    @update:asset="brandForm.loginLogo = $event"
                  />
                  <BrandAssetField
                    :asset="brandForm.loginBackground"
                    :label="$t('system.config.fields.loginBackground')"
                    field="loginBackground.url"
                    :description="$t('system.config.descriptions.loginBackground')"
                    variant="background"
                    :readonly="!canEdit"
                    @change="brandFormRef?.validateField($event)"
                    @update:asset="brandForm.loginBackground = $event"
                  />
                </div>
              </section>
              <div v-if="canUpdate" class="form-actions">
                <a-button type="primary" :loading="brandSaving" :disabled="!canEdit || !brandDirty" @click="saveBrand">
                  <template #icon><icon-save /></template>
                  {{ $t('system.config.save.brand') }}
                </a-button>
                <span v-if="settingsLoaded && brandDirty" class="save-state">{{ $t('system.config.unsavedChanges') }}</span>
              </div>
            </a-form>
          </a-tab-pane>
        </a-tabs>
      </a-spin>
    </Grid>
  </div>
</template>

<script lang="ts" setup>
  import { computed, onBeforeUnmount, onMounted, reactive, ref } from 'vue';
  import { Modal, Message, type FormInstance } from '@arco-design/web-vue';
  import { onBeforeRouteLeave } from 'vue-router';
  import { useI18n } from 'vue-i18n';
  import { useSystemSettingsStore } from '@/store';
  import usePermission from '@/hooks/permission';
  import { isLogin } from '@/utils/auth';
  import {
    mapSystemSettings,
    queryAdminSystemSettings,
    updateBasicSystemSettings,
    updateBrandingSystemSettings,
    type SystemSettingsResource,
  } from '@/api/system/settings';
  import {
    isValidBrandUrl,
    normalizeBrandUrl,
    type BasicSystemSettings,
    type BrandSystemSettings,
  } from '@/config/system-settings';
  import BrandAssetField from './components/BrandAssetField.vue';

  defineOptions({ name: 'SystemConfig' });

  type SettingsTab = 'basic' | 'brand';

  const { t } = useI18n();
  const { hasPermission } = usePermission();
  const systemSettingsStore = useSystemSettingsStore();
  const activeTab = ref<SettingsTab>('basic');
  const loading = ref(false);
  const loadError = ref(false);
  const settingsLoaded = ref(false);
  const basicSaving = ref(false);
  const brandSaving = ref(false);
  const basicFormRef = ref<FormInstance>();
  const brandFormRef = ref<FormInstance>();
  const canUpdate = computed(() => hasPermission('system.config.update'));
  const canEdit = computed(
    () => canUpdate.value && settingsLoaded.value && !loading.value && !basicSaving.value && !brandSaving.value
  );
  let loadRequestId = 0;

  const cloneBasic = (settings: BasicSystemSettings): BasicSystemSettings => ({ ...settings });
  const cloneBrand = (settings: BrandSystemSettings): BrandSystemSettings => ({
    navigationLogo: { ...settings.navigationLogo },
    loginLogo: { ...settings.loginLogo },
    loginBackground: { ...settings.loginBackground },
    favicon: { ...settings.favicon },
  });

  const basicForm = reactive(cloneBasic(systemSettingsStore.basic));
  const brandForm = reactive(cloneBrand(systemSettingsStore.brand));
  const basicSnapshot = ref(JSON.stringify(basicForm));
  const brandSnapshot = ref(JSON.stringify(brandForm));
  const basicDirty = computed(() => JSON.stringify(basicForm) !== basicSnapshot.value);
  const brandDirty = computed(() => JSON.stringify(brandForm) !== brandSnapshot.value);
  const hasUnsavedChanges = computed(() => basicDirty.value || brandDirty.value);

  const basicRules = {
    systemName: [{ required: true, maxLength: 100, message: t('system.config.validation.systemName') }],
  };
  const validateBrandUrl = (value: string | null | undefined, callback: (message?: string) => void) =>
    callback(isValidBrandUrl(value) ? undefined : t('system.config.validation.brandUrl'));
  const brandRules = {
    'navigationLogo.url': [{ validator: validateBrandUrl }],
    'loginLogo.url': [{ validator: validateBrandUrl }],
    'loginBackground.url': [{ validator: validateBrandUrl }],
    'favicon.url': [{ validator: validateBrandUrl }],
  };

  const applySettingsResource = (resource: SystemSettingsResource) => {
    const mapped = mapSystemSettings(resource);
    systemSettingsStore.applyResource(resource);
    Object.assign(basicForm, cloneBasic(mapped.basic));
    Object.assign(brandForm, cloneBrand(mapped.brand));
    basicSnapshot.value = JSON.stringify(basicForm);
    brandSnapshot.value = JSON.stringify(brandForm);
    settingsLoaded.value = true;
  };

  const confirmDiscard = () =>
    new Promise<boolean>((resolve) => {
      Modal.warning({
        title: t('system.config.unsaved.title'),
        content: t('system.config.unsaved.content'),
        okText: t('system.config.unsaved.discard'),
        cancelText: t('common.action.cancel'),
        hideCancel: false,
        onOk: () => resolve(true),
        onCancel: () => resolve(false),
        onClose: () => resolve(false),
      });
    });

  const loadSettings = async () => {
    loadRequestId += 1;
    const requestId = loadRequestId;
    loading.value = true;
    loadError.value = false;
    settingsLoaded.value = false;
    try {
      const response = await queryAdminSystemSettings();
      if (requestId !== loadRequestId) return;
      applySettingsResource(response.data);
    } catch {
      if (requestId === loadRequestId) loadError.value = true;
    } finally {
      if (requestId === loadRequestId) loading.value = false;
    }
  };

  const handleTabChange = async (key: string | number) => {
    const nextTab = key as SettingsTab;
    if (nextTab === activeTab.value) return;
    const currentDirty = activeTab.value === 'basic' ? basicDirty.value : brandDirty.value;
    if (currentDirty && !(await confirmDiscard())) return;
    if (activeTab.value === 'basic') {
      Object.assign(basicForm, JSON.parse(basicSnapshot.value) as BasicSystemSettings);
    } else {
      Object.assign(brandForm, JSON.parse(brandSnapshot.value) as BrandSystemSettings);
    }
    activeTab.value = nextTab;
  };

  const saveBasic = async () => {
    if (!canEdit.value) return;
    basicSaving.value = true;
    try {
      const errors = await basicFormRef.value?.validate();
      if (errors) return;
      const response = await updateBasicSystemSettings({
        system_name: basicForm.systemName,
        copyright: basicForm.copyright || null,
        icp_filing_number: basicForm.icpFilingNumber || null,
      });
      applySettingsResource(response.data);
      Message.success(t('system.config.saveSuccess'));
    } finally {
      basicSaving.value = false;
    }
  };

  const saveBrand = async () => {
    if (!canEdit.value) return;
    brandSaving.value = true;
    try {
      const errors = await brandFormRef.value?.validate();
      if (errors) return;
      const response = await updateBrandingSystemSettings({
        navigation_logo_url: normalizeBrandUrl(brandForm.navigationLogo.url),
        login_logo_url: normalizeBrandUrl(brandForm.loginLogo.url),
        login_background_url: normalizeBrandUrl(brandForm.loginBackground.url),
        favicon_url: normalizeBrandUrl(brandForm.favicon.url),
      });
      applySettingsResource(response.data);
      Message.success(t('system.config.saveSuccess'));
    } finally {
      brandSaving.value = false;
    }
  };

  const handleBeforeUnload = (event: BeforeUnloadEvent) => {
    if (!hasUnsavedChanges.value) return;
    event.preventDefault();
    event.returnValue = '';
  };

  onBeforeRouteLeave((to) => {
    // Once the session has ended, cancelling the redirect cannot restore the editor.
    if (to.name === 'login' && !isLogin()) return true;
    return !hasUnsavedChanges.value || confirmDiscard();
  });
  onMounted(() => {
    window.addEventListener('beforeunload', handleBeforeUnload);
    loadSettings();
  });
  onBeforeUnmount(() => {
    loadRequestId += 1;
    window.removeEventListener('beforeunload', handleBeforeUnload);
  });
</script>

<style lang="less" scoped>
  .settings-alert {
    margin-bottom: 16px;
  }

  .settings-loading {
    display: block;
    min-height: 360px;
  }

  .settings-form {
    max-width: 1180px;
    padding: 20px 0 4px;
    margin: 0 auto;
  }

  .setting-section {
    display: grid;
    grid-template-columns: 240px minmax(0, 1fr);
    gap: 32px;
    padding: 28px 0;
    border-bottom: 1px solid var(--color-border-2);
  }

  .setting-section-meta {
    h3 {
      margin: 0 0 8px;
      font-size: 15px;
      font-weight: 600;
      line-height: 22px;
      color: var(--color-text-1);
    }

    p {
      margin: 0;
      font-size: 13px;
      line-height: 20px;
      color: var(--color-text-3);
    }
  }

  .setting-section-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
    gap: 24px;
    align-items: start;
    min-width: 0;

    :deep(.arco-form-item) {
      min-width: 0;
      margin-bottom: 0;
    }
  }

  .save-state {
    font-size: 13px;
    color: var(--color-text-3);
  }

  .form-actions {
    display: flex;
    flex-wrap: wrap;
    gap: 12px;
    align-items: center;
    justify-content: flex-start;
    padding: 28px 0 0 272px;
  }

  @media (width <= 1199px) {
    .setting-section {
      grid-template-columns: 180px minmax(0, 1fr);
      gap: 24px;
    }

    .form-actions {
      padding-left: 204px;
    }
  }

  @media (width <= 991px) {
    .setting-section {
      grid-template-columns: 1fr;
      gap: 16px;
    }

    .form-actions {
      padding-left: 0;
    }
  }

  @media (width <= 767px) {
    .settings-form {
      padding-top: 0;
    }

    .setting-section-body {
      grid-template-columns: 1fr;
    }
  }
</style>
