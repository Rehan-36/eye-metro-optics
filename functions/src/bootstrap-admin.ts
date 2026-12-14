import { initializeApp, getApps } from 'firebase-admin/app';
import { getAuth } from 'firebase-admin/auth';
import { FieldValue, getFirestore } from 'firebase-admin/firestore';
import { ADMIN_EMAIL, ADMIN_UID, validPassword } from './auth-utils';

async function main() {
  const projectId = process.env.GCLOUD_PROJECT || process.env.FIREBASE_PROJECT_ID;
  const fullName = process.env.ADMIN_BOOTSTRAP_NAME?.trim();
  const email = process.env.ADMIN_BOOTSTRAP_EMAIL?.trim().toLowerCase();
  const password = process.env.ADMIN_BOOTSTRAP_PASSWORD;

  if (
    !projectId
    || !fullName
    || !email
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
    || email !== ADMIN_EMAIL
    || !password
  ) {
    throw new Error(
      `Set GCLOUD_PROJECT, ADMIN_BOOTSTRAP_NAME, ADMIN_BOOTSTRAP_PASSWORD, and ADMIN_BOOTSTRAP_EMAIL=${ADMIN_EMAIL} in the process environment.`,
    );
  }
  if (!validPassword(password)) {
    throw new Error('ADMIN_BOOTSTRAP_PASSWORD must be 8–128 characters and include a letter and a number.');
  }

  if (!getApps().length) initializeApp({ projectId });
  const auth = getAuth();
  const db = getFirestore();
  const existingAdmins = await db.collection('users').where('role', 'in', ['admin', 'ADMIN']).limit(1).get();
  if (!existingAdmins.empty) throw new Error('An ADMIN account already exists; refusing to bootstrap another.');

  const uid = ADMIN_UID;
  await auth.createUser({
    uid,
    email,
    password,
    displayName: fullName,
  });
  try {
    await auth.setCustomUserClaims(uid, { role: 'admin' });
    const profileRef = db.collection('users').doc(uid);
    await profileRef.create({
      uid,
      fullName,
      phone: '',
      email,
      authEmail: email,
      role: 'admin',
      status: 'ACTIVE',
      mustChangePassword: false,
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
  } catch (error) {
    try {
      await auth.deleteUser(uid);
    } catch (cleanupError) {
      console.error('Could not roll back failed admin bootstrap', cleanupError);
    }
    throw error;
  }

  console.log(`Created ADMIN account ${uid} for ${email} in Firebase project ${projectId}.`);
}

void main().catch((error: unknown) => {
  console.error('Admin bootstrap failed:', error);
  process.exitCode = 1;
});
