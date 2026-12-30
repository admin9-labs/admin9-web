<template>
  <a-modal
    :key="sessionGeneration"
    v-model:visible="visible"
    :title="$t(isEdit ? 'system.member.form.edit' : 'system.member.form.create')"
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
      <a-form ref="formRef" :model="formData" :rules="formRules" layout="vertical">
        <a-form-item :label="$t('system.member.form.name')" field="name">
          <a-input v-model="formData.name" :max-length="255" />
        </a-form-item>
        <a-form-item :label="$t('system.member.form.email')" field="email">
          <a-input v-model="formData.email" :max-length="255" />
        </a-form-item>
        <a-form-item :label="$t('system.member.form.mobile')" field="mobile">
          <a-input v-model="formData.mobile" :max-length="32" />
        </a-form-item>
        <template v-if="!isEdit">
          <a-form-item :label="$t('system.member.form.password')" field="password">
            <a-input-password v-model="formData.password" :max-length="255" autocomplete="new-password" />
          </a-form-item>
          <a-form-item :label="$t('system.member.form.passwordConfirmation')" field="password_confirmation">
            <a-input-password v-model="formData.password_confirmation" :max-length="255" autocomplete="new-password" />
          </a-form-item>
          <a-form-item :label="$t('system.member.form.isActive')" field="is_active">
            <a-switch v-model="formData.is_active" />
          </a-form-item>
        </template>
      </a-form>
    </a-spin>
  </a-modal>
</template>

<script lang="ts" setup>
  import { computed, reactive, ref } from 'vue';
  import { Message, type FormInstance } from '@arco-design/web-vue';
  import { useI18n } from 'vue-i18n';
  import { useVisible } from '@/hooks';
  import { createMember, queryMemberDetail, updateMember, type MemberRecord, type MemberUpdateData } from '@/api/system/member';
  import { apiFieldErrors } from '@/utils/api-error';

  defineOptions({ name: 'MemberFormModal' });

  const emit = defineEmits<{ success: [memberId: number | undefined] }>();
  const { t } = useI18n();
  const { visible, setVisible } = useVisible(false);
  const formRef = ref<FormInstance>();
  const editingId = ref<number>();
  const original = ref<MemberRecord>();
  const detailLoading = ref(false);
  const submitLoading = ref(false);
  const sessionGeneration = ref(0);
  const isEdit = computed(() => editingId.value !== undefined);

  const getDefaultForm = () => ({
    name: '',
    email: '',
    mobile: '',
    password: '',
    password_confirmation: '',
    is_active: true,
  });
  const formData = reactive(getDefaultForm());
  const normalizeIdentifier = (value: string) => value.trim() || null;
  const validateIdentifier = (_value: string, callback: (message?: string) => void) => {
    if (!normalizeIdentifier(formData.email) && !normalizeIdentifier(formData.mobile)) {
      callback(t('system.member.form.identifierRequired'));
      return;
    }
    callback();
  };
  const validatePassword = (value: string, callback: (message?: string) => void) => {
    if (!value) {
      callback(t('system.member.form.passwordRequired'));
      return;
    }
    if (value.length < 8 || value.length > 255) {
      callback(t('system.member.form.passwordLength'));
      return;
    }
    callback();
  };
  const validatePasswordConfirmation = (value: string, callback: (message?: string) => void) => {
    if (value !== formData.password) {
      callback(t('system.member.form.passwordMismatch'));
      return;
    }
    callback();
  };
  const formRules = computed(() => ({
    name: [{ required: original.value?.name !== null, message: t('system.member.form.name') }],
    email: [{ validator: validateIdentifier }, { type: 'email' as const, message: t('system.member.form.email.invalid') }],
    mobile: [{ validator: validateIdentifier }],
    password: [{ validator: validatePassword }],
    password_confirmation: [{ validator: validatePasswordConfirmation }],
  }));

  const onReset = () => {
    sessionGeneration.value += 1;
    editingId.value = undefined;
    original.value = undefined;
    detailLoading.value = false;
    submitLoading.value = false;
    Object.assign(formData, getDefaultForm());
    formRef.value?.resetFields();
  };
  const onCreate = () => {
    onReset();
    setVisible(true);
  };
  const onEdit = async (memberId: number) => {
    onReset();
    const requestGeneration = sessionGeneration.value;
    editingId.value = memberId;
    setVisible(true);
    detailLoading.value = true;
    try {
      const res = await queryMemberDetail(memberId);
      if (requestGeneration !== sessionGeneration.value || editingId.value !== memberId) return;
      const member = res.data;
      original.value = member;
      formData.name = member.name ?? '';
      formData.email = member.email ?? '';
      formData.mobile = member.mobile ?? '';
    } catch {
      if (requestGeneration === sessionGeneration.value && editingId.value === memberId) setVisible(false);
    } finally {
      if (requestGeneration === sessionGeneration.value && editingId.value === memberId) detailLoading.value = false;
    }
  };
  const isCurrentSession = (generation: number, targetMemberId: number | undefined) =>
    generation === sessionGeneration.value && editingId.value === targetMemberId;
  const onBeforeCancel = () => !submitLoading.value;
  const onSave = async (done: (closed: boolean) => void) => {
    const requestGeneration = sessionGeneration.value;
    const targetMemberId = editingId.value;
    if (detailLoading.value) {
      done(false);
      return false;
    }
    const errors = await formRef.value?.validate();
    if (!isCurrentSession(requestGeneration, targetMemberId)) return false;
    if (errors) {
      done(false);
      return false;
    }
    const name = formData.name.trim();
    const email = normalizeIdentifier(formData.email);
    const mobile = normalizeIdentifier(formData.mobile);
    submitLoading.value = true;
    try {
      if (targetMemberId !== undefined) {
        const changes: MemberUpdateData = {};
        if (name !== (original.value?.name ?? '')) changes.name = name;
        if (email !== original.value?.email) changes.email = email;
        if (mobile !== original.value?.mobile) changes.mobile = mobile;
        await updateMember(targetMemberId, changes);
        if (!isCurrentSession(requestGeneration, targetMemberId)) return false;
        Message.success(t('system.member.form.updateSuccess'));
      } else {
        await createMember({
          name,
          ...(email ? { email, mobile } : { mobile: formData.mobile.trim() }),
          password: formData.password,
          password_confirmation: formData.password_confirmation,
          is_active: formData.is_active,
        });
        if (!isCurrentSession(requestGeneration, targetMemberId)) return false;
        Message.success(t('system.member.form.createSuccess'));
      }
      emit('success', targetMemberId);
      done(true);
      return true;
    } catch (error) {
      if (!isCurrentSession(requestGeneration, targetMemberId)) return false;
      const fields = apiFieldErrors(error, Object.keys(formData));
      if (Object.keys(fields).length) formRef.value?.setFields(fields);
      done(false);
      return false;
    } finally {
      if (isCurrentSession(requestGeneration, targetMemberId)) submitLoading.value = false;
    }
  };
  defineExpose({ onCreate, onEdit });
</script>

<style scoped lang="less">
  .form-spin {
    width: 100%;
  }
</style>
