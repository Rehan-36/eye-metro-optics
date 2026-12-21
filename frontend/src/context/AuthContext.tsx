import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import {
  createUserWithEmailAndPassword,
  deleteUser,
  onAuthStateChanged,
  sendPasswordResetEmail,
  signInWithEmailAndPassword,
  signOut,
  updateProfile,
  type User,
} from 'firebase/auth';
import {
  doc,
  getDoc,
  serverTimestamp,
  writeBatch,
} from 'firebase/firestore';
import { useStorefront } from '@/context/StorefrontContext';
import { ADMIN_EMAIL, ADMIN_UID, isConfiguredAdminIdentity } from '@/lib/adminIdentity';
import { auth, db, ensureAuthPersistence, isFirebaseConfigured } from '@/lib/firebase';
import {
  clearFailedLogins,
  isActiveUserProfile,
  isValidTenDigitMobile,
  normalizePhone,
  readLoginLockout,
  recordFailedLogin,
  validPassword,
} from '@/lib/auth';

export interface UserProfile {
  uid: string;
  fullName: string;
  phone: string;
  photoUrl?: string;
  email: string;
  authEmail: string;
  role: 'CUSTOMER' | 'ADMIN';
  status: 'ACTIVE' | 'DISABLED';
  mustChangePassword: boolean;
}

function normalizedUserRole(
  value: unknown,
  uid: string,
  email: string | null | undefined,
): UserProfile['role'] | null {
  const role = typeof value === 'string' ? value.trim().toLowerCase() : '';
  if (role === 'customer') return 'CUSTOMER';
  if (role === 'admin' && isConfiguredAdminIdentity(uid, email)) return 'ADMIN';
  return null;
}

function isRealEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value);
}

function maskedEmail(email: string): string {
  const [name, domain] = email.split('@');
  if (!name || !domain) return email;
  const visible = name.slice(0, 2);
  return `${visible}${'*'.repeat(Math.max(2, name.length - 2))}@${domain}`;
}

async function findEmailByPhone(phone: string): Promise<string | null> {
  const mapping = await getDoc(doc(db, 'phoneLookup', phone));
  if (mapping.exists()) {
    const email = mapping.get('email');
    if (typeof email === 'string' && isRealEmail(email)) return email.toLowerCase();
  }
  return null;
}

function loginErrorMessage(error: unknown): string {
  if (typeof error === 'object' && error !== null) {
    const code = 'code' in error ? String(error.code).trim() : '';
    const message = error instanceof Error ? error.message.trim() : '';
    if (code === 'auth/invalid-credential' || code === 'auth/wrong-password') {
      return 'The phone/email or password is incorrect.';
    }
    if (code === 'auth/user-not-found') return 'No account found for this email or phone number.';
    if (code === 'auth/email-already-in-use') return 'This email address is already registered.';
    if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait and try again.';
    if (code === 'auth/network-request-failed') return 'Network error. Check your connection and try again.';
    if (code === 'auth/operation-not-allowed') return 'Email/password sign-in is not enabled in Firebase Authentication.';
    if (code === 'permission-denied' || code.endsWith('/permission-denied')) {
      return 'We could not finish setting up your account because profile access was denied. Please contact the showroom.';
    }
    if (code === 'firestore/phone-not-found') return 'No account found with this phone number.';
    if (code) {
      return message ? `${code}: ${message}` : code;
    }
    if (message) return message;
  }
  return String(error);
}

function profileLoginError(code: string, message: string): Error & { code: string } {
  const error = new Error(message) as Error & { code: string };
  error.code = code;
  return error;
}

async function verifyAdminProfile(user: User): Promise<void> {
  const authUidMatch = user.uid === ADMIN_UID;
  const authEmailMatch = user.email?.trim().toLowerCase() === ADMIN_EMAIL;
  if (!authUidMatch || !authEmailMatch) {
    const diagnostic = `Admin verification failed: ${JSON.stringify({
      uidMatch: authUidMatch,
      emailMatch: authEmailMatch,
      profile: 'not checked',
    })}`;
    console.error(diagnostic);
    throw profileLoginError(
      'firestore/profile-admin-denied',
      diagnostic,
    );
  }
  let snapshot;
  try {
    snapshot = await getDoc(doc(db, 'users', user.uid));
  } catch (error) {
    const code = typeof error === 'object' && error !== null && 'code' in error
      ? String(error.code)
      : 'unknown';
    const diagnostic = `Admin verification failed: ${JSON.stringify({
      uidMatch: authUidMatch,
      emailMatch: authEmailMatch,
      profileRead: 'denied',
      firestoreCode: code,
    })}`;
    console.error(diagnostic, error);
    throw profileLoginError('firestore/profile-read-denied', diagnostic);
  }
  if (!snapshot.exists()) {
    const diagnostic = `Admin verification failed: ${JSON.stringify({
      uidMatch: authUidMatch,
      emailMatch: authEmailMatch,
      profileExists: false,
    })}`;
    console.error(diagnostic);
    throw profileLoginError(
      'firestore/profile-not-found',
      diagnostic,
    );
  }
  const data = snapshot.data();
  const profileUidMatch = data.uid === undefined || data.uid === null || data.uid === user.uid;
  const roleMatch = normalizedUserRole(data.role, user.uid, user.email) === 'ADMIN';
  const statusMatch = isActiveUserProfile(data.status);
  if (!profileUidMatch || !roleMatch || !statusMatch) {
    const diagnostic = `Admin verification failed: ${JSON.stringify({
      uidMatch: authUidMatch,
      emailMatch: authEmailMatch,
      profileUidMatch,
      role: data.role ?? '<missing>',
      roleMatch,
      status: data.status ?? '<missing>',
      statusMatch,
    })}`;
    console.error(diagnostic);
    throw profileLoginError(
      'firestore/profile-admin-denied',
      diagnostic,
    );
  }
}

interface AuthContextValue {
  user: User | null;
  profile: UserProfile | null;
  adminVerified: boolean;
  loading: boolean;
  error: string | null;
  register: (input: { fullName: string; phone: string; password: string; email: string }) => Promise<string>;
  login: (input: { identity: string; password: string; adminOnly: boolean }) => Promise<UserProfile>;
  requestPasswordReset: (input: { identifier: string }) => Promise<string>;
  requestAdminPasswordReset: (input: { email: string }) => Promise<string>;
  verifyAdminAccess: () => Promise<boolean>;
  logout: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

function errorMessage(error: unknown): string {
  const fallback = 'We could not verify your account right now. Please try again later or contact the showroom.';
  if (typeof error === 'object' && error !== null && 'code' in error) {
    const code = String(error.code);
    const detail = error instanceof Error ? error.message : '';
    if (import.meta.env.DEV) {
      console.error('Auth error details:', { code, error });
    }
    if (code === 'auth/email-already-in-use') {
      return 'This email address is already registered. Please log in or reset your password.';
    }
    if (code === 'auth/wrong-password' || code === 'auth/invalid-credential') {
      return 'The email or phone number and password do not match.';
    }
    if (code === 'auth/weak-password') {
      return 'Choose a stronger password with at least 8 characters, including a letter and a number.';
    }
    if (code === 'auth/network-request-failed') {
      return 'A network error interrupted the request. Check your connection and try again.';
    }
    if (code === 'functions/unavailable') {
      return 'A network error interrupted sign-in. Check your connection and try again.';
    }
    if (code.endsWith('/unavailable')) {
      return 'Account services are temporarily unavailable. Please try again shortly.';
    }
    if (code === 'auth/invalid-email') return 'Enter a valid email address.';
    if (code === 'functions/invalid-argument') return 'Check the phone number and try again.';
    if (code === 'auth/too-many-requests') return 'Too many attempts. Please wait before trying again.';
    if (code === 'auth/operation-not-allowed') {
      return 'Enable Email/Password sign-in in Firebase Console -> Authentication -> Sign-in method.';
    }
    if (code.includes('internal')) {
      return `Firebase reported an internal authentication error (${code}). Please try again; contact the showroom if it continues.`;
    }
    if (code === 'auth/user-not-found') return 'Account not found. Please register first.';
    if (code === 'auth/user-disabled') return 'This Firebase Authentication account is disabled. Contact the administrator.';
    if (code === 'functions/not-found') {
      if (/recovery email/i.test(detail)) {
        return 'No recovery email is linked to this account. Please contact the showroom or administrator.';
      }
      return /no (active )?customer account|account not found/i.test(detail)
        ? 'Account not found. Please register first.'
        : 'The customer authentication service is not deployed or available. Please contact the showroom.';
    }
    if (code === 'auth/not-found') return 'Account not found. Please register first.';
    if (code.endsWith('/unauthenticated')) return 'The phone number or password is incorrect.';
    if (code.endsWith('/already-exists')) {
      return 'An account already exists for this phone number. Please log in.';
    }
    if (error instanceof Error && error.message.toLowerCase().includes('internal [0]')) {
      return fallback;
    }
    if (code.endsWith('/resource-exhausted')) {
      return 'Too many attempts. Please wait before trying again.';
    }
    if (code.endsWith('/permission-denied')) {
      if (/password reset is available only|authorized administrator account/i.test(detail)) {
        return 'Password reset is available only for the authorized administrator account.';
      }
      return 'Your account profile could not be verified because access was denied. Contact the administrator.';
    }
    if (code.endsWith('/failed-precondition')) {
      if (/recovery email/i.test(detail)) {
        return 'A matching recovery email is not linked to this account. Please contact the showroom.';
      }
      if (/password reset email is not configured correctly/i.test(detail)) {
        return 'Firebase password reset email is not configured. Please contact the administrator.';
      }
      if (/authentication service is not configured/i.test(detail)) {
        return 'Customer authentication is not fully configured on the server. Please contact the showroom.';
      }
      if (/token signing is unavailable/i.test(detail)) {
        return 'Customer sign-in is not fully configured on the server. Please contact the showroom.';
      }
      if (detail.includes('administrator') || detail.includes('system administrator')) {
        return 'The administrator account is currently unavailable. Please contact the system administrator.';
      }
      if (detail.toLowerCase().includes('currently unavailable')) {
        return 'This account is currently unavailable. Please contact the showroom.';
      }
      return 'This account cannot be used right now. Please contact the showroom.';
    }
    return fallback;
  }
  if (error instanceof Error) {
    const message = error.message.trim();
    if (import.meta.env.DEV) {
      console.error('Auth error (no code):', { message, error });
    }
    return /firebase|internal \[0\]/i.test(message)
      ? fallback
      : message || 'Something went wrong. Please try again.';
  }
  return 'Something went wrong. Please try again.';
}

function clearPendingDrafts() {
  try {
    ['emo_draft_frame_order', 'emo_draft_showroom_visit', 'emo_draft_eye_checkup']
      .forEach((key) => sessionStorage.removeItem(key));
  } catch (error) {
    console.error('Could not clear private booking drafts from this device', error);
  }
}

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const { activateUser, clearPrivateState } = useStorefront();
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [adminVerified, setAdminVerified] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const authFlowInProgress = useRef(false);
  const clearAuthUserState = useCallback((clearDrafts = true) => {
    clearPrivateState();
    activateUser(null);
    if (clearDrafts) clearPendingDrafts();
    setUser(null);
    setProfile(null);
    setAdminVerified(false);
  }, [activateUser, clearPrivateState]);

  useEffect(() => {
    if (!isFirebaseConfigured) {
      clearAuthUserState();
      setLoading(false);
      return;
    }
    let active = true;
    let generation = 0;
    let unsubscribe: (() => void) | undefined;
    const startupTimeout = window.setTimeout(() => {
      if (!active) return;
      clearAuthUserState();
      setError('Authentication is taking longer than expected. Check your connection and retry.');
      setLoading(false);
    }, 15_000);

    void ensureAuthPersistence()
      .then(() => {
        if (!active) return;
        unsubscribe = onAuthStateChanged(auth, (nextUser) => {
          window.clearTimeout(startupTimeout);
          const currentGeneration = ++generation;
          if (authFlowInProgress.current) return;

          if (nextUser) setError(null);
          setAdminVerified(false);
          activateUser(nextUser?.uid ?? null);
          setLoading(true);
          setUser(nextUser);
          setProfile(null);
          if (!nextUser) {
            setLoading(false);
            return;
          }

          const profileTimeout = window.setTimeout(() => {
            if (!active || currentGeneration !== generation) return;
            setError('Your account profile is taking too long to load. Check your connection and retry.');
            setLoading(false);
          }, 15_000);
          void (async () => {
            let adminVerificationAttempted = false;
            try {
              const snapshot = await getDoc(doc(db, 'users', nextUser.uid));
              if (!active || currentGeneration !== generation) return;
              if (!snapshot.exists()) {
                await signOut(auth);
                setError('Your account profile could not be found. Please contact the showroom.');
                return;
              }
              const data = snapshot.data();
              if (data.uid !== undefined && data.uid !== null && data.uid !== nextUser.uid) {
                await signOut(auth);
                setError('Your account profile could not be verified. Please contact the showroom.');
                return;
              }
              const role = normalizedUserRole(data.role, nextUser.uid, nextUser.email);
              if (!role) {
                await signOut(auth);
                setError('This account does not have an active role.');
                return;
              }
              if (role === 'ADMIN') {
                adminVerificationAttempted = true;
                await verifyAdminProfile(nextUser);
                if (!active || currentGeneration !== generation) return;
                setAdminVerified(true);
              }
              if (!isActiveUserProfile(data.status)) {
                await signOut(auth);
                setError('This account is currently unavailable. Contact the showroom.');
                return;
              }
              const profileName = String(data.fullName ?? '').trim()
                || nextUser.displayName?.trim()
                || (role === 'ADMIN' ? 'Administrator' : '');
              const profilePhone = normalizePhone(String(data.phone ?? '')) ?? '';
              if (profileName.length < 2 || (role === 'CUSTOMER' && !profilePhone)) {
                await signOut(auth);
                setError('Your account profile is incomplete. Please contact the showroom.');
                return;
              }
              setProfile({
                uid: nextUser.uid,
                fullName: profileName,
                phone: profilePhone,
                photoUrl: typeof data.photoUrl === 'string'
                  ? data.photoUrl
                  : typeof data.photoURL === 'string'
                    ? data.photoURL
                    : nextUser.photoURL ?? undefined,
                email: typeof data.email === 'string' ? data.email : '',
                authEmail: String(data.authEmail ?? nextUser.email ?? ''),
                role,
                status: 'ACTIVE',
                mustChangePassword: data.mustChangePassword === true,
              });
            } catch (loadError) {
              if (active && currentGeneration === generation) {
                if (adminVerificationAttempted) {
                  const diagnostic = loadError instanceof Error
                    ? loadError.message.replace(/\s+/g, ' ').trim()
                    : String(loadError).replace(/\s+/g, ' ').trim();
                  console.error(diagnostic, loadError);
                  try {
                    if (auth.currentUser?.uid === nextUser.uid) await signOut(auth);
                  } catch (signOutError) {
                    console.error('Could not sign out after administrator verification failed', signOutError);
                  }
                  clearAuthUserState();
                  setError(diagnostic || 'Admin verification failed: unknown authentication error.');
                } else {
                  console.error('Could not load signed-in user profile', loadError);
                  setError(errorMessage(loadError));
                }
              }
            } finally {
              window.clearTimeout(profileTimeout);
              if (active && currentGeneration === generation) setLoading(false);
            }
          })();
        });
      })
      .catch((persistenceError: unknown) => {
        window.clearTimeout(startupTimeout);
        if (!active) return;
        console.error('Could not initialize Firebase authentication', persistenceError);
        clearAuthUserState();
        setError(errorMessage(persistenceError));
        setLoading(false);
      });

    return () => {
      active = false;
      window.clearTimeout(startupTimeout);
      generation += 1;
      unsubscribe?.();
    };
  }, [activateUser, clearAuthUserState]);

  const verifyAdminAccess = useCallback(async (): Promise<boolean> => {
    const currentUser = auth.currentUser;
    if (!currentUser) {
      setAdminVerified(false);
      return false;
    }
    try {
      await verifyAdminProfile(currentUser);
      if (auth.currentUser?.uid !== currentUser.uid) {
        setAdminVerified(false);
        return false;
      }
      setAdminVerified(true);
      return true;
    } catch (verificationError) {
      const diagnostic = verificationError instanceof Error
        ? verificationError.message.replace(/\s+/g, ' ').trim()
        : String(verificationError).replace(/\s+/g, ' ').trim();
      console.error(diagnostic, verificationError);
      setAdminVerified(false);
      if (auth.currentUser?.uid === currentUser.uid) {
        try {
          await signOut(auth);
        } catch (signOutError) {
          console.error('Could not sign out after administrator verification failed', signOutError);
        }
        clearAuthUserState();
        setError(diagnostic || 'Admin verification failed: unknown authentication error.');
      }
      return false;
    }
  }, [clearAuthUserState]);

  const value = useMemo<AuthContextValue>(
    () => ({
      user,
      profile,
      adminVerified,
      loading,
      error,
      clearError: () => setError(null),
      register: async (input) => {
        if (!isFirebaseConfigured) throw new Error('Firebase is not configured. See the setup guide.');
        setError(null);
        const phone = input.phone.trim();
        if (!isValidTenDigitMobile(phone)) {
          throw new Error('Please enter a valid 10-digit mobile number.');
        }
        if (!validPassword(input.password)) {
          throw new Error('Password must be at least 6 characters.');
        }
        const fullName = input.fullName.trim();
        if (fullName.length < 2 || fullName.length > 80) {
          throw new Error('Enter a valid full name.');
        }
        const email = input.email?.trim().toLowerCase() ?? '';
        if (!isRealEmail(email) || email.length > 254) {
          throw new Error('Enter a valid email address.');
        }
        authFlowInProgress.current = true;
        try {
          await ensureAuthPersistence();
          const existingMapping = await getDoc(doc(db, 'phoneLookup', phone));
          if (existingMapping.exists()) {
            throw profileLoginError(
              'firestore/phone-already-registered',
              'This phone number is already registered.',
            );
          }
          const credential = await createUserWithEmailAndPassword(
            auth,
            email,
            input.password,
          );
          await updateProfile(credential.user, { displayName: fullName });
          const batch = writeBatch(db);
          batch.set(doc(db, 'users', credential.user.uid), {
            uid: credential.user.uid,
            fullName,
            phone,
            email,
            role: 'customer',
            status: 'active',
            createdAt: serverTimestamp(),
          });
          batch.set(doc(db, 'phoneLookup', phone), {
            email,
            uid: credential.user.uid,
          });
          await batch.commit();
          await signOut(auth);
          return 'Your account has been created. Log in with your phone number and password.';
        } catch (registrationError) {
          console.error('Customer registration failed', registrationError);
          let message = loginErrorMessage(registrationError);
          const errorCode = typeof registrationError === 'object'
            && registrationError !== null
            && 'code' in registrationError
            ? String(registrationError.code)
            : '';
          if (errorCode === 'permission-denied' || errorCode.endsWith('/permission-denied')) {
            try {
              if ((await getDoc(doc(db, 'phoneLookup', phone))).exists()) {
                message = 'This phone number is already registered. Please log in instead.';
              }
            } catch (lookupError) {
              console.error('Could not verify whether a phone number is already registered', lookupError);
            }
          }
          if (auth.currentUser) {
            try {
              await deleteUser(auth.currentUser);
            } catch (rollbackError) {
              console.error('Could not roll back incomplete customer registration', rollbackError);
              await signOut(auth).catch(() => undefined);
            }
          }
          setError(message);
          throw new Error(message);
        } finally {
          authFlowInProgress.current = false;
          setLoading(false);
        }
      },
      requestPasswordReset: async ({ identifier }) => {
        if (!isFirebaseConfigured) throw new Error('Firebase is not configured. See the setup guide.');
        const value = identifier.trim();
        let email: string;
        if (/^[0-9]{10}$/.test(value)) {
          if (!isValidTenDigitMobile(value)) {
            throw new Error('Enter a valid 10-digit Indian mobile number.');
          }
          const linkedEmail = await findEmailByPhone(value);
          if (!linkedEmail) {
            throw profileLoginError('firestore/phone-not-found', 'No account is linked to this phone number.');
          }
          email = linkedEmail;
        } else {
          if (!isRealEmail(value)) {
            throw new Error('Enter a valid 10-digit phone number or real email address.');
          }
          email = value.toLowerCase();
        }
        try {
          await sendPasswordResetEmail(auth, email);
          return `A password reset email was sent to ${maskedEmail(email)}.`;
        } catch (resetError) {
          console.error('Customer password reset email request failed', resetError);
          const message = errorMessage(resetError);
          setError(message);
          throw new Error(message);
        }
      },
      requestAdminPasswordReset: async ({ email: suppliedEmail }) => {
        if (!isFirebaseConfigured) throw new Error('Firebase is not configured. See the setup guide.');
        const email = suppliedEmail.trim().toLowerCase();
        if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
          throw new Error('Enter a valid administrator email address.');
        }
        try {
          await sendPasswordResetEmail(auth, email);
          return 'If this administrator email exists, a password reset link has been sent.';
        } catch (resetError) {
          console.error('Administrator password reset email request failed', resetError);
          const message = errorMessage(resetError);
          setError(message);
          throw new Error(message);
        }
      },
      login: async (input) => {
        if (!isFirebaseConfigured) throw new Error('Firebase is not configured. See the setup guide.');
        setError(null);
        const identity = input.identity.trim();
        const identifierIsPhone = /^[0-9]{10}$/.test(identity);
        const identifierIsEmail = isRealEmail(identity);
        if (!identifierIsPhone && !identifierIsEmail) {
          throw new Error('Enter a valid 10-digit phone number or real email address.');
        }
        const phone = identifierIsPhone ? identity : null;
        if (identifierIsPhone && !isValidTenDigitMobile(identity)) {
          throw new Error('Enter a valid 10-digit Indian mobile number.');
        }
        if (phone) {
          const blockedUntil = readLoginLockout(phone);
          if (blockedUntil > Date.now()) {
            const message = 'Too many attempts. Please wait before trying again.';
            setError(message);
            throw new Error(message);
          }
        }
        authFlowInProgress.current = true;
        let signedInUser: User | null = null;
        let adminSessionVerified = false;
        try {
          await ensureAuthPersistence();
          let credential;
          try {
            let signInEmail = identity.toLowerCase();
            if (phone) {
              const linkedEmail = await findEmailByPhone(phone);
              if (!linkedEmail) {
                throw profileLoginError('firestore/phone-not-found', 'No account is linked to this phone number.');
              }
              signInEmail = linkedEmail;
            }
            credential = await signInWithEmailAndPassword(
              auth,
              signInEmail,
              input.password,
            );
          } catch (phoneLoginError) {
            if (phone) recordFailedLogin(phone);
            throw phoneLoginError;
          }

          signedInUser = credential.user;
          if (input.adminOnly) {
            try {
              await verifyAdminProfile(credential.user);
              adminSessionVerified = true;
              setAdminVerified(true);
            } catch (verificationError) {
              throw verificationError;
            }
          } else {
            setAdminVerified(false);
          }
          activateUser(credential.user.uid);
          setUser(credential.user);
          setProfile(null);
          setLoading(true);
          const snapshot = await getDoc(doc(db, 'users', credential.user.uid));
          if (!snapshot.exists()) {
            const profileError = new Error(
              'Firestore users/{uid} profile check failed: no document exists for this authenticated UID.',
            ) as Error & { code: string };
            profileError.code = 'firestore/profile-not-found';
            throw profileError;
          }
          const data = snapshot.data();
          if (data.uid !== undefined && data.uid !== null && data.uid !== credential.user.uid) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-uid-mismatch',
              'Firestore users/{uid} profile check failed: document uid does not match the authenticated UID.',
            );
          }
          if (!isActiveUserProfile(data.status)) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-status-inactive',
              'Firestore users/{uid} profile check failed: the account status is not ACTIVE.',
            );
          }
          const role = normalizedUserRole(data.role, credential.user.uid, credential.user.email);
          if (!role) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-role-missing',
              'Firestore users/{uid} profile check failed: no valid customer or admin role is set.',
            );
          }
          if (input.adminOnly && (role !== 'ADMIN' || !adminSessionVerified)) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-admin-denied',
              'Firestore users/{uid} role/status check failed: administrator access is not authorized.',
            );
          }
          const profilePhone = normalizePhone(String(data.phone ?? '')) ?? '';
          if (role === 'CUSTOMER' && (!profilePhone || (phone && profilePhone !== normalizePhone(phone)))) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-phone-mismatch',
              'Firestore users/{uid} profile check failed: the stored phone number does not match the signed-in phone.',
            );
          }
          const profileName = String(data.fullName ?? '').trim()
            || credential.user.displayName?.trim()
            || (role === 'ADMIN' ? 'Administrator' : '');
          if (profileName.length < 2) {
            await signOut(auth);
            clearAuthUserState();
            throw profileLoginError(
              'firestore/profile-incomplete',
              'Firestore users/{uid} profile check failed: fullName is missing or invalid.',
            );
          }
          if (phone) clearFailedLogins(phone);
          const signedInProfile: UserProfile = {
            uid: credential.user.uid,
            fullName: profileName,
            phone: profilePhone,
            photoUrl: typeof data.photoUrl === 'string'
              ? data.photoUrl
              : typeof data.photoURL === 'string'
                ? data.photoURL
                : credential.user.photoURL ?? undefined,
            email: typeof data.email === 'string' ? data.email : '',
            authEmail: String(data.email || data.authEmail || credential.user.email || ''),
            role,
            status: 'ACTIVE',
            mustChangePassword: data.mustChangePassword === true,
          };
          activateUser(credential.user.uid);
          setUser(credential.user);
          setProfile(signedInProfile);
          return signedInProfile;
        } catch (callError) {
          console.error('Authentication sign-in failed', callError);
          if (signedInUser && auth.currentUser?.uid === signedInUser.uid) {
            try {
              await signOut(auth);
              clearAuthUserState();
            } catch (signOutError) {
              console.error('Could not sign out after loading the signed-in profile failed', {
                code: typeof signOutError === 'object' && signOutError !== null && 'code' in signOutError
                  ? String(signOutError.code)
                  : 'unknown',
                message: signOutError instanceof Error ? signOutError.message : String(signOutError),
              });
            }
          }
          const finalMessage = loginErrorMessage(callError);
          setAdminVerified(false);
          setError(finalMessage);
          throw new Error(finalMessage);
        } finally {
          authFlowInProgress.current = false;
          setLoading(false);
        }
      },
      verifyAdminAccess,
      logout: async () => {
        const previousUser = user;
        const previousProfile = profile;
        clearAuthUserState();
        setLoading(false);
        setError(null);
        try {
          await signOut(auth);
        } catch (logoutError) {
          setUser(previousUser);
          setProfile(previousProfile);
          setError(errorMessage(logoutError));
          throw logoutError;
        }
      },
    }),
    [user, profile, adminVerified, loading, error, activateUser, clearPrivateState, clearAuthUserState, verifyAdminAccess],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth() {
  const context = useContext(AuthContext);
  if (!context) throw new Error('useAuth must be used inside AuthProvider');
  return context;
}

export { errorMessage };
