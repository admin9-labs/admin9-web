<template>
  <a-drawer
    v-model:visible="visible"
    :title="isEdit ? $t('system.role.editModal.titleEdit') : $t('system.role.editModal.titleCreate')"
    width="min(720px, 100vw)"
    :ok-loading="loading"
    :mask-closable="!submitLoading"
    :esc-to-close="!submitLoading"
    :closable="!submitLoading"
    :cancel-button-props="{ disabled: submitLoading }"
    unmount-on-close
    @before-ok="onSave"
    @before-cancel="onBeforeCancel"
    @close="onReset"
  >
    <a-form ref="formRef" :model="formData" :rules="formRules" :disabled="loading" layout="vertical">
      <a-form-item :label="$t('system.role.editModal.name')" field="name">
        <a-input
          v-model="formData.name"
          :max-length="100"
          :placeholder="$t('system.role.editModal.name.placeholder')"
          show-word-limit
        />
      </a-form-item>
      <a-form-item v-if="canManagePermissions" :label="$t('system.role.editModal.permissions')" field="permission_ids">
        <div class="permission-catalog">
          <div v-if="permissionGroups.length > 0" class="permission-toolbar">
            <a-checkbox :model-value="isAllChecked" :indeterminate="isAllIndeterminate" @change="handleSelectAllChange">
              {{ $t('system.role.editModal.selectAll') }}
            </a-checkbox>
            <a-link :hoverable="false" @click="toggleAllGroups">
              {{ isAllExpanded ? $t('system.role.editModal.collapseAll') : $t('system.role.editModal.expandAll') }}
            </a-link>
          </div>

          <a-empty v-if="permissionGroups.length === 0" :description="$t('system.role.editModal.permissionsEmpty')" />
          <div v-for="group in permissionGroups" v-else :key="group.key" class="permission-group">
            <div class="permission-group-header" @click="toggleGroup(group.key)">
              <a-checkbox
                :model-value="isGroupChecked(group)"
                :indeterminate="isGroupIndeterminate(group)"
                @click.stop
                @change="(checked: CheckboxValue) => handlePermissionChange(groupPermissionIds(group), checked)"
              >
                {{ group.label }}
              </a-checkbox>
              <span class="permission-group-count"> {{ selectedGroupCount(group) }}/{{ group.permissions.length }} </span>
              <icon-right :class="['permission-group-arrow', { expanded: expandedGroups.has(group.key) }]" />
            </div>
            <div v-show="expandedGroups.has(group.key)" class="permission-group-body">
              <a-checkbox
                v-for="permission in group.permissions"
                :key="permission.id"
                :model-value="formData.permission_ids.includes(permission.id)"
                class="permission-item"
                @change="(checked: CheckboxValue) => handlePermissionChange([permission.id], checked)"
              >
                <span class="permission-item-content">
                  <span class="permission-item-title">
                    {{ permission.display_name || permission.name }}
                    <a-tag v-if="!permission.is_active" size="small" color="gray">
                      {{ $t('system.role.editModal.inactive') }}
                    </a-tag>
                  </span>
                  <code class="permission-item-name">{{ permission.name }}</code>
                  <span v-if="permission.description" class="permission-item-description">
                    {{ permission.description }}
                  </span>
                </span>
              </a-checkbox>
            </div>
          </div>
        </div>
      </a-form-item>
    </a-form>
  </a-drawer>
</template>

<script lang="ts" setup>
  import { computed, reactive, ref } from 'vue';
  import { Message } from '@arco-design/web-vue';
  import type { FormInstance } from '@arco-design/web-vue';
  import { useI18n } from 'vue-i18n';
  import { useVisible } from '@/hooks';
  import { createRole, queryRoleDetail, updateRole, type RoleRecord } from '@/api/system/role';
  import type { PermissionRecord } from '@/api/system/permission';
  import { isCurrentEditorRequest } from '@/utils/async-editor';
  import buildRoleWritePayload from '@/utils/role';

  interface PermissionGroup {
    key: string;
    label: string;
    permissions: PermissionRecord[];
  }

  type CheckboxValue = boolean | (string | number | boolean)[];

  const emit = defineEmits<{ (e: 'success'): void }>();

  const { t } = useI18n();
  const { visible, setVisible } = useVisible();
  const detailLoading = ref(false);
  const submitLoading = ref(false);
  const loading = computed(() => detailLoading.value || submitLoading.value);
  const formRef = ref<FormInstance>();
  const editingId = ref<number | null>(null);
  const canManagePermissions = ref(false);
  const permissionGroups = ref<PermissionGroup[]>([]);
  const expandedGroups = ref<Set<string>>(new Set());
  let editorGeneration = 0;
  let originalPermissionIds: Set<number> | undefined;

  const formData = reactive({
    name: '',
    permission_ids: [] as number[],
  });

  const formRules = {
    name: [{ required: true, message: t('system.role.editModal.name.placeholder') }],
  };

  const isEdit = computed(() => editingId.value !== null);
  const allPermissionIds = computed(() =>
    permissionGroups.value.flatMap((group) => group.permissions.map((permission) => permission.id))
  );
  const isAllChecked = computed(
    () => allPermissionIds.value.length > 0 && allPermissionIds.value.every((id) => formData.permission_ids.includes(id))
  );
  const isAllIndeterminate = computed(() => {
    const selectedCount = allPermissionIds.value.filter((id) => formData.permission_ids.includes(id)).length;
    return selectedCount > 0 && selectedCount < allPermissionIds.value.length;
  });
  const isAllExpanded = computed(
    () => permissionGroups.value.length > 0 && permissionGroups.value.every((group) => expandedGroups.value.has(group.key))
  );

  const buildPermissionGroups = (permissions: PermissionRecord[]): PermissionGroup[] => {
    const groups = new Map<string, PermissionGroup>();

    permissions.forEach((permission) => {
      const key = permission.group?.trim() || '__ungrouped__';
      if (!groups.has(key)) {
        groups.set(key, {
          key,
          label: permission.group?.trim() || t('system.role.editModal.ungrouped'),
          permissions: [],
        });
      }
      groups.get(key)?.permissions.push(permission);
    });

    return Array.from(groups.values());
  };

  const expandAllGroups = () => {
    expandedGroups.value = new Set(permissionGroups.value.map((group) => group.key));
  };

  const toggleAllGroups = () => {
    if (isAllExpanded.value) expandedGroups.value.clear();
    else expandAllGroups();
  };

  const toggleGroup = (key: string) => {
    if (expandedGroups.value.has(key)) {
      expandedGroups.value.delete(key);
    } else {
      expandedGroups.value.add(key);
    }
  };

  const groupPermissionIds = (group: PermissionGroup) => group.permissions.map((permission) => permission.id);

  const selectedGroupCount = (group: PermissionGroup) =>
    groupPermissionIds(group).filter((id) => formData.permission_ids.includes(id)).length;

  const isGroupChecked = (group: PermissionGroup) =>
    group.permissions.length > 0 && groupPermissionIds(group).every((id) => formData.permission_ids.includes(id));

  const isGroupIndeterminate = (group: PermissionGroup) => {
    const selectedCount = selectedGroupCount(group);
    return selectedCount > 0 && selectedCount < group.permissions.length;
  };

  const handlePermissionChange = (ids: number[], checked: CheckboxValue) => {
    if (typeof checked !== 'boolean') return;
    const selected = new Set(formData.permission_ids);
    ids.forEach((id) => (checked ? selected.add(id) : selected.delete(id)));
    formData.permission_ids = Array.from(selected);
  };

  const handleSelectAllChange = (checked: CheckboxValue) => handlePermissionChange(allPermissionIds.value, checked);

  const onReset = () => {
    editorGeneration += 1;
    editingId.value = null;
    originalPermissionIds = undefined;
    canManagePermissions.value = false;
    permissionGroups.value = [];
    expandedGroups.value = new Set();
    formData.name = '';
    formData.permission_ids = [];
    detailLoading.value = false;
    submitLoading.value = false;
    formRef.value?.resetFields();
  };

  const onCreate = (permissions?: PermissionRecord[]) => {
    onReset();
    canManagePermissions.value = permissions !== undefined;
    permissionGroups.value = buildPermissionGroups(permissions ?? []);
    expandAllGroups();
    setVisible(true);
  };

  const onEdit = async (record: RoleRecord, permissions?: PermissionRecord[]) => {
    onReset();
    const request = { generation: editorGeneration, target: record.id };
    canManagePermissions.value = permissions !== undefined;
    permissionGroups.value = buildPermissionGroups(permissions ?? []);
    expandAllGroups();
    editingId.value = record.id;
    formData.name = record.name;
    formData.permission_ids = record.permissions?.map((permission) => permission.id) ?? [];
    setVisible(true);
    detailLoading.value = true;

    try {
      const res = await queryRoleDetail(record.id);
      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return;
      formData.name = res.data.name;
      if (canManagePermissions.value) {
        formData.permission_ids = res.data.permissions.map((permission) => permission.id);
        originalPermissionIds = new Set(formData.permission_ids);
      }
    } catch {
      if (isCurrentEditorRequest(editorGeneration, editingId.value, request)) setVisible(false);
    } finally {
      if (isCurrentEditorRequest(editorGeneration, editingId.value, request)) detailLoading.value = false;
    }
  };

  const onBeforeCancel = () => !submitLoading.value;
  const onSave = async (done: (closed: boolean) => void) => {
    if (loading.value) return false;
    const request = { generation: editorGeneration, target: editingId.value };
    submitLoading.value = true;
    try {
      formData.name = formData.name.trim();
      const errors = await formRef.value?.validate();
      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return false;
      if (errors) {
        done(false);
        return false;
      }

      const creating = request.target === null;
      const payload = buildRoleWritePayload(
        formData.name,
        canManagePermissions.value ? formData.permission_ids : undefined,
        originalPermissionIds
      );
      if (creating) {
        await createRole(payload);
      } else {
        await updateRole(request.target as number, payload);
      }

      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return false;
      Message.success(t(creating ? 'system.role.editModal.createSuccess' : 'system.role.editModal.updateSuccess'));
      emit('success');
      done(true);
      return true;
    } catch {
      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return false;
      done(false);
      return false;
    } finally {
      if (isCurrentEditorRequest(editorGeneration, editingId.value, request)) submitLoading.value = false;
    }
  };

  defineExpose({ onCreate, onEdit });
</script>

<style scoped lang="less">
  .permission-catalog {
    width: 100%;
  }

  .permission-toolbar {
    display: flex;
    align-items: center;
    justify-content: space-between;
    margin-bottom: 12px;
  }

  .permission-group {
    margin-bottom: 12px;
    overflow: hidden;
    border: 1px solid var(--color-border-2);
    border-radius: 6px;
  }

  .permission-group-header {
    display: flex;
    gap: 8px;
    align-items: center;
    padding: 10px 12px;
    cursor: pointer;
    user-select: none;
    background-color: var(--color-fill-2);
  }

  .permission-group-count {
    margin-left: auto;
    font-size: 12px;
    color: var(--color-text-3);
  }

  .permission-group-arrow {
    font-size: 12px;
    color: var(--color-text-3);
    transition: transform 0.2s;

    &.expanded {
      transform: rotate(90deg);
    }
  }

  .permission-group-body {
    display: grid;
    grid-template-columns: repeat(2, minmax(0, 1fr));
  }

  .permission-item {
    min-width: 0;
    padding: 12px;
    border-top: 1px solid var(--color-border-1);

    &:nth-child(odd) {
      border-right: 1px solid var(--color-border-1);
    }

    :deep(.arco-checkbox-label) {
      min-width: 0;
    }
  }

  .permission-item-content {
    display: flex;
    flex-direction: column;
    gap: 3px;
    min-width: 0;
  }

  .permission-item-title {
    display: flex;
    gap: 6px;
    align-items: center;
    font-weight: 500;
  }

  .permission-item-name,
  .permission-item-description {
    overflow: hidden;
    text-overflow: ellipsis;
    font-size: 12px;
    color: var(--color-text-3);
    white-space: nowrap;
  }

  .permission-item-name {
    font-family: monospace;
  }

  @media (width <= 768px) {
    .permission-group-body {
      grid-template-columns: minmax(0, 1fr);
    }

    .permission-item:nth-child(odd) {
      border-right: none;
    }
  }
</style>
