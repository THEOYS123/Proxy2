import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildSocks4Reply,
  buildSocks5Reply,
  parseSocks4Request,
  parseSocks5Auth,
  parseSocks5ConnectRequest,
} from '../proxy/socksProtocol';

test('parses SOCKS4 IPv4 CONNECT packet with user ID', () => {
  const pkt = Buffer.concat([
    Buffer.from([0x04, 0x01, 0x00, 0x50, 93, 184, 216, 34]),
    Buffer.from('axuser\0', 'ascii'),
  ]);
  const res = parseSocks4Request(pkt);
  assert.equal(res.complete, true);
  assert.equal(res.valid, true);
  assert.equal(res.isSocks4a, false);
  assert.equal(res.host, '93.184.216.34');
  assert.equal(res.port, 80);
  assert.equal(res.userId, 'axuser');
});

test('parses SOCKS4a domain CONNECT packet', () => {
  const pkt = Buffer.concat([
    Buffer.from([0x04, 0x01, 0x01, 0xbb, 0, 0, 0, 1]),
    Buffer.from('axuser\0', 'ascii'),
    Buffer.from('example.com\0', 'ascii'),
  ]);
  const res = parseSocks4Request(pkt);
  assert.equal(res.complete, true);
  assert.equal(res.valid, true);
  assert.equal(res.isSocks4a, true);
  assert.equal(res.host, 'example.com');
  assert.equal(res.port, 443);
  assert.equal(res.userId, 'axuser');
});

test('parses SOCKS5 username/password auth frame', () => {
  const user = Buffer.from('axuser', 'utf8');
  const pass = Buffer.from('secret99', 'utf8');
  const pkt = Buffer.concat([Buffer.from([0x01, user.length]), user, Buffer.from([pass.length]), pass]);
  const res = parseSocks5Auth(pkt);
  assert.equal(res.complete, true);
  assert.equal(res.valid, true);
  assert.equal(res.username, 'axuser');
  assert.equal(res.password, 'secret99');
});

test('parses SOCKS5 IPv4, Domain, and IPv6 CONNECT frames', () => {
  const ipv4 = Buffer.from([0x05, 0x01, 0x00, 0x01, 1, 1, 1, 1, 0x01, 0xbb]);
  const r4 = parseSocks5ConnectRequest(ipv4);
  assert.equal(r4.valid, true);
  assert.equal(r4.host, '1.1.1.1');
  assert.equal(r4.port, 443);

  const dom = Buffer.from('example.com', 'ascii');
  const domainPkt = Buffer.concat([
    Buffer.from([0x05, 0x01, 0x00, 0x03, dom.length]),
    dom,
    Buffer.from([0x00, 0x50]),
  ]);
  const rDom = parseSocks5ConnectRequest(domainPkt);
  assert.equal(rDom.valid, true);
  assert.equal(rDom.host, 'example.com');
  assert.equal(rDom.port, 80);

  const ipv6 = Buffer.alloc(22);
  ipv6[0] = 0x05;
  ipv6[1] = 0x01;
  ipv6[3] = 0x04;
  ipv6.writeUInt16BE(0x2606, 4);
  ipv6.writeUInt16BE(0x2800, 6);
  ipv6.writeUInt16BE(443, 20);
  const r6 = parseSocks5ConnectRequest(ipv6);
  assert.equal(r6.valid, true);
  assert.equal(r6.port, 443);
  assert.ok(r6.host?.startsWith('2606:2800:'));
});

test('builds valid SOCKS4 and SOCKS5 replies', () => {
  assert.equal(buildSocks4Reply(true)[1], 0x5a);
  assert.equal(buildSocks4Reply(false)[1], 0x5b);
  assert.equal(buildSocks5Reply(0x00)[1], 0x00);
  assert.equal(buildSocks5Reply(0x02)[1], 0x02);
});
