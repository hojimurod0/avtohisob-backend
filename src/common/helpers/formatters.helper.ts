export function normalizePhone(phone: string): string {
  const digits = phone.replace(/\D/g, '');
  if (digits.startsWith('998') && digits.length === 12) {
    return `+${digits}`;
  }

  if (digits.length === 9) {
    return `+998${digits}`;
  }

  return phone.startsWith('+') ? phone : `+${digits}`;
}

export function formatPrice(amount: number, currency = 'USD'): string {
  return `${new Intl.NumberFormat('uz-UZ').format(amount)} ${currency}`;
}
