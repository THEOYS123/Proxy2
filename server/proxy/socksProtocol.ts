export interface Socks4ParseResult {
  complete: boolean;
  valid: boolean;
  isSocks4a?: boolean;
  command?: number;
  port?: number;
  host?: string;
  userId?: string;
  bytesConsumed?: number;
  error?: string;
}

/**
 * Pure parser for SOCKS4 and SOCKS4a CONNECT requests.
 * SOCKS4a uses destination IP 0.0.0.x (x != 0) followed by a null-terminated domain name.
 */
export function parseSocks4Request(buffer: Buffer): Socks4ParseResult {
  if (buffer.length < 8) return { complete: false, valid: true };
  const version = buffer[0];
  if (version !== 0x04) {
    return { complete: true, valid: false, error: `Invalid SOCKS4 version byte: ${version}` };
  }
  const command = buffer[1];
  const port = buffer.readUInt16BE(2);
  const ipBytes = [buffer[4], buffer[5], buffer[6], buffer[7]];
  const isSocks4a = ipBytes[0] === 0 && ipBytes[1] === 0 && ipBytes[2] === 0 && ipBytes[3] !== 0;

  const userEnd = buffer.indexOf(0x00, 8);
  if (userEnd === -1) {
    if (buffer.length > 512) {
      return { complete: true, valid: false, error: 'SOCKS4 user ID exceeded limit' };
    }
    return { complete: false, valid: true };
  }
  const userId = buffer.subarray(8, userEnd).toString('utf8');

  if (isSocks4a) {
    const domainEnd = buffer.indexOf(0x00, userEnd + 1);
    if (domainEnd === -1) {
      if (buffer.length > 1024) {
        return { complete: true, valid: false, error: 'SOCKS4a domain exceeded limit' };
      }
      return { complete: false, valid: true };
    }
    const domain = buffer.subarray(userEnd + 1, domainEnd).toString('ascii').trim();
    return {
      complete: true,
      valid: true,
      isSocks4a: true,
      command,
      port,
      host: domain,
      userId,
      bytesConsumed: domainEnd + 1,
    };
  }

  return {
    complete: true,
    valid: true,
    isSocks4a: false,
    command,
    port,
    host: ipBytes.join('.'),
    userId,
    bytesConsumed: userEnd + 1,
  };
}

export function buildSocks4Reply(granted: boolean): Buffer {
  // VN=0x00, CD=0x5A (granted) or 0x5B (rejected/failed), DSTPORT=0, DSTIP=0.0.0.0
  return Buffer.from([0x00, granted ? 0x5a : 0x5b, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
}

export interface Socks5ConnectParseResult {
  complete: boolean;
  valid: boolean;
  command?: number;
  atyp?: number;
  host?: string;
  port?: number;
  bytesConsumed?: number;
  error?: string;
}

export function formatIpv6FromBuffer(buf: Buffer): string {
  const groups: string[] = [];
  for (let i = 0; i < 16; i += 2) {
    groups.push(buf.readUInt16BE(i).toString(16));
  }
  return groups.join(':');
}

/**
 * Pure parser for RFC 1928 SOCKS5 CONNECT request frames.
 */
export function parseSocks5ConnectRequest(buffer: Buffer): Socks5ConnectParseResult {
  if (buffer.length < 4) return { complete: false, valid: true };
  if (buffer[0] !== 0x05) {
    return { complete: true, valid: false, error: `Invalid SOCKS5 version byte: ${buffer[0]}` };
  }
  const command = buffer[1];
  const atyp = buffer[3];

  if (atyp === 0x01) {
    // IPv4: 4 header + 4 ip + 2 port = 10
    if (buffer.length < 10) return { complete: false, valid: true };
    const host = `${buffer[4]}.${buffer[5]}.${buffer[6]}.${buffer[7]}`;
    const port = buffer.readUInt16BE(8);
    return { complete: true, valid: true, command, atyp, host, port, bytesConsumed: 10 };
  }

  if (atyp === 0x03) {
    // Domain: 4 header + 1 len + len + 2 port
    if (buffer.length < 5) return { complete: false, valid: true };
    const domainLen = buffer[4];
    if (domainLen === 0) return { complete: true, valid: false, error: 'Empty SOCKS5 domain length' };
    const totalLen = 5 + domainLen + 2;
    if (buffer.length < totalLen) return { complete: false, valid: true };
    const host = buffer.subarray(5, 5 + domainLen).toString('ascii').trim();
    const port = buffer.readUInt16BE(5 + domainLen);
    return { complete: true, valid: true, command, atyp, host, port, bytesConsumed: totalLen };
  }

  if (atyp === 0x04) {
    // IPv6: 4 header + 16 ip + 2 port = 22
    if (buffer.length < 22) return { complete: false, valid: true };
    const host = formatIpv6FromBuffer(buffer.subarray(4, 20));
    const port = buffer.readUInt16BE(20);
    return { complete: true, valid: true, command, atyp, host, port, bytesConsumed: 22 };
  }

  return { complete: true, valid: false, error: `Unsupported SOCKS5 address type: ${atyp}` };
}

export function buildSocks5Reply(replyCode: number): Buffer {
  // VER=0x05, REP, RSV=0x00, ATYP=0x01 (IPv4), BND.ADDR=0.0.0.0, BND.PORT=0
  return Buffer.from([0x05, replyCode, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00]);
}

export interface Socks5AuthParseResult {
  complete: boolean;
  valid: boolean;
  username?: string;
  password?: string;
  bytesConsumed?: number;
  error?: string;
}

/**
 * Pure parser for RFC 1929 SOCKS5 username/password subnegotiation.
 */
export function parseSocks5Auth(buffer: Buffer): Socks5AuthParseResult {
  if (buffer.length < 2) return { complete: false, valid: true };
  if (buffer[0] !== 0x01) {
    return { complete: true, valid: false, error: `Invalid SOCKS5 auth version: ${buffer[0]}` };
  }
  const uLen = buffer[1];
  if (buffer.length < 2 + uLen + 1) return { complete: false, valid: true };
  const username = buffer.subarray(2, 2 + uLen).toString('utf8');
  const pLenOffset = 2 + uLen;
  const pLen = buffer[pLenOffset];
  const totalLen = pLenOffset + 1 + pLen;
  if (buffer.length < totalLen) return { complete: false, valid: true };
  const password = buffer.subarray(pLenOffset + 1, totalLen).toString('utf8');
  return { complete: true, valid: true, username, password, bytesConsumed: totalLen };
}
