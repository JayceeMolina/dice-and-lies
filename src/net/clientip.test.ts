import { describe, expect, it } from 'vitest';
import { addressKey, clientAddress } from './clientip';
import { RateLimiter } from './limits';

const none = { header: null, hops: 0 };

describe('addressKey', () => {
  it('accepts IPv4 addresses and nothing that only looks like one', () => {
    expect(addressKey('203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey(' 203.0.113.7 ')).toBe('203.0.113.7');
    expect(addressKey('256.1.1.1')).toBeNull();
    expect(addressKey('1.2.3')).toBeNull();
    expect(addressKey('1.2.3.4.5')).toBeNull();
    expect(addressKey('not an address')).toBeNull();
    expect(addressKey('')).toBeNull();
    expect(addressKey(undefined)).toBeNull();
    expect(addressKey('<script>')).toBeNull();
  });

  it('reads an IPv4 address that arrived over an IPv6 socket as IPv4', () => {
    expect(addressKey('::ffff:203.0.113.7')).toBe('203.0.113.7');
    expect(addressKey('::ffff:cb00:7107')).toBe('203.0.113.7');
  });

  it('counts every address in one IPv6 /64 as the same person', () => {
    const a = addressKey('2001:db8:1:2::1');
    expect(a).toBe('v6:2001:db8:1:2');
    expect(addressKey('2001:0db8:0001:0002:aaaa:bbbb:cccc:dddd')).toBe(a);
    expect(addressKey('2001:db8:1:3::1')).not.toBe(a);
    expect(addressKey('::1')).toBe('v6:0:0:0:0');
  });

  it('rejects broken IPv6 text', () => {
    expect(addressKey('2001:db8::1::2')).toBeNull();
    expect(addressKey('1:2:3:4:5:6:7:8:9')).toBeNull();
    expect(addressKey('1:2:3:4:5:6:7')).toBeNull();
    expect(addressKey('2001:db8:zzzz::1')).toBeNull();
    expect(addressKey('12345::1')).toBeNull();
    expect(addressKey(':::')).toBeNull();
  });
});

describe('clientAddress', () => {
  it('on your own computer uses the connection and ignores every header', () => {
    expect(clientAddress('192.168.1.20', { 'x-forwarded-for': '6.6.6.6', 'cf-connecting-ip': '7.7.7.7' }, none)).toBe('192.168.1.20');
    expect(clientAddress('::ffff:192.168.1.20', {}, none)).toBe('192.168.1.20');
    expect(clientAddress(undefined, {}, none)).toBe('unknown');
  });

  it('prefers the trusted header when it holds an address', () => {
    const cfg = { header: 'cf-connecting-ip', hops: 2 };
    expect(clientAddress('10.0.0.1', { 'cf-connecting-ip': '198.51.100.9', 'x-forwarded-for': '6.6.6.6, 10.0.0.2' }, cfg)).toBe('198.51.100.9');
  });

  it('falls back when the trusted header is missing or not an address', () => {
    const cfg = { header: 'cf-connecting-ip', hops: 1 };
    expect(clientAddress('10.0.0.1', { 'cf-connecting-ip': 'nonsense', 'x-forwarded-for': '198.51.100.9' }, cfg)).toBe('198.51.100.9');
    expect(clientAddress('10.0.0.1', {}, cfg)).toBe('10.0.0.1');
  });

  it('counts proxies from the end of x-forwarded-for, so a sender cannot choose their own address', () => {
    const cfg = { header: null, hops: 2 };
    // The sender wrote "6.6.6.6"; the two proxies in front of us added the real client and then themselves.
    expect(clientAddress('10.0.0.1', { 'x-forwarded-for': '6.6.6.6, 198.51.100.9, 100.64.0.5' }, cfg)).toBe('198.51.100.9');
    expect(clientAddress('10.0.0.1', { 'x-forwarded-for': ['6.6.6.6', '198.51.100.9, 100.64.0.5'] }, cfg)).toBe('198.51.100.9');
  });

  it('uses the first entry when there are fewer proxies than expected, and the connection when there is no list', () => {
    const cfg = { header: null, hops: 3 };
    expect(clientAddress('10.0.0.1', { 'x-forwarded-for': '198.51.100.9' }, cfg)).toBe('198.51.100.9');
    expect(clientAddress('10.0.0.1', {}, cfg)).toBe('10.0.0.1');
    expect(clientAddress('10.0.0.1', { 'x-forwarded-for': 'garbage' }, cfg)).toBe('10.0.0.1');
  });
});

describe('RateLimiter.has', () => {
  it('reports the limit without counting', () => {
    const r = new RateLimiter(2, 1000);
    expect(r.has('a', 0)).toBe(true);
    expect(r.has('a', 0)).toBe(true);
    r.allow('a', 0);
    r.allow('a', 1);
    expect(r.has('a', 2)).toBe(false);
    expect(r.has('b', 2)).toBe(true);
    expect(r.has('a', 1500)).toBe(true);
  });
});
