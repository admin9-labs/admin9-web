<template>
  <div class="page-container">
    <Grid>
      <a-alert v-if="appStore.menuFromServer && appStore.serverMenuStatus === 'error'" type="warning">
        {{ $t('system.menu.navigationLoadFailed') }}
        <template #action>
          <a-button size="small" @click="refreshMenus">{{ $t('common.action.refresh') }}</a-button>
        </template>
      </a-alert>
      <GridToolbar @refresh="refreshMenus">
        <template #prepend>
          <a-tooltip v-if="canCreateMenu" :content="$t('common.action.create')">
            <a-button type="primary" @click="handleCreate">
              <template #icon><icon-plus /></template>
              {{ $t('common.action.create') }}
            </a-button>
          </a-tooltip>
        </template>
        <template #extra>
          <a-tooltip :content="isAllExpanded ? $t('system.menu.collapseAll') : $t('system.menu.expandAll')">
            <a-button @click="toggleExpandAll">
              <template #icon>
                <icon-menu-fold v-if="isAllExpanded" />
                <icon-menu-unfold v-else />
              </template>
            </a-button>
          </a-tooltip>
        </template>
      </GridToolbar>
      <GridTable
        v-model:expanded-keys="expandedKeys"
        :loading="loading"
        :data="tableData"
        :columns="columns"
        :pagination="false"
        row-key="id"
      >
        <template #name="{ record }">
          <div class="menu-name-cell">
            <component :is="resolveMenuIcon(record.icon)" v-if="resolveMenuIcon(record.icon)" class="menu-icon" />
            <div class="menu-name-copy">
              <div class="menu-name-text">{{ record.name }}</div>
              <code class="menu-name-code">{{ record.code }}</code>
            </div>
            <a-tag v-if="!record.is_visible" size="small" color="gray">
              {{ $t('system.menu.hidden') }}
            </a-tag>
          </div>
        </template>
        <template #type="{ record }">
          <a-tag v-if="record.type === 'directory'" color="arcoblue" size="small">
            {{ $t('system.menu.types.directory') }}
          </a-tag>
          <a-tag v-else-if="record.type === 'page'" color="green" size="small">
            {{ $t('system.menu.types.page') }}
          </a-tag>
          <a-tag v-else color="orangered" size="small">
            {{ $t('system.menu.types.button') }}
          </a-tag>
        </template>
        <template #configuration="{ record }">
          <div v-if="record.component || record.permissions.length" class="menu-configuration">
            <span v-if="record.component" class="menu-component">{{ record.component }}</span>
            <div v-if="record.permissions.length" class="menu-permissions">
              <code v-for="permission in record.permissions" :key="permission.id" class="menu-code">
                {{ permission.name }}
              </code>
            </div>
          </div>
          <span v-else class="menu-empty">-</span>
        </template>
        <template #status="{ record }">
          <a-badge v-if="record.is_active" status="success" :text="$t('system.menu.status.active')" />
          <a-badge v-else status="danger" :text="$t('system.menu.status.inactive')" />
        </template>
        <template #action="{ record }">
          <a-space>
            <span v-if="record.type !== 'button' && canCreateMenu" class="menu-action">
              <a-tooltip :content="$t('system.menu.addChild')" mini>
                <a-button type="text" size="small" @click="handleCreateChild(record)">
                  <template #icon><icon-plus /></template>
                </a-button>
              </a-tooltip>
            </span>
            <span v-if="canUpdateMenu" class="menu-action">
              <a-tooltip :content="$t('system.menu.editModal.titleEdit')" mini>
                <a-button type="text" size="small" @click="handleEdit(record)">
                  <template #icon><icon-edit /></template>
                </a-button>
              </a-tooltip>
            </span>
            <span v-if="canDeleteMenu" class="menu-action">
              <a-tooltip :content="deleteTooltip(record)" mini>
                <a-button
                  type="text"
                  size="small"
                  status="danger"
                  :disabled="Boolean(record.children?.length)"
                  @click="handleDelete(record)"
                >
                  <template #icon><icon-delete /></template>
                </a-button>
              </a-tooltip>
            </span>
          </a-space>
        </template>
      </GridTable>
      <EditMenuModal ref="editModalRef" @success="handleMenuMutationSuccess" />
    </Grid>
  </div>
</template>

<script lang="ts" setup>
  import { ref, computed, onMounted } from 'vue';
  import { useI18n } from 'vue-i18n';
  import { Message } from '@arco-design/web-vue';
  import { useLoading, useModal } from '@/hooks';
  import usePermission from '@/hooks/permission';
  import { useAppStore } from '@/store';
  import { resolveMenuIcon } from '@/utils/menu-icons';
  import { queryMenuList, deleteMenu, type MenuRecord, type MenuResource } from '@/api/system/menu';
  import EditMenuModal from './components/EditMenuModal.vue';

  defineOptions({ name: 'SystemMenu' });

  const { t } = useI18n();
  const { confirmDelete } = useModal();
  const { loading, setLoading } = useLoading(false);
  const { hasPermission } = usePermission();
  const appStore = useAppStore();
  const tableData = ref<MenuRecord[]>([]);
  const expandedKeys = ref<number[]>([]);
  const editModalRef = ref<InstanceType<typeof EditMenuModal>>();
  const canCreateMenu = computed(() => hasPermission('system.menu.create'));
  const canUpdateMenu = computed(() => hasPermission('system.menu.update'));
  const canDeleteMenu = computed(() => hasPermission('system.menu.delete'));
  const canViewPermissionCatalog = computed(() => hasPermission('system.permission.view'));

  const deleteTooltip = (record: MenuRecord) => {
    if (record.children?.length) return t('system.menu.delete.hasChildren');
    return t('system.menu.delete.title');
  };

  const buildMenuTree = (catalog: MenuResource[]): MenuRecord[] => {
    const recordsById = new Map<number, MenuRecord>();

    catalog.forEach((record) => {
      const { type } = record;
      if (type !== 'directory' && type !== 'page' && type !== 'button') return;
      recordsById.set(record.id, { ...record, type, children: [] });
    });

    const roots: MenuRecord[] = [];
    recordsById.forEach((record) => {
      const parent = record.parent_id === null ? undefined : recordsById.get(record.parent_id);
      if (parent && parent.id !== record.id) {
        parent.children.push(record);
      } else {
        roots.push(record);
      }
    });

    return roots;
  };

  const collectExpandableKeys = (items: MenuRecord[]): number[] => {
    const keys: number[] = [];
    items.forEach((item) => {
      if (item.children.length) {
        keys.push(item.id);
        keys.push(...collectExpandableKeys(item.children));
      }
    });
    return keys;
  };

  const isAllExpanded = computed(() => {
    const allKeys = collectExpandableKeys(tableData.value);
    return allKeys.length > 0 && allKeys.every((key) => expandedKeys.value.includes(key));
  });

  const toggleExpandAll = () => {
    expandedKeys.value = isAllExpanded.value ? [] : collectExpandableKeys(tableData.value);
  };

  const columns = computed(() => [
    { title: t('system.menu.columns.type'), slotName: 'type', width: 96 },
    { title: t('system.menu.columns.name'), slotName: 'name', width: 240 },
    { title: t('system.menu.columns.path'), dataIndex: 'path', width: 180 },
    { title: t('system.menu.columns.configuration'), slotName: 'configuration', width: 260 },
    { title: t('system.menu.columns.sort'), dataIndex: 'sort', width: 72, align: 'center' as const },
    { title: t('system.menu.columns.status'), slotName: 'status', width: 88 },
    { title: t('system.menu.columns.operations'), slotName: 'action', width: 132, align: 'center' as const },
  ]);

  let listRequest: AbortController | undefined;
  const fetchData = async () => {
    listRequest?.abort();
    const request = new AbortController();
    listRequest = request;
    setLoading(true);
    try {
      const res = await queryMenuList(request.signal);
      if (request.signal.aborted) return;
      tableData.value = buildMenuTree(res.data);
      expandedKeys.value = collectExpandableKeys(tableData.value);
    } finally {
      if (listRequest === request) {
        listRequest = undefined;
        setLoading(false);
      }
    }
  };

  const handleCreate = () => {
    editModalRef.value?.onCreate(tableData.value, canViewPermissionCatalog.value);
  };

  const handleCreateChild = (record: MenuRecord) => {
    editModalRef.value?.onCreateChild(record, tableData.value, canViewPermissionCatalog.value);
  };

  const handleEdit = (record: MenuRecord) => {
    editModalRef.value?.onEdit(record, tableData.value, canViewPermissionCatalog.value);
  };

  const refreshMenus = () => {
    // Each request reports its own failure. A completed write must not be retried.
    const requests = [fetchData()];
    if (appStore.menuFromServer) requests.push(appStore.fetchServerMenuConfig({ force: true }));
    return Promise.allSettled(requests);
  };

  const handleMenuMutationSuccess = (bindingsChanged = false) => {
    if (bindingsChanged) appStore.clearServerMenu();
    return refreshMenus();
  };

  const handleDelete = (record: MenuRecord) => {
    if (record.children.length) return;

    confirmDelete({
      onDelete: async () => {
        await deleteMenu(record.id);
      },
      onSuccess: () => {
        Message.success(t('system.menu.delete.success'));
        refreshMenus();
      },
    });
  };

  onMounted(() => {
    fetchData().catch(() => undefined);
  });
</script>

<style lang="less" scoped>
  .menu-name-cell {
    display: flex;
    gap: 8px;
    align-items: center;
    min-width: 0;
  }

  .menu-action {
    display: inline-flex;
  }

  .menu-icon {
    flex-shrink: 0;
    font-size: 16px;
    color: var(--color-text-3);
  }

  .menu-name-copy {
    min-width: 0;
  }

  .menu-name-text {
    font-weight: 500;
    line-height: 1.4;
  }

  .menu-name-code {
    font-size: 12px;
    line-height: 1.4;
    color: var(--color-text-3);
    overflow-wrap: anywhere;
  }

  .menu-configuration {
    display: flex;
    flex-direction: column;
    gap: 4px;
    align-items: flex-start;
  }

  .menu-code {
    padding: 2px 6px;
    font-size: 12px;
    overflow-wrap: anywhere;
    background-color: var(--color-fill-2);
    border-radius: 2px;
  }

  .menu-permissions {
    display: flex;
    flex-wrap: wrap;
    gap: 4px;
  }

  .menu-component {
    font-size: 12px;
    color: var(--color-text-3);
    overflow-wrap: anywhere;
  }

  .menu-empty {
    color: var(--color-text-4);
  }
</style>
