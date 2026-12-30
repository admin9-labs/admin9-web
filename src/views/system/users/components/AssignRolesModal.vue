<template>
  <a-modal
    v-model:visible="visible"
    :title="$t('system.user.rolesModal.title')"
    :ok-loading="submitLoading"
    :mask-closable="!submitLoading"
    :esc-to-close="!submitLoading"
    :closable="!submitLoading"
    :cancel-button-props="{ disabled: submitLoading }"
    unmount-on-close
    @before-ok="onSave"
    @before-cancel="onBeforeCancel"
    @close="onReset"
  >
    <a-spin :loading="detailLoading" class="form-spin">
      <a-form ref="formRef" :model="formData" :disabled="detailLoading || submitLoading" layout="vertical">
        <a-form-item :label="$t('system.user.rolesModal.roles')" field="role_ids">
          <a-select
            v-model="formData.role_ids"
            :placeholder="$t('system.user.rolesModal.roles.placeholder')"
            allow-clear
            multiple
          >
            <a-option v-for="role in roleOptions" :key="role.id" :value="role.id">
              {{ role.name }}
            </a-option>
          </a-select>
        </a-form-item>
      </a-form>
    </a-spin>
  </a-modal>
</template>

<script lang="ts" setup>
  import { reactive, ref } from 'vue';
  import { Message, type FormInstance } from '@arco-design/web-vue';
  import { useI18n } from 'vue-i18n';
  import { useVisible } from '@/hooks';
  import { queryRoleList, type RoleRecord } from '@/api/system/role';
  import { queryUserDetail } from '@/api/system/user';
  import { saveUserRolesIfChanged } from '@/utils/role';
  import { isCurrentEditorRequest } from '@/utils/async-editor';

  const emit = defineEmits<{ success: [userId: number] }>();

  const { t } = useI18n();
  const { visible, setVisible } = useVisible(false);
  const formRef = ref<FormInstance>();
  const editingId = ref<number>();
  const roleOptions = ref<RoleRecord[]>([]);
  const reservedRoleNames = new Set(['super-admin', 'system-admin']);
  const detailLoading = ref(false);
  const submitLoading = ref(false);
  const formData = reactive({ role_ids: [] as number[] });
  let originalRoleIds: Set<number> | undefined;
  let editorGeneration = 0;

  const onReset = () => {
    editorGeneration += 1;
    editingId.value = undefined;
    originalRoleIds = undefined;
    roleOptions.value = [];
    formData.role_ids = [];
    detailLoading.value = false;
    submitLoading.value = false;
    formRef.value?.resetFields();
  };

  const onEdit = async (userId: number, allowReservedRoles: boolean) => {
    onReset();
    const request = { generation: editorGeneration, target: userId };
    editingId.value = userId;
    setVisible(true);
    detailLoading.value = true;
    try {
      const [userRes, roleRes] = await Promise.all([queryUserDetail(userId), queryRoleList()]);
      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return;
      roleOptions.value = allowReservedRoles ? roleRes.data : roleRes.data.filter((role) => !reservedRoleNames.has(role.name));
      formData.role_ids = userRes.data.roles.map((role) => role.id);
      originalRoleIds = new Set(formData.role_ids);
    } catch {
      if (isCurrentEditorRequest(editorGeneration, editingId.value, request)) setVisible(false);
    } finally {
      if (isCurrentEditorRequest(editorGeneration, editingId.value, request)) detailLoading.value = false;
    }
  };

  const onBeforeCancel = () => !submitLoading.value;
  const onSave = async (done: (closed: boolean) => void) => {
    const request = { generation: editorGeneration, target: editingId.value };
    if (submitLoading.value || detailLoading.value || request.target === undefined || !originalRoleIds) {
      done(false);
      return false;
    }

    submitLoading.value = true;
    try {
      const changed = await saveUserRolesIfChanged(request.target, originalRoleIds, formData.role_ids);
      if (!isCurrentEditorRequest(editorGeneration, editingId.value, request)) return false;
      if (changed) {
        Message.success(t('system.user.rolesModal.success'));
        emit('success', request.target);
      }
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

  defineExpose({ onEdit });
</script>

<style scoped lang="less">
  .form-spin {
    width: 100%;
  }
</style>
