import { SetMetadata } from "@nestjs/common"

export const PERMISSIONS_KEY = "permissions"
export const ANY_PERMISSIONS_KEY = "any_permissions"
export const GLOBAL_PERMISSIONS_KEY = "global_permissions"

/** User must have every listed permission (AND). */
export const RequirePermission = (...permissions: string[]) => SetMetadata(PERMISSIONS_KEY, permissions)

/** User must have at least one listed permission (OR). */
export const RequireAnyPermission = (...permissions: string[]) => SetMetadata(ANY_PERMISSIONS_KEY, permissions)

/**
 * Every listed permission must come from a platform-wide assignment (no state/district/ULB/ward).
 * For data shared by all tenants, such as the role catalog, where a scoped grant must not be enough.
 */
export const RequireGlobalPermission = (...permissions: string[]) => SetMetadata(GLOBAL_PERMISSIONS_KEY, permissions)
