import { describe, expect, it } from 'vitest';
import {
  ADMIN_UID,
  authRoleForAccount,
  hashPassword,
  isActiveAdminAccount,
  isActiveCustomerAccount,
  isAuthorizedAdminAccount,
  normalizeIndianPhone,
  normalizeTenDigitIndianPhone,
  phoneLookupId,
  validPassword,
  verifyPassword,
} from './auth-utils';

describe('Indian phone and password helpers', () => {
  it('allows password recovery only for active customer accounts', () => {
    expect(isActiveCustomerAccount('customer', 'ACTIVE')).toBe(true);
    expect(isActiveCustomerAccount('CUSTOMER', 'ACTIVE')).toBe(true);
    expect(isActiveCustomerAccount('CUSTOMER', ' active ')).toBe(true);
    expect(isActiveCustomerAccount('ADMIN', 'ACTIVE')).toBe(false);
    expect(isActiveCustomerAccount('CUSTOMER', 'DISABLED')).toBe(false);
  });

  it('grants the admin role only to the configured UID with a lowercase admin profile', () => {
    expect(authRoleForAccount(ADMIN_UID, 'admin')).toBe('admin');
    expect(authRoleForAccount(ADMIN_UID, 'ADMIN')).toBeNull();
    expect(authRoleForAccount('another-user', 'admin')).toBeNull();
    expect(authRoleForAccount('another-user', 'customer')).toBe('customer');
    expect(authRoleForAccount('another-user', 'CUSTOMER')).toBe('customer');
  });

  it('requires an exact ACTIVE status for the configured admin UID and role', () => {
    expect(isActiveAdminAccount(ADMIN_UID, 'admin', 'ACTIVE')).toBe(true);
    expect(isActiveAdminAccount(ADMIN_UID, 'admin', 'active')).toBe(false);
    expect(isActiveAdminAccount(ADMIN_UID, 'admin', undefined)).toBe(false);
    expect(isActiveAdminAccount(ADMIN_UID, 'admin', 'DISABLED')).toBe(false);
    expect(isActiveAdminAccount(ADMIN_UID, 'customer', undefined)).toBe(false);
    expect(isActiveAdminAccount('another-user', 'admin', undefined)).toBe(false);
  });

  it('authorizes only the configured admin UID with matching active profile and Auth emails', () => {
    const profile = {
      uid: ADMIN_UID,
      role: 'admin',
      status: 'ACTIVE',
      email: 'rehanshaikh91632@gmail.com',
      authEmail: 'rehanshaikh91632@gmail.com',
    };
    const authUser = { email: 'rehanshaikh91632@gmail.com', disabled: false };
    expect(isAuthorizedAdminAccount(ADMIN_UID, profile, authUser)).toBe(true);
    expect(isAuthorizedAdminAccount('another-user', profile, authUser)).toBe(false);
    expect(isAuthorizedAdminAccount(ADMIN_UID, { ...profile, status: 'DISABLED' }, authUser)).toBe(false);
    expect(isAuthorizedAdminAccount(ADMIN_UID, { ...profile, email: 'other@example.com' }, authUser)).toBe(false);
    expect(isAuthorizedAdminAccount(ADMIN_UID, profile, { ...authUser, disabled: true })).toBe(false);
  });

  it('normalizes national and country-code phone numbers consistently', () => {
    expect(normalizeIndianPhone('9876543210')).toBe('+919876543210');
    expect(normalizeIndianPhone('+91 98765 43210')).toBe('+919876543210');
    expect(normalizeIndianPhone('12345')).toBeNull();
    const normalizedPhone = normalizeIndianPhone('+91 98765 43210');
    expect(normalizedPhone).not.toBeNull();
    expect(phoneLookupId(normalizedPhone!, 'secret')).toBe(
      phoneLookupId('+919876543210', 'secret'),
    );
    expect(phoneLookupId('+919876543210', 'secret')).not.toBe(
      phoneLookupId('+919876543210', 'other-secret'),
    );
  });

  it('accepts only ten-digit Indian mobile input for customer auth entry points', () => {
    expect(normalizeTenDigitIndianPhone('9876543210')).toBe('+919876543210');
    expect(normalizeTenDigitIndianPhone('6123456789')).toBe('+916123456789');
    expect(normalizeTenDigitIndianPhone('5123456789')).toBeNull();
    expect(normalizeTenDigitIndianPhone('+919876543210')).toBeNull();
    expect(normalizeTenDigitIndianPhone('98765 43210')).toBeNull();
    expect(normalizeTenDigitIndianPhone(' 9876543210')).toBeNull();
    expect(normalizeTenDigitIndianPhone('')).toBeNull();
  });

  it('validates and hashes passwords without storing plaintext', async () => {
    expect(validPassword('short')).toBe(false);
    expect(validPassword('securePass12')).toBe(true);
    const credential = await hashPassword('securePass12', 'test-pepper');
    expect(credential).not.toHaveProperty('password');
    await expect(verifyPassword('securePass12', 'test-pepper', credential)).resolves.toBe(true);
    await expect(verifyPassword('wrongPass12', 'test-pepper', credential)).resolves.toBe(false);
  });
});
