import { adminApi } from '@/api/client';
import type { components, operations } from '@/api/generated/admin-api';
import type { ApiOperationResponse } from '@/api/openapi';

export const SYSTEM_CONFIG_TYPES = ['string', 'text', 'integer', 'boolean', 'json'] as const;

export type SystemConfigType = (typeof SYSTEM_CONFIG_TYPES)[number];
export type SystemConfigRecord = components['schemas']['SystemConfigResource'];
export type SystemConfigValue = SystemConfigRecord['value'];
export type SystemConfigObjectValue = Extract<SystemConfigValue, object>;

type GeneratedSystemConfigParams = NonNullable<operations['admin.system-configs.index']['parameters']['query']>;
export interface SystemConfigListParams extends GeneratedSystemConfigParams {
  current?: number;
  pageSize?: number;
}

export type SystemConfigRequestData = components['schemas']['StoreSystemConfigRequest'];
interface ConfigValues {
  string: string;
  text: string;
  integer: number | string;
  boolean: boolean | 0 | 1 | string;
  json: SystemConfigValue;
}

type ConfigValueInput =
  | { [T in SystemConfigType]: { type: T; value?: ConfigValues[T] | null } }[SystemConfigType]
  | { type?: undefined; value?: null };
export type SystemConfigWriteData = Omit<SystemConfigRequestData, 'type' | 'value'> & ConfigValueInput;
type UpdateRequest = components['schemas']['UpdateSystemConfigRequest'];
export type SystemConfigUpdateData = Omit<UpdateRequest, 'type' | 'value'> & ConfigValueInput;

type SystemConfigListResponse = ApiOperationResponse<'admin.system-configs.index', 200>;
type SystemConfigResponse = ApiOperationResponse<'admin.system-configs.show', 200>;
type SystemConfigCreateResponse = ApiOperationResponse<'admin.system-configs.store', 200>;
type SystemConfigUpdateResponse = ApiOperationResponse<'admin.system-configs.update', 200>;
type SystemConfigDeleteResponse = ApiOperationResponse<'admin.system-configs.destroy', 200>;

export function serializeSystemConfigValue<T extends SystemConfigType>(value: ConfigValues[T] | null, type: T): string | null {
  if (value === null) return null;
  if (type === 'json') {
    return JSON.stringify(value, (_, item) => {
      if (typeof item === 'number' && !Number.isFinite(item)) throw new TypeError('Non-finite JSON number');
      if (Number.isInteger(item) && !Number.isSafeInteger(item)) throw new TypeError('Unsafe JSON integer');
      if (item === undefined || typeof item === 'function' || typeof item === 'symbol') {
        throw new TypeError('Invalid JSON configuration value');
      }
      return item;
    });
  }

  if ((type === 'string' || type === 'text') && typeof value === 'string') return value;
  if (type === 'integer') {
    if (typeof value === 'number' && Number.isSafeInteger(value)) return String(value);
    if (typeof value === 'string' && /^[+-]?(0|[1-9]\d*)$/.test(value.trim()) && Number.isSafeInteger(Number(value)))
      return value;
  }
  if (type === 'boolean') {
    if (typeof value === 'boolean' || value === 0 || value === 1) return String(value);
    if (typeof value === 'string' && /^(0|1|true|false|yes|no|on|off)$/i.test(value.trim())) return value;
  }
  throw new TypeError(`Invalid ${type} configuration value`);
}

export function serializeSystemConfigPayload(data: SystemConfigWriteData): SystemConfigRequestData;
export function serializeSystemConfigPayload(data: SystemConfigUpdateData): UpdateRequest;
export function serializeSystemConfigPayload(data: SystemConfigUpdateData): UpdateRequest {
  const { value, ...fields } = data;
  if (value === undefined) return fields;
  if (value === null) return { ...fields, value: null };
  if (!data.type) throw new TypeError('A non-null configuration value requires an explicit type');
  return { ...fields, value: serializeSystemConfigValue(value, data.type) };
}

export function querySystemConfigList(params?: SystemConfigListParams) {
  return adminApi.get<unknown, SystemConfigListResponse>('/system-configs', { params });
}

export function querySystemConfigDetail(id: number) {
  return adminApi.get<unknown, SystemConfigResponse>(`/system-configs/${id}`);
}

export function createSystemConfig(data: SystemConfigWriteData) {
  return adminApi.post<unknown, SystemConfigCreateResponse>('/system-configs', serializeSystemConfigPayload(data));
}

export function updateSystemConfig(id: number, data: SystemConfigUpdateData) {
  return adminApi.patch<unknown, SystemConfigUpdateResponse>(`/system-configs/${id}`, serializeSystemConfigPayload(data));
}

export function deleteSystemConfig(id: number) {
  return adminApi.delete<unknown, SystemConfigDeleteResponse>(`/system-configs/${id}`);
}
