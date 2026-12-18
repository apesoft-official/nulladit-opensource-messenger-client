// Never take the displayed signing site from the gateway or the query string.
export const PRIMARY_SITE = 'https://nulladit.org';
export const BACKUP_SITE = 'https://nulladit-opensource.pages.dev';

export const INSTALLED_CONSOLE = 'http://127.0.0.1:8765';

export function isOfficialSite(origin) {
  return origin === PRIMARY_SITE || origin === BACKUP_SITE;
}

export function walletSite() {
  const { origin } = window.location;
  if (isOfficialSite(origin)) return origin;
  // The installed operator uses the existing primary-site signature format.
  // It is not an official website and has a separate gateway opt-in.
  if (origin === INSTALLED_CONSOLE) return PRIMARY_SITE;
  throw new Error('Check the NULLADIT website address before using your wallet.');
}
