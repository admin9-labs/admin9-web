import { adminApi } from '@/api/client';
import type { components } from '@/api/generated/admin-api';
import type { ApiOperationResponse } from '@/api/openapi';

export type RoleRecord = components['schemas']['RoleResource'];
export type RoleCreateData = components['schemas']['StoreRoleRequest'];
export type RoleUpdateData = components['schemas']['UpdateRoleRequest'];

export function queryRoleList() {
  return adminApi.get<unknown, ApiOperationResponse<'admin.roles.index', 200>>('/roles');
}

export function queryRoleDetail(roleId: number) {
  return adminApi.get<unknown, ApiOperationResponse<'admin.roles.show', 200>>(`/roles/${roleId}`);
}

export function createRole(data: RoleCreateData) {
  return adminApi.post<unknown, ApiOperationResponse<'admin.roles.store', 200>>('/roles', data);
}

export function updateRole(roleId: number, data: RoleUpdateData) {
  return adminApi.patch<unknown, ApiOperationResponse<'admin.roles.update', 200>>(`/roles/${roleId}`, data);
}

export function deleteRole(roleId: number) {
  return adminApi.delete<unknown, ApiOperationResponse<'admin.roles.destroy', 200>>(`/roles/${roleId}`);
}
