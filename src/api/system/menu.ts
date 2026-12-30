import { adminApi } from '@/api/client';
import type { components } from '@/api/generated/admin-api';
import type { ApiOperationResponse } from '@/api/openapi';

export type MenuType = NonNullable<components['schemas']['StoreMenuRequest']['type']>;
export type MenuResource = components['schemas']['MenuResource'];
export type MenuPermission = MenuResource['permissions'][number];

export interface MenuRecord extends Omit<MenuResource, 'type'> {
  type: MenuType;
  children: MenuRecord[];
}

export type MenuCreateData = components['schemas']['StoreMenuRequest'];
export type MenuUpdateData = components['schemas']['UpdateMenuRequest'];
type MenuListResponse = ApiOperationResponse<'admin.menus.index', 200>;
type MenuDetailResponse = ApiOperationResponse<'admin.menus.show', 200>;
type MenuCreateResponse = ApiOperationResponse<'admin.menus.store', 200>;
type MenuUpdateResponse = ApiOperationResponse<'admin.menus.update', 200>;
type MenuDeleteResponse = ApiOperationResponse<'admin.menus.destroy', 200>;

/** Complete menu catalog for the management UI. */
export function queryMenuList(signal?: AbortSignal) {
  return adminApi.get<unknown, MenuListResponse>('/menus', { signal });
}

export { getMenuList as queryMenuTree } from '../user';

export function queryMenuDetail(menuId: number) {
  return adminApi.get<unknown, MenuDetailResponse>(`/menus/${menuId}`);
}

export function createMenu(data: MenuCreateData) {
  return adminApi.post<unknown, MenuCreateResponse>('/menus', data);
}

export function updateMenu(menuId: number, data: MenuUpdateData) {
  return adminApi.patch<unknown, MenuUpdateResponse>(`/menus/${menuId}`, data);
}

export function deleteMenu(menuId: number) {
  return adminApi.delete<unknown, MenuDeleteResponse>(`/menus/${menuId}`);
}
