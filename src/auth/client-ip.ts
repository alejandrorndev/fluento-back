/**
 * Clave de límite de intentos para una IP. Una IPv4 (o IPv4 mapeada en IPv6)
 * cuenta sola; una IPv6 cuenta por su prefijo /64, porque un cliente suele
 * tener un /64 entero y podría rotar direcciones dentro de él.
 */
export function ipRateLimitKey(ip: string | undefined | null): string {
  if (!ip) return 'unknown';
  const address = ip.split('%')[0].trim().toLowerCase();
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/.exec(address);
  if (mapped) return mapped[1];
  if (!address.includes(':')) return address;
  const groups = expandIpv6(address);
  if (!groups) return address;
  return `${groups.slice(0, 4).join(':')}::/64`;
}

/** Los 8 grupos de una IPv6 (sin ceros a la izquierda), o null si no es válida. */
function expandIpv6(address: string): string[] | null {
  const parts = address.split('::');
  if (parts.length > 2) return null;
  const split = (s: string): string[] =>
    s === ''
      ? []
      : s.split(':').flatMap((g) => (g.includes('.') ? ['0', '0'] : [g]));
  const head = split(parts[0]);
  const tail = parts.length === 2 ? split(parts[1]) : [];
  const missing = 8 - head.length - tail.length;
  if (parts.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array<string>(missing).fill('0'), ...tail];
  if (!groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return null;
  return groups.map((g) => parseInt(g, 16).toString(16));
}
