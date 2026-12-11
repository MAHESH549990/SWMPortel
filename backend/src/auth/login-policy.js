export function emailVerificationRequired(user, emailEnabled) {
  return emailEnabled === true && user?.role !== 'admin' && !user?.email_verified_at;
}
