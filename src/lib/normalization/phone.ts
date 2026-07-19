export function normalizePhone(value: string): string {
  const compact = value.trim().replace(/[\s()-]+/g, "");

  if (compact.startsWith("00")) {
    return `+${compact.slice(2).replace(/[^\d]/g, "")}`;
  }

  if (compact.startsWith("+")) {
    return `+${compact.slice(1).replace(/[^\d]/g, "")}`;
  }

  return compact.replace(/[^\d]/g, "");
}
