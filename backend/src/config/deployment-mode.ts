export function isRestrictedBootstrap() {
  return process.env.NODE_ENV === 'production' && process.env.VMS_DEPLOYMENT_MODE === 'bootstrap';
}

export function isSyntheticVisitorEmail(email: string) {
  return /^[^@\s]+@(?:[a-z0-9-]+\.)+test$/i.test(email);
}

export function isSelfHosted() {
  return process.env.NODE_ENV === 'production' && process.env.VMS_DEPLOYMENT_MODE === 'selfhosted';
}
