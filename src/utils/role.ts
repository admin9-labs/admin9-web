import type { RoleCreateData } from '@/api/system/role';
import { syncUserRoles } from '@/api/system/user';

function sameAssignmentIds(original: ReadonlySet<number>, selected: readonly number[]) {
  return original.size === selected.length && selected.every((id) => original.has(id));
}

export async function saveUserRolesIfChanged(userId: number, original: ReadonlySet<number>, selected: readonly number[]) {
  if (sameAssignmentIds(original, selected)) return false;
  await syncUserRoles(userId, { role_ids: [...selected] });
  return true;
}

export default function buildRoleWritePayload(
  name: string,
  permissionIds?: readonly number[],
  originalIds?: ReadonlySet<number>
): RoleCreateData {
  if (!permissionIds || (originalIds && sameAssignmentIds(originalIds, permissionIds))) {
    return { name };
  }
  return { name, permission_ids: [...permissionIds] };
}
