export const UserRole = {
  SALES_REP: 'SALES_REP',
  SALES_MANAGER: 'SALES_MANAGER',
  MARKETING_USER: 'MARKETING_USER',
  SUPPORT_USER: 'SUPPORT_USER',
  CRM_ADMIN: 'CRM_ADMIN',
} as const;

export type UserRole = (typeof UserRole)[keyof typeof UserRole];

export const ALL_ROLES: UserRole[] = [
  UserRole.SALES_REP,
  UserRole.SALES_MANAGER,
  UserRole.MARKETING_USER,
  UserRole.SUPPORT_USER,
  UserRole.CRM_ADMIN,
];

export type Permission =
  | 'leads:read'
  | 'leads:write'
  | 'leads:convert'
  | 'leads:assign'
  | 'leads:import'
  | 'contacts:read'
  | 'contacts:write'
  | 'contacts:merge'
  | 'companies:read'
  | 'companies:write'
  | 'opportunities:read'
  | 'opportunities:write'
  | 'opportunities:move_stage'
  | 'opportunities:collaborate'
  | 'opportunities:forecast'
  | 'opportunities:approve'
  | 'activities:read'
  | 'activities:write'
  | 'tasks:read'
  | 'tasks:write'
  | 'notes:read'
  | 'notes:write'
  | 'duplicates:read'
  | 'duplicates:merge'
  | 'automations:read'
  | 'automations:write'
  | 'integrations:read'
  | 'integrations:write'
  | 'consent:read'
  | 'consent:write'
  | 'analytics:read'
  | 'ai:use'
  | 'ai:agent_run'
  | 'ai:agent_approve'
  | 'admin:users'
  | 'admin:pipelines'
  | 'admin:custom_fields'
  | 'admin:audit'
  | 'admin:ai_ops'
  | 'admin:incidents';

export const ROLE_PERMISSIONS: Record<UserRole, readonly Permission[]> = {
  SALES_REP: [
    'leads:read',
    'leads:write',
    'leads:convert',
    'contacts:read',
    'contacts:write',
    'companies:read',
    'companies:write',
    'opportunities:read',
    'opportunities:write',
    'opportunities:move_stage',
    'activities:read',
    'activities:write',
    'tasks:read',
    'tasks:write',
    'notes:read',
    'notes:write',
    'analytics:read',
    'ai:use',
    'ai:agent_run',
    'ai:agent_approve',
  ],
  SALES_MANAGER: [
    'leads:read',
    'leads:write',
    'leads:convert',
    'leads:assign',
    'contacts:read',
    'contacts:write',
    'companies:read',
    'companies:write',
    'opportunities:read',
    'opportunities:write',
    'opportunities:move_stage',
    'opportunities:collaborate',
    'opportunities:forecast',
    'opportunities:approve',
    'activities:read',
    'activities:write',
    'tasks:read',
    'tasks:write',
    'notes:read',
    'notes:write',
    'duplicates:read',
    'analytics:read',
    'automations:read',
    'ai:use',
    'ai:agent_run',
    'ai:agent_approve',
  ],
  MARKETING_USER: [
    'leads:read',
    'leads:write',
    'leads:import',
    'contacts:read',
    'contacts:write',
    'companies:read',
    'activities:read',
    'tasks:read',
    'tasks:write',
    'notes:read',
    'notes:write',
    'duplicates:read',
    'duplicates:merge',
    'consent:read',
    'consent:write',
    'integrations:read',
    'analytics:read',
    'ai:use',
  ],
  SUPPORT_USER: [
    'contacts:read',
    'companies:read',
    'activities:read',
    'activities:write',
    'tasks:read',
    'tasks:write',
    'notes:read',
    'notes:write',
    'consent:read',
    'ai:use',
  ],
  CRM_ADMIN: [
    'leads:read',
    'leads:write',
    'leads:convert',
    'leads:assign',
    'leads:import',
    'contacts:read',
    'contacts:write',
    'contacts:merge',
    'companies:read',
    'companies:write',
    'opportunities:read',
    'opportunities:write',
    'opportunities:move_stage',
    'opportunities:collaborate',
    'opportunities:forecast',
    'opportunities:approve',
    'activities:read',
    'activities:write',
    'tasks:read',
    'tasks:write',
    'notes:read',
    'notes:write',
    'duplicates:read',
    'duplicates:merge',
    'automations:read',
    'automations:write',
    'integrations:read',
    'integrations:write',
    'consent:read',
    'consent:write',
    'analytics:read',
    'ai:use',
    'ai:agent_run',
    'ai:agent_approve',
    'admin:users',
    'admin:pipelines',
    'admin:custom_fields',
    'admin:audit',
    'admin:ai_ops',
    'admin:incidents',
  ],
};

export function hasPermission(role: UserRole, permission: Permission): boolean {
  return ROLE_PERMISSIONS[role]?.includes(permission) ?? false;
}

/**
 * Field-level access restrictions enforced on the backend before serialization.
 * Support users cannot read commercial pricing/margin/billing identifiers or internal sales strategy fields.
 */
export const RESTRICTED_CONTACT_FIELDS_BY_ROLE: Partial<Record<UserRole, readonly string[]>> = {
  SUPPORT_USER: ['lifetimeValueMinor', 'dealMarginNote', 'taxIdentifier', 'acquisitionCostMinor'],
  MARKETING_USER: ['taxIdentifier'],
};

export const RESTRICTED_COMPANY_FIELDS_BY_ROLE: Partial<Record<UserRole, readonly string[]>> = {
  SUPPORT_USER: ['annualRevenueMinor', 'billingTaxId', 'creditLimitMinor', 'accountTierInternal'],
};

export function redactRestrictedFields<T extends Record<string, unknown>>(
  record: T,
  restrictedFields: readonly string[] | undefined
): T {
  if (!restrictedFields || restrictedFields.length === 0) return record;
  const copy = { ...record };
  for (const field of restrictedFields) {
    if (field in copy) {
      delete copy[field];
    }
  }
  return copy;
}
