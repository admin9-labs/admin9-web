import { adminApi } from '@/api/client';
import type { components, operations } from '@/api/generated/admin-api';
import type { ApiOperationResponse } from '@/api/openapi';

export type DictItemRecord = components['schemas']['DictionaryItemResource'];
export type DictTypeRecord = components['schemas']['DictionaryTypeResource'];

export type DictTypeListParams = NonNullable<operations['admin.dictionary-types.index']['parameters']['query']>;
export type DictTypeCreateData = components['schemas']['StoreDictionaryTypeRequest'];
export type DictTypeUpdateData = components['schemas']['UpdateDictionaryTypeRequest'];

export type DictItemListParams = NonNullable<operations['admin.dictionary-items.index']['parameters']['query']>;
export type DictItemCreateData = components['schemas']['StoreDictionaryItemRequest'];
export type DictItemUpdateData = components['schemas']['UpdateDictionaryItemRequest'];

type DictTypeListResponse = ApiOperationResponse<'admin.dictionary-types.index', 200>;
type DictTypeDetailResponse = ApiOperationResponse<'admin.dictionary-types.show', 200>;
type DictTypeCreateResponse = ApiOperationResponse<'admin.dictionary-types.store', 200>;
type DictTypeUpdateResponse = ApiOperationResponse<'admin.dictionary-types.update', 200>;
type DictTypeDeleteResponse = ApiOperationResponse<'admin.dictionary-types.destroy', 200>;
type DictItemListResponse = ApiOperationResponse<'admin.dictionary-items.index', 200>;
type DictItemDetailResponse = ApiOperationResponse<'admin.dictionary-items.show', 200>;
type DictItemCreateResponse = ApiOperationResponse<'admin.dictionary-items.store', 200>;
type DictItemUpdateResponse = ApiOperationResponse<'admin.dictionary-items.update', 200>;
type DictItemDeleteResponse = ApiOperationResponse<'admin.dictionary-items.destroy', 200>;

export function queryDictTypeList(params?: DictTypeListParams) {
  return adminApi.get<unknown, DictTypeListResponse>('/dictionary-types', { params });
}

export function queryDictTypeDetail(id: number) {
  return adminApi.get<unknown, DictTypeDetailResponse>(`/dictionary-types/${id}`);
}

export function createDictType(data: DictTypeCreateData) {
  return adminApi.post<unknown, DictTypeCreateResponse>('/dictionary-types', data);
}

export function updateDictType(id: number, data: DictTypeUpdateData) {
  return adminApi.patch<unknown, DictTypeUpdateResponse>(`/dictionary-types/${id}`, data);
}

export function deleteDictType(id: number) {
  return adminApi.delete<unknown, DictTypeDeleteResponse>(`/dictionary-types/${id}`);
}

export function queryDictItemList(params?: DictItemListParams) {
  return adminApi.get<unknown, DictItemListResponse>('/dictionary-items', { params });
}

export function queryDictItemDetail(id: number) {
  return adminApi.get<unknown, DictItemDetailResponse>(`/dictionary-items/${id}`);
}

export function createDictItem(data: DictItemCreateData) {
  return adminApi.post<unknown, DictItemCreateResponse>('/dictionary-items', data);
}

export function updateDictItem(id: number, data: DictItemUpdateData) {
  return adminApi.patch<unknown, DictItemUpdateResponse>(`/dictionary-items/${id}`, data);
}

export function deleteDictItem(id: number) {
  return adminApi.delete<unknown, DictItemDeleteResponse>(`/dictionary-items/${id}`);
}
