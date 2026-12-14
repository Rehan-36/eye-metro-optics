export const ADMIN_UID = '3qslCSeCdVaD4tJnMnWnoXBGelf2';
export const ADMIN_EMAIL = 'rehanshaikh91632@gmail.com';

export function isConfiguredAdminIdentity(uid: string, email: string | null | undefined): boolean {
  return uid === ADMIN_UID && email?.trim().toLowerCase() === ADMIN_EMAIL;
}
