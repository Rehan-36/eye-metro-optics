export function isActiveUserProfile(status: unknown): boolean {
  return typeof status === 'string' && status.trim().toUpperCase() === 'ACTIVE';
}

export function normalizePhone(input: string): string | null {
  const digits = input.replace(/\D/g, '');
  const national = digits.startsWith('91') && digits.length === 12 ? digits.slice(2) : digits;
  return /^[6-9]\d{9}$/.test(national) ? `+91${national}` : null;
}

export function isValidTenDigitMobile(input: string): boolean {
  return /^[6-9]\d{9}$/.test(input);
}

export function validPassword(password: string): boolean {
  return password.length >= 6 && password.length <= 128;
}

const lockoutPrefix = 'eye-metro-login-lockout';
const lockoutWindowMs = 15 * 60 * 1000;
const maximumFailedAttempts = 5;

interface LoginAttempts {
  count: number;
  startedAt: number;
  blockedUntil: number;
}

function attemptsKey(phone: string): string {
  return `${lockoutPrefix}:${phone.replace(/\D/g, '')}`;
}

function readAttempts(key: string): LoginAttempts | null {
  try {
    const raw = localStorage.getItem(key);
    if (!raw) return null;
    const parsed: unknown = JSON.parse(raw);
    if (
      typeof parsed !== 'object'
      || parsed === null
      || !('count' in parsed)
      || !('startedAt' in parsed)
      || !('blockedUntil' in parsed)
      || typeof parsed.count !== 'number'
      || typeof parsed.startedAt !== 'number'
      || typeof parsed.blockedUntil !== 'number'
    ) {
      localStorage.removeItem(key);
      return null;
    }
    return parsed as LoginAttempts;
  } catch {
    return null;
  }
}

export function readLoginLockout(phone: string): number {
  const normalized = normalizePhone(phone);
  if (!normalized) return 0;
  const attempts = readAttempts(attemptsKey(normalized));
  if (!attempts) return 0;
  return attempts.blockedUntil > Date.now() ? attempts.blockedUntil : 0;
}

export function recordFailedLogin(phone: string): number {
  const normalized = normalizePhone(phone);
  if (!normalized) return 0;
  const key = attemptsKey(normalized);
  let attempts = readAttempts(key) ?? { count: 0, startedAt: Date.now(), blockedUntil: 0 };
  if (Date.now() - attempts.startedAt >= lockoutWindowMs) {
    attempts = { count: 0, startedAt: Date.now(), blockedUntil: 0 };
  }
  attempts.count += 1;
  if (attempts.count >= maximumFailedAttempts) {
    attempts.blockedUntil = Date.now() + lockoutWindowMs;
  }
  try {
    localStorage.setItem(key, JSON.stringify(attempts));
  } catch {
    return 0;
  }
  return attempts.blockedUntil;
}

export function clearFailedLogins(phone: string): void {
  const normalized = normalizePhone(phone);
  if (!normalized) return;
  try {
    localStorage.removeItem(attemptsKey(normalized));
  } catch {
    return;
  }
}
