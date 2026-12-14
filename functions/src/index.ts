import { createHash, randomBytes } from 'node:crypto';
import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, Timestamp, getFirestore } from 'firebase-admin/firestore';
import { defineSecret } from 'firebase-functions/params';
import { onCall, HttpsError } from 'firebase-functions/v2/https';
import { setGlobalOptions } from 'firebase-functions/v2';
import {
  hashPassword,
  ADMIN_EMAIL,
  ADMIN_UID,
  authRoleForAccount,
  isActiveCustomerAccount,
  isAuthorizedAdminAccount,
  indianPhoneQueryValues,
  normalizeIndianPhone,
  normalizeTenDigitIndianPhone,
  phoneLookupId,
  validPassword,
  verifyPassword,
} from './auth-utils';
import {
  resendWhatsAppOrderUpdate,
  whatsappAccessToken,
} from './whatsapp-notifications';
export {
  notifyFrameOnlyOrderCreated,
  notifyFrameOnlyOrderStatusUpdated,
  notifyLegacyOrderCreated,
  notifyLegacyOrderStatusUpdated,
} from './whatsapp-notifications';

if (!getApps().length) initializeApp();
setGlobalOptions({ region: 'asia-south1', maxInstances: 10 });

const db = getFirestore();
const auth = getAuth();

const authPepper = defineSecret('AUTH_PEPPER');
const callableOptions = { cors: true };
const pepperOptions = { ...callableOptions, secrets: [authPepper] };

type Data = Record<string, unknown>;

function objectData(value: unknown): Data {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) {
    throw new HttpsError('invalid-argument', 'Invalid request.');
  }
  return value as Data;
}

function requiredText(data: Data, key: string, min: number, max: number): string {
  const value = data[key];
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', `Enter a valid ${key}.`);
  const normalized = value.trim();
  if (normalized.length < min || normalized.length > max) {
    throw new HttpsError('invalid-argument', `Enter a valid ${key}.`);
  }
  return normalized;
}

function requiredPassword(data: Data, key: string, min: number, max: number): string {
  const value = data[key];
  if (typeof value !== 'string' || value.length < min || value.length > max) {
    throw new HttpsError('invalid-argument', 'Enter a valid password.');
  }
  return value;
}

function requiredIndianMobile(data: Data, key = 'phone'): string {
  const value = data[key];
  if (typeof value !== 'string') {
    throw new HttpsError('invalid-argument', 'Enter a valid 10-digit Indian mobile number.');
  }
  const phone = normalizeTenDigitIndianPhone(value);
  if (!phone) throw new HttpsError('invalid-argument', 'Enter a valid 10-digit Indian mobile number.');
  return phone;
}

function optionalEmail(data: Data, key: string): string {
  const value = data[key];
  if (value === undefined || value === null) return '';
  if (typeof value !== 'string') throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  const email = value.trim().toLowerCase();
  if (!email) return '';
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }
  return email;
}

function requestIp(request: { rawRequest: { ip?: string } }): string {
  return request.rawRequest.ip || 'unknown';
}

async function rateLimit(key: string, maximum: number, windowMs: number) {
  const ref = db.collection('authRateLimits').doc(createHash('sha256').update(key).digest('hex'));
  const now = Date.now();
  const blocked = await db.runTransaction(async (transaction) => {
    const snapshot = await transaction.get(ref);
    const previous = snapshot.data();
    const windowStart = previous?.windowStart instanceof Timestamp
      ? previous.windowStart.toMillis()
      : 0;
    const blockedUntil = previous?.blockedUntil instanceof Timestamp
      ? previous.blockedUntil.toMillis()
      : 0;

    if (blockedUntil > now) return true;
    if (!snapshot.exists || now - windowStart >= windowMs) {
      transaction.set(ref, {
        count: 1,
        windowStart: Timestamp.fromMillis(now),
        blockedUntil: null,
        updatedAt: FieldValue.serverTimestamp(),
      });
      return false;
    }

    const count = Number(previous?.count ?? 0);
    if (count >= maximum) {
      transaction.update(ref, {
        blockedUntil: Timestamp.fromMillis(now + windowMs),
        updatedAt: FieldValue.serverTimestamp(),
      });
      return true;
    }

    transaction.update(ref, {
      count: count + 1,
      updatedAt: FieldValue.serverTimestamp(),
    });
    return false;
  });

  if (blocked) {
    throw new HttpsError('resource-exhausted', 'Too many attempts. Please wait before trying again.');
  }
}

async function enforceAuthLimits(operation: string, phone: string, ip: string, phoneMaximum: number) {
  await rateLimit(`${operation}:phone:${phone}`, phoneMaximum, 15 * 60 * 1000);
  await rateLimit(`${operation}:ip:${ip}`, 40, 15 * 60 * 1000);
}

function pepper(): string {
  const value = authPepper.value();
  if (!value || value.length < 32) {
    throw new HttpsError('failed-precondition', 'Authentication service is not configured.');
  }
  return value;
}

async function firebasePasswordMatches(
  email: string,
  password: string,
  apiKey: string,
  expectedUid: string,
): Promise<boolean> {
  let response: Response;
  try {
    response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:signInWithPassword?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password, returnSecureToken: true }),
      },
    );
  } catch (error) {
    console.error('Firebase password verification request failed', error);
    throw new HttpsError('unavailable', 'Password verification is temporarily unavailable.');
  }
  const identity = await response.json() as { localId?: string; error?: { message?: string } };
  if (!response.ok) {
    const code = identity.error?.message ?? '';
    if (code === 'API_KEY_INVALID' || code === 'OPERATION_NOT_ALLOWED') {
      throw new HttpsError('failed-precondition', 'Firebase email/password authentication is not configured correctly.');
    }
    return false;
  }
  return identity.localId === expectedUid;
}

async function sendPasswordResetMail(email: string, apiKey: string): Promise<void> {
  let response: Response;
  try {
    response = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:sendOobCode?key=${encodeURIComponent(apiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ requestType: 'PASSWORD_RESET', email }),
      },
    );
  } catch (error) {
    console.error('Firebase password reset email request failed', {
      code: (error as { code?: string }).code ?? 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError('unavailable', 'Password reset email service is temporarily unavailable.');
  }

  let result: { error?: { message?: string } } = {};
  try {
    result = await response.json() as { error?: { message?: string } };
  } catch (error) {
    console.error('Firebase returned an unreadable password reset response', {
      status: response.status,
      message: error instanceof Error ? error.message : String(error),
    });
  }
  if (response.ok) return;

  const code = result.error?.message ?? `HTTP_${response.status}`;
  console.error('Firebase rejected a password reset email request', { code, status: response.status });
  if (code === 'EMAIL_NOT_FOUND') {
    throw new HttpsError('not-found', 'No recovery email is linked to this account.');
  }
  if (code === 'API_KEY_INVALID' || code === 'OPERATION_NOT_ALLOWED') {
    throw new HttpsError('failed-precondition', 'Firebase password reset email is not configured correctly.');
  }
  if (response.status === 429 || code === 'TOO_MANY_ATTEMPTS_TRY_LATER') {
    throw new HttpsError('resource-exhausted', 'Too many reset requests. Please wait and try again.');
  }
  throw new HttpsError('unavailable', 'Firebase could not send the password reset email.');
}

async function passwordMatchesAccount(
  uid: string,
  email: string | null,
  password: string,
  apiKey: string,
  secret: string,
): Promise<boolean> {
  if (email) return firebasePasswordMatches(email, password, apiKey, uid);

  const storedCredential = await db.collection('authCredentials').doc(uid).get();
  const credential = storedCredential.data();
  if (
    credential
    && typeof credential.salt === 'string'
    && typeof credential.hash === 'string'
    && typeof credential.algorithm === 'string'
    && await verifyPassword(password, secret, {
      salt: credential.salt,
      hash: credential.hash,
      algorithm: credential.algorithm,
    })
  ) {
    return true;
  }
  return false;
}

async function prepareCustomerEmailAccount(email: string): Promise<boolean> {
  const profiles = await db.collection('users').where('email', '==', email).limit(2).get();
  if (profiles.size !== 1) return false;
  const profile = profiles.docs[0];
  if (!isActiveCustomerAccount(profile.get('role'), profile.get('status'))) return false;
  const account = await auth.getUser(profile.id);
  if (account.email?.toLowerCase() !== email) {
    try {
      await auth.updateUser(profile.id, { email, emailVerified: false });
    } catch (error) {
      if ((error as { code?: string }).code === 'auth/email-already-exists') return false;
      throw error;
    }
  }
  if (profile.get('authEmail') !== email) {
    await profile.ref.update({ authEmail: email, updatedAt: FieldValue.serverTimestamp() });
  }
  return true;
}

async function requireAdmin(uid: string, tokenRole: unknown) {
  if (uid !== ADMIN_UID || tokenRole !== 'admin') {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
  const [profile, account] = await Promise.all([
    db.collection('users').doc(uid).get(),
    auth.getUser(uid),
  ]);
  if (
    !profile.exists
    || !isAuthorizedAdminAccount(uid, {
      uid: profile.get('uid'),
      role: profile.get('role'),
      status: profile.get('status'),
      email: profile.get('email'),
      authEmail: profile.get('authEmail'),
    }, account)
  ) {
    throw new HttpsError('permission-denied', 'Admin access required.');
  }
}

export const verifyAdminSession = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Admin access required.');
  const uid = request.auth.uid;
  if (uid !== ADMIN_UID) throw new HttpsError('permission-denied', 'Admin access required.');

  const [profile, account] = await Promise.all([
    db.collection('users').doc(uid).get(),
    auth.getUser(uid),
  ]);
  if (
    !profile.exists
    || !isAuthorizedAdminAccount(uid, {
      uid: profile.get('uid'),
      role: profile.get('role'),
      status: profile.get('status'),
      email: profile.get('email'),
      authEmail: profile.get('authEmail'),
    }, account)
  ) {
    throw new HttpsError('permission-denied', 'Administrator authorization could not be verified.');
  }

  if (account.customClaims?.role !== 'admin') {
    await auth.setCustomUserClaims(uid, {
      ...account.customClaims,
      role: 'admin',
    });
  }
  return { authorized: true, uid, email: ADMIN_EMAIL };
});

export const finalizeCustomerRegistration = onCall(pepperOptions, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Sign in to complete registration.');
  if (request.auth.uid === ADMIN_UID) {
    throw new HttpsError('permission-denied', 'Admin accounts are managed by trusted administrators.');
  }
  const data = objectData(request.data);
  const password = requiredPassword(data, 'password', 8, 128);
  if (!validPassword(password)) {
    throw new HttpsError('invalid-argument', 'Password must be 8–128 characters and include a letter and a number.');
  }

  const uid = request.auth.uid;
  const authUser = await auth.getUser(uid);
  const email = authUser.email?.trim().toLowerCase() ?? '';
  if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('failed-precondition', 'The account email address is invalid.');
  }
  if (typeof data.email === 'string' && data.email.trim() && data.email.trim().toLowerCase() !== email) {
    throw new HttpsError('permission-denied', 'The registered email does not match this Auth account.');
  }
  const profileRef = db.collection('users').doc(uid);
  const existingProfile = await profileRef.get();
  if (existingProfile.exists && !isActiveCustomerAccount(
    existingProfile.get('role'),
    existingProfile.get('status'),
  )) {
    throw new HttpsError('permission-denied', 'This account cannot be finalized as a customer.');
  }

  const fullNameValue = typeof data.fullName === 'string' && data.fullName.trim()
    ? data.fullName.trim()
    : existingProfile.get('fullName') ?? authUser.displayName ?? '';
  if (typeof fullNameValue !== 'string' || fullNameValue.length < 2 || fullNameValue.length > 80) {
    throw new HttpsError('failed-precondition', 'Your name is needed to finish setting up the customer profile.');
  }
  const phoneValue = typeof data.phone === 'string' && data.phone.trim()
    ? data.phone.trim()
    : existingProfile.get('phone') ?? authUser.phoneNumber ?? '';
  if (typeof phoneValue !== 'string') {
    throw new HttpsError('invalid-argument', 'Enter a valid Indian mobile number.');
  }
  const phone = typeof data.phone === 'string' && data.phone.trim()
    ? normalizeTenDigitIndianPhone(data.phone)
    : normalizeIndianPhone(phoneValue);
  if (!phone) throw new HttpsError('failed-precondition', 'Your 10-digit mobile number is needed to finish setting up the customer profile.');

  const secret = pepper();
  const credential = await hashPassword(password, secret);
  const credentialRef = db.collection('authCredentials').doc(uid);
  const phoneIndexRef = db.collection('phoneIndexes').doc(phoneLookupId(phone, secret));
  const existingPhoneIndex = await phoneIndexRef.get();
  if (existingPhoneIndex.exists && existingPhoneIndex.get('uid') !== uid) {
    throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
  }
  if (!existingProfile.exists || !existingPhoneIndex.exists) {
    await enforceAuthLimits('register', phone, requestIp(request), 4);
  }

  try {
    await db.runTransaction(async (transaction) => {
      const currentProfile = await transaction.get(profileRef);
      const currentPhoneIndex = await transaction.get(phoneIndexRef);
      if (currentPhoneIndex.exists && currentPhoneIndex.get('uid') !== uid) {
        throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
      }
      if (currentProfile.exists) {
        const currentRole = currentProfile.get('role');
        const currentStatus = String(currentProfile.get('status') ?? '').toUpperCase();
        const storedPhone = currentProfile.get('phone');
        const currentPhone = typeof storedPhone === 'string' ? normalizeIndianPhone(storedPhone) : null;
        const storedEmail = currentProfile.get('email');
        if (
          !isActiveCustomerAccount(currentRole, currentStatus)
          || (currentProfile.get('uid') !== undefined && currentProfile.get('uid') !== uid)
          || (email && typeof storedEmail === 'string' && storedEmail.trim() && storedEmail.toLowerCase() !== email)
          || (typeof storedPhone === 'string' && currentPhone !== phone)
        ) {
          throw new HttpsError('permission-denied', 'The existing customer profile does not match this Auth account.');
        }
        const profileUpdates: Record<string, unknown> = { updatedAt: FieldValue.serverTimestamp() };
        if (currentProfile.get('uid') !== uid) profileUpdates.uid = uid;
        if (typeof currentProfile.get('fullName') !== 'string' || !currentProfile.get('fullName').trim()) {
          profileUpdates.fullName = fullNameValue;
        }
        if (storedPhone !== phone) profileUpdates.phone = phone;
        if (typeof storedEmail !== 'string' || !storedEmail.trim()) profileUpdates.email = email;
        const storedAuthEmail = currentProfile.get('authEmail');
        if (typeof storedAuthEmail !== 'string' || !storedAuthEmail.trim()) {
          profileUpdates.authEmail = email;
        }
        if (currentRole !== 'customer') profileUpdates.role = 'customer';
        if (currentProfile.get('status') !== 'ACTIVE') profileUpdates.status = 'ACTIVE';
        if (currentProfile.get('mustChangePassword') === undefined) profileUpdates.mustChangePassword = false;
        if (!(currentProfile.get('createdAt') instanceof Timestamp)) {
          profileUpdates.createdAt = FieldValue.serverTimestamp();
        }
        transaction.update(profileRef, profileUpdates);
      } else {
        transaction.create(profileRef, {
          uid,
          fullName: fullNameValue,
          phone,
          email,
          authEmail: email,
          role: 'customer',
          status: 'ACTIVE',
          mustChangePassword: false,
          createdAt: FieldValue.serverTimestamp(),
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
      if (!currentPhoneIndex.exists) {
        transaction.create(phoneIndexRef, { uid, createdAt: FieldValue.serverTimestamp() });
      }
      transaction.set(credentialRef, credential);
    });
    await auth.setCustomUserClaims(uid, { role: 'customer' });
    return {
      message: email
        ? 'Your account is ready. Please log in with your phone number or email.'
        : 'Your account is ready. Please log in with your phone number and password.',
    };
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    const code = (error as { code?: string }).code;
    if (code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'An account already exists for this email address.');
    }
    if (code === 'auth/phone-number-already-exists') {
      throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
    }
    console.error('Customer registration finalization failed', {
      code: code ?? 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError('internal', 'Your account profile could not be saved. Please try again or contact the showroom.');
  }
});

export const registerCustomerWithPhone = onCall(pepperOptions, async (request) => {
  const data = objectData(request.data);
  const fullName = requiredText(data, 'fullName', 2, 80);
  const phone = requiredIndianMobile(data);
  const email = optionalEmail(data, 'email');
  const password = requiredPassword(data, 'password', 8, 128);
  if (!validPassword(password)) {
    throw new HttpsError('invalid-argument', 'Password must be 8–128 characters and include a letter and a number.');
  }
  const secret = pepper();
  try {
    await enforceAuthLimits('register', phone, requestIp(request), 4);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Could not enforce registration limits', error);
    throw new HttpsError('unavailable', 'Registration is temporarily unavailable. Please try again.');
  }

  const phoneIndexRef = db.collection('phoneIndexes').doc(phoneLookupId(phone, secret));
  let existingPhoneIndex;
  let existingProfiles;
  try {
    existingPhoneIndex = await phoneIndexRef.get();
    existingProfiles = await db.collection('users')
      .where('phone', 'in', indianPhoneQueryValues(phone))
      .limit(10)
      .get();
  } catch (error) {
    console.error('Could not check for an existing phone account', error);
    throw new HttpsError('unavailable', 'Registration is temporarily unavailable. Please try again.');
  }
  const existingProfile = existingProfiles.docs.some((profile) =>
    normalizeIndianPhone(String(profile.get('phone') ?? '')) === phone,
  );
  if (existingPhoneIndex.exists || existingProfile) {
    throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
  }

  let passwordCredential;
  try {
    passwordCredential = await hashPassword(password, secret);
  } catch (error) {
    console.error('Could not create the password credential', error);
    throw new HttpsError('unavailable', 'Registration is temporarily unavailable. Please try again.');
  }
  let createdUid: string | null = null;
  let rollbackFailed = false;
  try {
    const account = await auth.createUser({
      phoneNumber: phone,
      password,
      displayName: fullName,
      ...(email ? { email } : {}),
    });
    createdUid = account.uid;
    await auth.setCustomUserClaims(account.uid, { role: 'customer' });
    const registeredEmail = account.email?.trim().toLowerCase() ?? '';
    if (email && registeredEmail !== email) {
      throw new HttpsError('failed-precondition', 'The recovery email could not be linked to the Auth account.');
    }

    const profileRef = db.collection('users').doc(account.uid);
    const credentialRef = db.collection('authCredentials').doc(account.uid);
    await db.runTransaction(async (transaction) => {
      const currentIndex = await transaction.get(phoneIndexRef);
      if (currentIndex.exists) {
        throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
      }
      transaction.create(profileRef, {
        uid: account.uid,
        fullName,
        phone,
        email: registeredEmail,
        authEmail: registeredEmail,
        role: 'customer',
        status: 'ACTIVE',
        mustChangePassword: false,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.create(phoneIndexRef, { uid: account.uid, createdAt: FieldValue.serverTimestamp() });
      transaction.create(credentialRef, passwordCredential);
    });
    return {
      message: registeredEmail
        ? 'Your account has been created. You can use your phone number and password; password reset mail will go to your email.'
        : 'Your account has been created. Log in with your phone number and password. No recovery email is linked; contact the showroom if you need password help.',
    };
  } catch (error) {
    if (createdUid) {
      try {
        await auth.deleteUser(createdUid);
      } catch (cleanupError) {
        rollbackFailed = true;
        console.error('Could not roll back an incomplete phone registration', createdUid, cleanupError);
      }
    }
    if (rollbackFailed) {
      throw new HttpsError(
        'internal',
        'Account setup could not be rolled back. Please contact the showroom before trying again.',
      );
    }
    if (error instanceof HttpsError) throw error;
    const code = (error as { code?: string }).code;
    if (code === 'auth/phone-number-already-exists') {
      throw new HttpsError('already-exists', 'An account already exists for this phone number. Please log in.');
    }
    if (code === 'auth/email-already-exists') {
      throw new HttpsError('already-exists', 'An account already exists for this email address. Please log in.');
    }
    console.error('Phone-based customer registration failed', error);
    throw new HttpsError('internal', 'Your account profile could not be saved. Please try again or contact the showroom.');
  }
});

export const phonePasswordLogin = onCall(pepperOptions, async (request) => {
  const data = objectData(request.data);
  const phone = requiredIndianMobile(data);
  const password = requiredPassword(data, 'password', 1, 128);
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  try {
    await enforceAuthLimits('phone-login', phone, requestIp(request), 8);
  } catch (error) {
    if (error instanceof HttpsError) throw error;
    console.error('Could not enforce phone sign-in limits', error);
    throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
  }

  const secret = pepper();

  let phoneIndex;
  try {
    phoneIndex = await db.collection('phoneIndexes')
      .doc(phoneLookupId(phone, secret))
      .get();
  } catch (error) {
    console.error('Could not read the phone index during customer sign-in', error);
    throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
  }
  const indexedUid = phoneIndex.get('uid');
  let profile = null;
  if (typeof indexedUid === 'string') {
    try {
      profile = await db.collection('users').doc(indexedUid).get();
    } catch (error) {
      console.error('Could not read the indexed customer profile during sign-in', error);
      throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
    }
  }
  if (!profile?.exists || normalizeIndianPhone(String(profile.get('phone') ?? '')) !== phone) {
    let matchingProfiles;
    try {
      matchingProfiles = await db.collection('users')
        .where('phone', 'in', indianPhoneQueryValues(phone))
        .limit(10)
        .get();
    } catch (error) {
      console.error('Could not query customer profiles during phone sign-in', error);
      throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
    }
    const phoneMatches = matchingProfiles.docs.filter((candidate) =>
      authRoleForAccount(candidate.id, candidate.get('role')) === 'customer'
      && normalizeIndianPhone(String(candidate.get('phone') ?? '')) === phone,
    );
    if (phoneMatches.length === 0) {
      throw new HttpsError('not-found', 'No customer account was found for this phone number. Please register first.');
    }
    if (phoneMatches.length > 1) {
      throw new HttpsError('failed-precondition', 'More than one account matches this phone number. Please contact the showroom.');
    }
    profile = phoneMatches[0];
  }
  if (!profile?.exists) {
    throw new HttpsError('not-found', 'No customer account was found for this phone number. Please register first.');
  }
  const uid = profile.id;
  const role = authRoleForAccount(uid, profile.get('role'));
  if (role !== 'customer') {
    throw new HttpsError('failed-precondition', 'This account cannot use customer phone sign-in. Please contact the showroom.');
  }
  if (!isActiveCustomerAccount(profile.get('role'), profile.get('status'))) {
    throw new HttpsError('failed-precondition', 'This customer account is currently unavailable. Please contact the showroom.');
  }
  let account;
  try {
    account = await auth.getUser(uid);
  } catch (error) {
    console.error('Could not load Auth account for customer phone sign-in', { uid, error });
    throw new HttpsError('failed-precondition', 'We could not load your account. Please contact the showroom.');
  }
  if (account.disabled) {
    throw new HttpsError('failed-precondition', 'This customer account is currently unavailable. Please contact the showroom.');
  }
  if (!(await passwordMatchesAccount(uid, account.email ?? null, password, apiKey, secret))) {
    throw new HttpsError('unauthenticated', 'The phone number or password is incorrect.');
  }
  const registeredEmailValue = profile.get('email');
  const registeredEmail = typeof registeredEmailValue === 'string'
    ? registeredEmailValue.trim().toLowerCase()
    : '';
  if (
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(registeredEmail)
    && account.email?.toLowerCase() !== registeredEmail
  ) {
    try {
      await auth.updateUser(uid, { email: registeredEmail, emailVerified: false });
      await profile.ref.update({
        authEmail: registeredEmail,
        updatedAt: FieldValue.serverTimestamp(),
      });
    } catch (error) {
      if ((error as { code?: string }).code !== 'auth/email-already-exists') {
        console.error('Could not synchronize the legacy customer email', { uid, error });
        throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
      }
      console.warn('Legacy account email is already attached to another Auth account; phone sign-in remains available.', { uid });
    }
  }
  try {
    await db.collection('authCredentials').doc(uid).set(await hashPassword(password, secret));
  } catch (error) {
    console.error('Could not update the customer password credential', { uid, error });
    throw new HttpsError('unavailable', 'Sign-in is temporarily unavailable. Please try again.');
  }

  try {
    return { token: await auth.createCustomToken(uid, { role }) };
  } catch (error) {
    console.error('Could not create Firebase custom token for customer sign-in', {
      uid,
      code: (error as { code?: string }).code ?? 'unknown',
      message: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError(
      'failed-precondition',
      'Customer sign-in could not be completed because Firebase token signing is unavailable. Please contact the showroom administrator.',
    );
  }
});

export const prepareCustomerEmailLogin = onCall(async (request) => {
  const data = objectData(request.data);
  const email = requiredText(data, 'email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }
  await rateLimit(`email-login:${email}`, 8, 15 * 60 * 1000);
  await rateLimit(`email-login:ip:${requestIp(request)}`, 40, 15 * 60 * 1000);
  try {
    const ready = await prepareCustomerEmailAccount(email);
    if (!ready) return { ready: false };
  } catch (error) {
    console.error('Could not prepare customer email sign-in', {
      message: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError('unavailable', 'Email sign-in is temporarily unavailable.');
  }
  return { ready: true };
});

export const prepareCustomerPasswordReset = onCall(async (request) => {
  const data = objectData(request.data);
  const email = requiredText(data, 'email', 3, 254).toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid email address.');
  }
  await rateLimit(`password-reset-email:${email}`, 4, 15 * 60 * 1000);
  await rateLimit(`password-reset-email:ip:${requestIp(request)}`, 20, 15 * 60 * 1000);
  try {
    const ready = await prepareCustomerEmailAccount(email);
    if (!ready) return { ready: false, message: 'If this email belongs to an active customer account, a password-reset link will be sent.' };
  } catch (error) {
    console.error('Could not prepare customer password recovery', {
      message: error instanceof Error ? error.message : String(error),
    });
    throw new HttpsError('unavailable', 'Customer password recovery is temporarily unavailable.');
  }
  return { ready: true, message: 'If this email belongs to an active customer account, a password-reset link will be sent.' };
});

export const resetPasswordWithPhone = onCall(pepperOptions, async (request) => {
  const data = objectData(request.data);
  const rawPhone = requiredText(data, 'phone', 10, 16);
  const phone = normalizeIndianPhone(rawPhone);
  if (!phone) throw new HttpsError('invalid-argument', 'Enter a valid Indian mobile number.');
  const currentPassword = requiredPassword(data, 'currentPassword', 1, 128);
  const password = requiredPassword(data, 'newPassword', 8, 128);
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  if (!validPassword(password)) {
    throw new HttpsError('invalid-argument', 'Password must be 8–128 characters and include a letter and a number.');
  }
  await enforceAuthLimits('reset', phone, requestIp(request), 4);

  const secret = pepper();
  const phoneIndex = await db
    .collection('phoneIndexes')
    .doc(phoneLookupId(phone, secret))
    .get();
  const uid = phoneIndex.get('uid');
  if (typeof uid !== 'string') {
    throw new HttpsError('not-found', 'Account not found. Please register first.');
  }
  const profile = await db.collection('users').doc(uid).get();
  if (!profile.exists || !isActiveCustomerAccount(profile.get('role'), profile.get('status'))) {
    throw new HttpsError('not-found', 'Account not found. Please register first.');
  }
  const account = await auth.getUser(uid);
  if (
    account.disabled
    || !(await passwordMatchesAccount(uid, account.email ?? null, currentPassword, apiKey, secret))
  ) {
    throw new HttpsError('unauthenticated', 'Current password is incorrect.');
  }
  await auth.updateUser(uid, { password });
  const newCredential = await hashPassword(password, secret);
  await db.runTransaction(async (transaction) => {
    transaction.set(db.collection('authCredentials').doc(uid), newCredential, { merge: true });
    transaction.update(db.collection('users').doc(uid), {
      mustChangePassword: false,
      updatedAt: FieldValue.serverTimestamp(),
    });
  });
  return { message: 'Password reset successfully. Please log in.' };
});

export const requestPasswordReset = onCall(async (request) => {
  const data = objectData(request.data);
  const phone = requiredIndianMobile(data);
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  await enforceAuthLimits('reset-mail', phone, requestIp(request), 4);

  const matchingProfiles = await db.collection('users')
    .where('phone', 'in', indianPhoneQueryValues(phone))
    .limit(10)
    .get();
  const profiles = matchingProfiles.docs.filter((candidate) =>
    normalizeIndianPhone(String(candidate.get('phone') ?? '')) === phone
      && isActiveCustomerAccount(candidate.get('role'), candidate.get('status')),
  );
  if (profiles.length === 0) {
    throw new HttpsError('not-found', 'No active customer account was found for this phone number.');
  }
  if (profiles.length > 1) {
    throw new HttpsError('failed-precondition', 'More than one account matches this phone number. Please contact the showroom.');
  }

  const profile = profiles[0];
  const account = await auth.getUser(profile.id);
  if (account.disabled) {
    throw new HttpsError('failed-precondition', 'This customer account is currently unavailable. Please contact the showroom.');
  }
  const email = account.email?.trim().toLowerCase() ?? '';
  if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    return {
      sent: false,
      message: 'No recovery email is set for this phone number. Please contact the showroom or administrator.',
    };
  }
  const profileEmail = String(profile.get('email') ?? '').trim().toLowerCase();
  const profileAuthEmail = String(profile.get('authEmail') ?? '').trim().toLowerCase();
  if ((profileEmail && profileEmail !== email) || (profileAuthEmail && profileAuthEmail !== email)) {
    throw new HttpsError('failed-precondition', 'The recovery email does not match the customer profile. Please contact the showroom.');
  }
  if (!profileEmail || !profileAuthEmail) {
    await profile.ref.update({
      email,
      authEmail: email,
      updatedAt: FieldValue.serverTimestamp(),
    });
  }
  await sendPasswordResetMail(email, apiKey);

  return {
    sent: true,
    message: 'A password reset email has been sent to the recovery address on file.',
  };
});

export const requestAdminPasswordReset = onCall(async (request) => {
  const data = objectData(request.data);
  const email = requiredText(data, 'email', 3, 254).toLowerCase();
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
    throw new HttpsError('invalid-argument', 'Enter a valid administrator email address.');
  }
  await rateLimit(`admin-password-reset:${email}`, 4, 15 * 60 * 1000);
  await rateLimit(`admin-password-reset:ip:${requestIp(request)}`, 20, 15 * 60 * 1000);
  if (email !== ADMIN_EMAIL) {
    throw new HttpsError('permission-denied', 'Password reset is available only for the authorized administrator account.');
  }

  const [profile, account] = await Promise.all([
    db.collection('users').doc(ADMIN_UID).get(),
    auth.getUser(ADMIN_UID),
  ]);
  if (
    !profile.exists
    || !isAuthorizedAdminAccount(ADMIN_UID, {
      uid: profile.get('uid'),
      role: profile.get('role'),
      status: profile.get('status'),
      email: profile.get('email'),
      authEmail: profile.get('authEmail'),
    }, account)
  ) {
    throw new HttpsError('permission-denied', 'The authorized administrator account could not be verified.');
  }

  await sendPasswordResetMail(ADMIN_EMAIL, apiKey);
  return { message: 'A password reset email has been sent to the authorized administrator address.' };
});

export const adminSendCustomerPasswordReset = onCall(async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Admin access required.');
  await requireAdmin(request.auth.uid, request.auth.token.role);

  const data = objectData(request.data);
  const customerId = requiredText(data, 'customerId', 1, 128);
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  await rateLimit(`admin-customer-password-reset:${customerId}`, 4, 15 * 60 * 1000);
  await rateLimit(`admin-customer-password-reset:ip:${requestIp(request)}`, 40, 15 * 60 * 1000);

  const customerProfile = await db.collection('users').doc(customerId).get();
  if (!customerProfile.exists || !isActiveCustomerAccount(
    customerProfile.get('role'),
    customerProfile.get('status'),
  )) {
    throw new HttpsError('not-found', 'No active customer account was found.');
  }
  const customerAuth = await auth.getUser(customerId);
  const email = customerAuth.email?.trim().toLowerCase() ?? '';
  const profileEmail = String(customerProfile.get('email') ?? '').trim().toLowerCase();
  const profileAuthEmail = String(customerProfile.get('authEmail') ?? '').trim().toLowerCase();
  if (
    customerAuth.disabled
    || !email
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || profileEmail !== email
    || profileAuthEmail !== email
  ) {
    throw new HttpsError('failed-precondition', 'A matching recovery email is not linked to this customer account.');
  }

  await sendPasswordResetMail(email, apiKey);
  return { message: 'Password reset email sent to the customer recovery address.' };
});

export const changeOwnPassword = onCall(pepperOptions, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Please log in first.');
  const profile = await db.collection('users').doc(request.auth.uid).get();
  if (!profile.exists || !isActiveCustomerAccount(profile.get('role'), profile.get('status'))) {
    throw new HttpsError('permission-denied', 'Admin credentials are managed by trusted administrators.');
  }
  const data = objectData(request.data);
  const currentPassword = requiredPassword(data, 'currentPassword', 1, 128);
  const newPassword = requiredPassword(data, 'newPassword', 8, 128);
  const apiKey = requiredText(data, 'apiKey', 1, 256);
  if (!validPassword(newPassword)) {
    throw new HttpsError('invalid-argument', 'Password must be 8–128 characters and include a letter and a number.');
  }
  const secret = pepper();
  const account = await auth.getUser(request.auth.uid);
  if (
    account.disabled
    || !(await passwordMatchesAccount(
      request.auth.uid,
      account.email ?? null,
      currentPassword,
      apiKey,
      secret,
    ))
  ) {
    throw new HttpsError('unauthenticated', 'Current password is incorrect.');
  }
  await auth.updateUser(request.auth.uid, { password: newPassword });
  await db.collection('authCredentials').doc(request.auth.uid).set(await hashPassword(newPassword, secret));
  await db.collection('users').doc(request.auth.uid).update({
    mustChangePassword: false,
    updatedAt: FieldValue.serverTimestamp(),
  });
  await auth.revokeRefreshTokens(request.auth.uid);
  return { message: 'Password updated. Please log in again.' };
});

export const adminResetPassword = onCall(pepperOptions, async (request) => {
  if (!request.auth) throw new HttpsError('unauthenticated', 'Admin access required.');
  await requireAdmin(request.auth.uid, request.auth.token.role);
  const data = objectData(request.data);
  const requestId = typeof data.requestId === 'string'
    ? requiredText(data, 'requestId', 1, 128)
    : '';
  const customerId = typeof data.customerId === 'string'
    ? requiredText(data, 'customerId', 1, 128)
    : '';
  if (Boolean(requestId) === Boolean(customerId)) {
    throw new HttpsError('invalid-argument', 'Provide one reset request or customer account.');
  }
  const resetRef = requestId ? db.collection('passwordResetRequests').doc(requestId) : null;
  const resetRequest = resetRef ? await resetRef.get() : null;
  const targetUid = requestId ? resetRequest?.get('userId') : customerId;
  if (
    (requestId && (!resetRequest?.exists || resetRequest.get('status') !== 'NEW'))
    || typeof targetUid !== 'string'
  ) throw new HttpsError('not-found', 'No eligible account was found for this request.');
  const targetProfile = await db.collection('users').doc(targetUid).get();
  if (!targetProfile.exists || !isActiveCustomerAccount(targetProfile.get('role'), targetProfile.get('status'))) {
    throw new HttpsError('failed-precondition', 'This account is not eligible for a reset.');
  }

  const temporaryPassword = `A${randomBytes(15).toString('base64url')}7`;
  await auth.updateUser(targetUid, { password: temporaryPassword });
  const credential = await hashPassword(temporaryPassword, pepper());
  await db.runTransaction(async (transaction) => {
    transaction.set(db.collection('authCredentials').doc(targetUid), credential);
    transaction.update(db.collection('users').doc(targetUid), {
      mustChangePassword: true,
      updatedAt: FieldValue.serverTimestamp(),
    });
    if (resetRef) {
      transaction.update(resetRef, {
        status: 'CONTACTED',
        processedBy: request.auth!.uid,
        processedAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
    }
    transaction.create(db.collection('adminAuditLogs').doc(), {
      action: 'PASSWORD_RESET',
      actorId: request.auth!.uid,
      targetId: targetUid,
      createdAt: FieldValue.serverTimestamp(),
    });
  });
  await auth.revokeRefreshTokens(targetUid);
  return { temporaryPassword };
});

export const submitEnquiry = onCall(async (request) => {
  const data = objectData(request.data);
  const fullName = requiredText(data, 'fullName', 1, 80);
  const phone = normalizeIndianPhone(requiredText(data, 'phone', 10, 16));
  if (!phone) throw new HttpsError('invalid-argument', 'Enter a valid Indian mobile number.');
  const message = requiredText(data, 'message', 1, 3000);
  await rateLimit(`enquiry:ip:${requestIp(request)}`, 5, 60 * 60 * 1000);
  await db.collection('enquiries').add({
    fullName,
    phone,
    message,
    status: 'new',
    createdAt: FieldValue.serverTimestamp(),
    updatedAt: FieldValue.serverTimestamp(),
  });
  return { message: 'Thank you. Your message has been received.' };
});

export const adminResendWhatsAppUpdate = onCall(
  { secrets: [whatsappAccessToken] },
  async (request) => {
    if (!request.auth) throw new HttpsError('unauthenticated', 'Admin access required.');
    await requireAdmin(request.auth.uid, request.auth.token.role);

    const data = objectData(request.data);
    const collectionName = requiredText(data, 'collectionName', 1, 32);
    if (!['frameOnlyOrders', 'orders'].includes(collectionName)) {
      throw new HttpsError('invalid-argument', 'This order collection cannot be notified.');
    }
    const orderId = requiredText(data, 'orderId', 1, 128);
    const orderRef = db.collection(collectionName).doc(orderId);
    const order = await orderRef.get();
    if (!order.exists) throw new HttpsError('not-found', 'The order was not found.');
    if (order.get('whatsappUpdatesOptIn') !== true) {
      throw new HttpsError('failed-precondition', 'The customer has not opted in to WhatsApp order updates.');
    }

    const result = await resendWhatsAppOrderUpdate(order);
    if (result.status !== 'sent') {
      throw new HttpsError('unavailable', 'WhatsApp update could not be delivered. Use the WhatsApp fallback action.');
    }
    return { status: result.status };
  },
);
