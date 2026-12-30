/** Manual dialer only. Does not initiate or verify a completed call. */
export function manualDialUri(phone: string): string | null {
  const normalized = phone.trim().replace(/[\s().-]/g, '');
  if (!/^\+?[0-9]{7,15}$/.test(normalized)) return null;
  return `tel:${normalized}`;
}
