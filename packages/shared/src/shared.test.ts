import { describe, it, expect } from 'vitest';
import {
  UserRole,
  hasPermission,
  redactRestrictedFields,
  RESTRICTED_CONTACT_FIELDS_BY_ROLE,
} from './roles.js';
import { toMinorUnits, fromMinorUnits, computeWeightedMinor, formatMinorCurrency } from './currency.js';

describe('shared RBAC and currency helpers', () => {
  it('enforces role permissions and support field restrictions', () => {
    expect(hasPermission(UserRole.CRM_ADMIN, 'admin:ai_ops')).toBe(true);
    expect(hasPermission(UserRole.SALES_REP, 'admin:ai_ops')).toBe(false);
    expect(hasPermission(UserRole.SUPPORT_USER, 'opportunities:write')).toBe(false);
    expect(hasPermission(UserRole.MARKETING_USER, 'leads:import')).toBe(true);

    const contact = {
      id: 'c1',
      firstName: 'Ada',
      email: 'ada@example.com',
      lifetimeValueMinor: 500000,
      taxIdentifier: 'TAX-999',
    };
    const redacted = redactRestrictedFields(
      contact,
      RESTRICTED_CONTACT_FIELDS_BY_ROLE[UserRole.SUPPORT_USER]
    );
    expect(redacted.firstName).toBe('Ada');
    expect('lifetimeValueMinor' in redacted).toBe(false);
    expect('taxIdentifier' in redacted).toBe(false);
  });

  it('performs exact integer minor currency calculations', () => {
    expect(toMinorUnits(1250.5, 'USD')).toBe(125050);
    expect(fromMinorUnits(125050, 'USD')).toBe(1250.5);
    expect(computeWeightedMinor(100000, 35)).toBe(35000);
    expect(formatMinorCurrency(125050, 'USD')).toContain('1,250.50');
  });
});
