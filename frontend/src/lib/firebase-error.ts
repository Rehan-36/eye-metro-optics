interface FirebaseErrorDetails {
  code: string;
  message: string;
}

export function getFirebaseErrorDetails(error: unknown): FirebaseErrorDetails {
  const details = typeof error === 'object' && error !== null ? error : null;
  const code = details && 'code' in details ? String(details.code) : '';
  const message = details && 'message' in details
    ? String(details.message)
    : error instanceof Error
      ? error.message
      : String(error);
  return { code, message };
}

export function formatFirebaseError(error: unknown, fallback: string): string {
  const { code, message } = getFirebaseErrorDetails(error);
  if (code) return `${fallback} (Firebase error ${code}: ${message})`;
  return message || fallback;
}

export function logFirebaseError(context: string, error: unknown): void {
  console.error(context, getFirebaseErrorDetails(error));
}
