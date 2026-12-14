import { createHash, randomBytes, scrypt as scryptCallback, timingSafeEqual } from 'node:crypto';

export const ADMIN_UID = '3qslCSeCdVaD4tJnMnWnoXBGelf2';
export const ADMIN_EMAIL = 'rehanshaikh91632@gmail.com';

export function authRoleForAccount(uid: string, profileRole: unknown): 'admin' | 'customer' | null {
  if (uid === ADMIN_UID) return profileRole === 'admin' ? 'admin' : null;
  return profileRole === 'customer' || profileRole === 'CUSTOMER' ? 'customer' : null;
}

export function normalizeIndianPhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const national = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null;
}

export function normalizeTenDigitIndianPhone(input: string): string | null {
  return /^[6-9]\d{9}$/.test(input) ? `+91${input}` : null;
}

export function indianPhoneQueryValues(input: string): string[] {
  const phone = normalizeIndianPhone(input);
  if (!phone) return [];
  const digits = phone.replace(/\D/g, '');
  return [phone, digits.slice(2), digits];
}

export function phoneLookupId(phone: string, pepper: string): string {
  return createHash('sha256').update(`${pepper}:${phone}`).digest('hex');
}

export function validPassword(password: string): boolean {
  return password.length >= 8 && password.length <= 128 && /[A-Za-z]/.test(password) && /\d/.test(password);
}

export function isActiveCustomerAccount(role: unknown, status: unknown): boolean {
  return (role === 'customer' || role === 'CUSTOMER')
    && typeof status === 'string'
    && status.trim().toUpperCase() === 'ACTIVE';
}

export function isActiveAdminAccount(uid: string, role: unknown, status: unknown): boolean {
  return uid === ADMIN_UID && role === 'admin' && status === 'ACTIVE';
}

export function isAuthorizedAdminAccount(
  uid: string,
  profile: {
    uid: unknown;
    role: unknown;
    status: unknown;
    email: unknown;
    authEmail: unknown;
  },
  authUser: { email?: string | null; disabled?: boolean },
): boolean {
  const profileEmail = typeof profile.email === 'string' ? profile.email.trim().toLowerCase() : '';
  const profileAuthEmail = typeof profile.authEmail === 'string' ? profile.authEmail.trim().toLowerCase() : '';
  return isActiveAdminAccount(uid, profile.role, profile.status)
    && profile.uid === uid
    && profileEmail === ADMIN_EMAIL
    && profileAuthEmail === ADMIN_EMAIL
    && authUser.disabled !== true
    && authUser.email?.trim().toLowerCase() === ADMIN_EMAIL;
}

function derive(password: string, salt: string): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, 64, (error, key) => {
      if (error) reject(error);
      else resolve(key as Buffer);
    });
  });
}

export async function hashPassword(password: string, pepper: string) {
  const salt = randomBytes(16).toString('hex');
  const hash = await derive(password, `${pepper}:${salt}`);
  return { salt, hash: hash.toString('hex'), algorithm: 'scrypt-v1' };
}

export async function verifyPassword(
  password: string,
  pepper: string,
  credential: { salt: string; hash: string; algorithm: string },
): Promise<boolean> {
  if (credential.algorithm !== 'scrypt-v1' || !/^[a-f0-9]{32}$/.test(credential.salt)) {
    return false;
  }
  if (!/^[a-f0-9]{128}$/.test(credential.hash)) return false;
  const candidate = await derive(password, `${pepper}:${credential.salt}`);
  const expected = Buffer.from(credential.hash, 'hex');
  return timingSafeEqual(candidate, expected);
}
