import { ipRateLimitKey } from './client-ip.js';

describe('ipRateLimitKey', () => {
  it('una IPv4 cuenta sola', () => {
    expect(ipRateLimitKey('203.0.113.7')).toBe('203.0.113.7');
  });

  it('una IPv4 mapeada en IPv6 cuenta como la IPv4', () => {
    expect(ipRateLimitKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
  });

  it('una IPv6 cuenta por su prefijo /64', () => {
    expect(ipRateLimitKey('2001:db8:1:2:aaaa::1')).toBe('2001:db8:1:2::/64');
    expect(ipRateLimitKey('2001:0DB8:0001:0002:ffff:1:2:3')).toBe(
      '2001:db8:1:2::/64',
    );
  });

  it('dos direcciones del mismo /64 dan la misma clave; otro /64, otra', () => {
    const a = ipRateLimitKey('2001:db8:0:1::a');
    expect(ipRateLimitKey('2001:db8:0:1:ffff:ffff:ffff:ffff')).toBe(a);
    expect(ipRateLimitKey('2001:db8:0:2::a')).not.toBe(a);
  });

  it('expande :: al principio y quita la zona', () => {
    expect(ipRateLimitKey('::1')).toBe('0:0:0:0::/64');
    expect(ipRateLimitKey('fe80::1%eth0')).toBe('fe80:0:0:0::/64');
  });

  it('una IPv6 con IPv4 embebida al final', () => {
    expect(ipRateLimitKey('64:ff9b::192.0.2.1')).toBe('64:ff9b:0:0::/64');
  });

  it('sin IP usa "unknown"; una IPv6 inválida se usa tal cual', () => {
    expect(ipRateLimitKey(undefined)).toBe('unknown');
    expect(ipRateLimitKey('')).toBe('unknown');
    expect(ipRateLimitKey('1::2::3')).toBe('1::2::3');
  });
});
