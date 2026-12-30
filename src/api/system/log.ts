import { adminApi } from '@/api/client';
import type { components, operations } from '@/api/generated/admin-api';
import type { ApiOperationResponse } from '@/api/openapi';

export type ActivityLogRecord = components['schemas']['ActivityLogResource'];
export type LoginLogRecord = components['schemas']['LoginLogResource'];
export type LogProperties = ActivityLogRecord['properties'] | LoginLogRecord['context'];
export type LogDateRange = [string, string];

export function toDateRange(value?: string[]): LogDateRange | undefined {
  return value?.length === 2 ? [value[0], value[1]] : undefined;
}

type LogListParams<T> = Omit<T, 'created_at[]'> & {
  created_at?: LogDateRange;
  current?: number;
  pageSize?: number;
};
export type ActivityLogListParams = LogListParams<NonNullable<operations['admin.activity-logs.index']['parameters']['query']>>;
export type LoginLogListParams = LogListParams<NonNullable<operations['admin.login-logs.index']['parameters']['query']>>;

type ActivityLogListResponse = ApiOperationResponse<'admin.activity-logs.index', 200>;
type LoginLogListResponse = ApiOperationResponse<'admin.login-logs.index', 200>;

function serializeLogParams(params: Record<string, unknown>) {
  const searchParams = new URLSearchParams();

  Object.entries(params).forEach(([key, value]) => {
    if (value === undefined || value === null || value === '') return;

    if (Array.isArray(value)) {
      value.forEach((item) => searchParams.append(`${key}[]`, String(item)));
      return;
    }

    let serializedValue: string;
    if (typeof value === 'boolean') {
      serializedValue = value ? '1' : '0';
    } else {
      serializedValue = String(value);
    }
    searchParams.append(key, serializedValue);
  });

  return searchParams.toString();
}

export function queryActivityLogList(params?: ActivityLogListParams) {
  return adminApi.get<unknown, ActivityLogListResponse>('/activity-logs', {
    params,
    paramsSerializer: serializeLogParams,
  });
}

export function queryLoginLogList(params?: LoginLogListParams) {
  return adminApi.get<unknown, LoginLogListResponse>('/login-logs', {
    params,
    paramsSerializer: serializeLogParams,
  });
}
