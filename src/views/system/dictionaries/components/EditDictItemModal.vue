<template>
  <a-modal
    v-model:visible="visible"
    :title="isEdit ? $t('system.dict.editItemModal.titleEdit') : $t('system.dict.editItemModal.titleCreate')"
    :ok-loading="detailLoading || submitLoading"
    :mask-closable="!submitLoading"
    :esc-to-close="!submitLoading"
    :closable="!submitLoading"
    :cancel-button-props="{ disabled: submitLoading }"
    width="min(560px, calc(100vw - 32px))"
    unmount-on-close
    @before-ok="onSave"
    @before-cancel="onBeforeCancel"
    @close="resetForm"
  >
    <a-form ref="formRef" :model="formData" :rules="formRules" :disabled="detailLoading || submitLoading" layout="vertical">
      <a-row :gutter="16">
        <a-col :xs="24" :sm="12">
          <a-form-item :label="$t('system.dict.editItemModal.name')" field="name">
            <a-input v-model="formData.name" :placeholder="$t('system.dict.editItemModal.name.placeholder')" />
          </a-form-item>
        </a-col>
        <a-col :xs="24" :sm="12">
          <a-form-item :label="$t('system.dict.editItemModal.code')" field="code">
            <a-input v-model="formData.code" :placeholder="$t('system.dict.editItemModal.code.placeholder')" />
          </a-form-item>
        </a-col>
      </a-row>
      <a-form-item :label="$t('system.dict.editItemModal.value')" field="value">
        <a-input
          v-model="formData.value"
          :max-length="255"
          :placeholder="$t('system.dict.editItemModal.value.placeholder')"
          show-word-limit
        />
      </a-form-item>
      <a-form-item :label="$t('system.dict.editItemModal.description')" field="description">
        <a-textarea
          v-model="formData.description"
          :max-length="1000"
          :placeholder="$t('system.dict.editItemModal.description.placeholder')"
          show-word-limit
        />
      </a-form-item>
      <a-form-item
        :label="$t('system.dict.editItemModal.meta')"
        field="meta"
        :extra="hasUnsafeOriginalMeta ? $t('system.dict.editItemModal.metaPrecision') : undefined"
      >
        <a-textarea
          v-model="formData.meta"
          :auto-size="{ minRows: 3, maxRows: 8 }"
          :placeholder="$t('system.dict.editItemModal.meta.placeholder')"
        />
      </a-form-item>
      <a-row :gutter="16">
        <a-col :xs="24" :sm="12">
          <a-form-item :label="$t('system.dict.editItemModal.sort')" field="sort">
            <a-input-number v-model="formData.sort" :min="0" :precision="0" style="width: 100%" />
          </a-form-item>
        </a-col>
        <a-col :xs="24" :sm="12">
          <a-form-item :label="$t('system.dict.editItemModal.isActive')" field="is_active">
            <a-switch v-model="formData.is_active" />
          </a-form-item>
        </a-col>
      </a-row>
    </a-form>
  </a-modal>
</template>

<script lang="ts" setup>
  import { computed, reactive, ref } from 'vue';
  import { useI18n } from 'vue-i18n';
  import { Message } from '@arco-design/web-vue';
  import type { FormInstance } from '@arco-design/web-vue';
  import { useVisible } from '@/hooks';
  import { createDictItem, queryDictItemDetail, updateDictItem, type DictItemRecord } from '@/api/system/dict';

  defineOptions({ name: 'EditDictItemModal' });

  const props = defineProps<{ typeId?: number }>();
  const emit = defineEmits<{ (event: 'success'): void }>();
  const { t } = useI18n();
  const { visible, setVisible } = useVisible(false);
  const formRef = ref<FormInstance>();
  const editId = ref<number>();
  const submitLoading = ref(false);
  let sessionGeneration = 0;
  const isEdit = computed(() => editId.value !== undefined);
  const originalMeta = ref<string>();
  const hasUnsafeOriginalMeta = ref(false);
  const detailLoading = computed(() => isEdit.value && originalMeta.value === undefined);

  const getDefaultForm = () => ({
    name: '',
    code: '',
    value: '',
    description: '',
    meta: '',
    sort: 0,
    is_active: true,
  });

  const formData = reactive(getDefaultForm());
  const codePattern = /^[a-z][a-z0-9_.-]*$/;
  const unsafeNumber = (item: unknown) =>
    typeof item === 'number' && (!Number.isFinite(item) || (Number.isInteger(item) && !Number.isSafeInteger(item)));
  const parseMeta = (value: string) =>
    JSON.parse(value, (_, item) => {
      if (unsafeNumber(item)) throw new RangeError('Unsafe metadata number');
      return item;
    });
  const validateMeta = (value: string | undefined, callback: (message?: string) => void) => {
    if (value === originalMeta.value || !value?.trim()) {
      callback();
      return;
    }
    try {
      const parsed = parseMeta(value);
      if (parsed === null || typeof parsed !== 'object') {
        callback(t('system.dict.validation.itemMeta'));
        return;
      }
      callback();
    } catch (error) {
      callback(t(error instanceof RangeError ? 'system.dict.validation.itemMetaNumber' : 'system.dict.validation.itemMeta'));
    }
  };
  const formRules = {
    name: [{ required: true, maxLength: 100, message: t('system.dict.validation.itemName') }],
    code: [
      { required: true, message: t('system.dict.validation.itemCodeRequired') },
      { match: codePattern, maxLength: 100, message: t('system.dict.validation.codeFormat') },
    ],
    meta: [{ validator: validateMeta }],
  };

  const resetForm = () => {
    sessionGeneration += 1;
    editId.value = undefined;
    originalMeta.value = undefined;
    hasUnsafeOriginalMeta.value = false;
    submitLoading.value = false;
    Object.assign(formData, getDefaultForm());
    formRef.value?.resetFields();
  };

  const onCreate = () => {
    resetForm();
    setVisible(true);
  };

  const isCurrentSession = (generation: number, targetId: number | undefined) =>
    generation === sessionGeneration && editId.value === targetId;
  const onEdit = async ({ id }: DictItemRecord) => {
    resetForm();
    const generation = sessionGeneration;
    editId.value = id;
    setVisible(true);
    try {
      // The list may substitute null for legacy metadata that fits the detail response.
      const { data: record } = await queryDictItemDetail(id);
      if (!isCurrentSession(generation, id)) return;
      const displayMeta = (_key: string, item: unknown) => {
        if (unsafeNumber(item)) hasUnsafeOriginalMeta.value = true;
        return item;
      };
      originalMeta.value = record.meta === null ? '' : JSON.stringify(record.meta, displayMeta, 2);
      Object.assign(formData, {
        name: record.name,
        code: record.code,
        value: record.value ?? '',
        description: record.description ?? '',
        meta: originalMeta.value,
        sort: record.sort,
        is_active: record.is_active,
      });
    } catch {
      if (isCurrentSession(generation, id)) setVisible(false);
    }
  };
  const onBeforeCancel = () => !submitLoading.value;

  const onSave = async (done: (closed: boolean) => void) => {
    if (detailLoading.value || submitLoading.value) {
      done(false);
      return;
    }
    const requestGeneration = sessionGeneration;
    const targetId = editId.value;
    submitLoading.value = true;
    try {
      const errors = await formRef.value?.validate();
      if (!isCurrentSession(requestGeneration, targetId)) return;
      if (errors) {
        done(false);
        return;
      }

      const { meta, ...fields } = formData;
      const payload = {
        ...fields,
        value: fields.value || null,
        description: fields.description || null,
        ...(meta === originalMeta.value ? {} : { meta: meta?.trim() ? parseMeta(meta) : null }),
      };

      if (targetId !== undefined) {
        await updateDictItem(targetId, payload);
        if (!isCurrentSession(requestGeneration, targetId)) return;
        Message.success(t('system.dict.editItemModal.updateSuccess'));
      } else if (props.typeId !== undefined) {
        await createDictItem({
          dictionary_type_id: props.typeId,
          ...payload,
        });
        if (!isCurrentSession(requestGeneration, targetId)) return;
        Message.success(t('system.dict.editItemModal.createSuccess'));
      } else {
        done(false);
        return;
      }

      emit('success');
      done(true);
    } catch {
      if (isCurrentSession(requestGeneration, targetId)) done(false);
    } finally {
      if (isCurrentSession(requestGeneration, targetId)) submitLoading.value = false;
    }
  };

  defineExpose({ onCreate, onEdit });
</script>
