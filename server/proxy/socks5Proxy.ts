import net from 'node:net';
import type { ProxySharedDeps } from './httpProxy.ts';
import { buildSocks5Reply, parseSocks5Auth, parseSocks5ConnectRequest } from './socksProtocol.ts';
import { validateDestinationPort } from '../security/ipGuard.ts';
import type { ServerState } from '../types.ts';

type HandshakeStage = 'greeting' | 'auth' | 'request' | 'tunnel';

export class Socks5ProxyServer {
  private server: net.Server | null = null;
  private status: ServerState = 'stopped';
  private lastError: string | null = null;
  private currentPort = 0;
  private currentHost = '0.0.0.0';

  constructor(private deps: ProxySharedDeps) {}

  getStatus(): { status: ServerState; port: number; host: string; lastError: string | null } {
    return {
      status: this.status,
      port: this.currentPort,
      host: this.currentHost,
      lastError: this.lastError,
    };
  }

  async start(port: number, bindHost = '0.0.0.0'): Promise<void> {
    if (this.server && this.status === 'running') return;
    this.status = 'starting';
    this.lastError = null;
    this.currentPort = port;
    this.currentHost = bindHost;

    const server = net.createServer((clientSocket) => {
      this.handleClient(clientSocket);
    });

    server.on('error', (err) => {
      this.lastError = err.message;
      this.status = 'error';
    });

    await new Promise<void>((resolve, reject) => {
      const onError = (err: Error) => {
        this.lastError = err.message;
        this.status = 'error';
        reject(err);
      };
      server.once('error', onError);
      server.listen(port, bindHost, () => {
        server.removeListener('error', onError);
        this.server = server;
        this.status = 'running';
        resolve();
      });
    });
  }

  async stop(): Promise<void> {
    if (!this.server) {
      this.status = 'stopped';
      return;
    }
    this.status = 'stopping';
    const srv = this.server;
    this.server = null;
    await new Promise<void>((resolve) => {
      srv.close(() => resolve());
      setTimeout(() => resolve(), 2500);
    });
    this.status = 'stopped';
  }

  private handleClient(clientSocket: net.Socket): void {
    const clientIp = clientSocket.remoteAddress || 'unknown';
    const timeouts = this.deps.getTimeouts();
    clientSocket.setTimeout(timeouts.connectionTimeoutMs);

    const lock = this.deps.rateLimiter.isLockedOut(`proxy:${clientIp}`);
    const rl = this.deps.rateLimiter.checkRateLimit(`proxy-req:${clientIp}`);
    if (lock.locked || !rl.allowed || !this.deps.connectionManager.canAccept()) {
      this.deps.connectionManager.recordBlocked('socks5');
      clientSocket.end(Buffer.from([0x05, 0xff]));
      return;
    }

    let stage: HandshakeStage = 'greeting';
    let buffer = Buffer.alloc(0);
    let authedUser = '';

    const onTimeout = () => {
      if (stage !== 'tunnel') {
        this.deps.connectionManager.recordTimeout('socks5');
        clientSocket.destroy();
      }
    };
    clientSocket.once('timeout', onTimeout);
    clientSocket.on('error', () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
    });

    const onData = (chunk: Buffer) => {
      if (stage === 'tunnel') return;
      buffer = Buffer.concat([buffer, chunk]);
      if (buffer.length > 2048) {
        this.deps.connectionManager.recordFailure('socks5');
        clientSocket.destroy();
        return;
      }

      if (stage === 'greeting') {
        if (buffer.length < 2) return;
        if (buffer[0] !== 0x05) {
          this.deps.connectionManager.recordFailure('socks5');
          clientSocket.end(Buffer.from([0x05, 0xff]));
          return;
        }
        const nMethods = buffer[1];
        if (buffer.length < 2 + nMethods) return;
        const methods = buffer.subarray(2, 2 + nMethods);
        buffer = buffer.subarray(2 + nMethods);

        // Enforce RFC 1929 Username/Password authentication (0x02) — never allow open proxy (0x00)
        if (!methods.includes(0x02) || !this.deps.hasProxyCredentials()) {
          this.deps.connectionManager.recordBlocked('socks5');
          clientSocket.end(Buffer.from([0x05, 0xff]));
          return;
        }
        stage = 'auth';
        clientSocket.write(Buffer.from([0x05, 0x02]));
      }

      if (stage === 'auth') {
        const auth = parseSocks5Auth(buffer);
        if (!auth.complete) return;
        if (!auth.valid || !auth.username || auth.password === undefined) {
          this.deps.connectionManager.recordFailure('socks5');
          clientSocket.end(Buffer.from([0x01, 0x01]));
          return;
        }
        buffer = buffer.subarray(auth.bytesConsumed || 0);
        if (!this.deps.verifyProxyCredentials(auth.username, auth.password)) {
          this.deps.rateLimiter.recordAuthFailure(`proxy:${clientIp}`);
          this.deps.connectionManager.recordAuthFailure('socks5', clientIp);
          clientSocket.end(Buffer.from([0x01, 0x01]));
          return;
        }
        this.deps.rateLimiter.recordAuthSuccess(`proxy:${clientIp}`);
        authedUser = auth.username;
        stage = 'request';
        clientSocket.write(Buffer.from([0x01, 0x00]));
      }

      if (stage === 'request') {
        const req = parseSocks5ConnectRequest(buffer);
        if (!req.complete) return;
        stage = 'tunnel';
        clientSocket.removeListener('data', onData);
        clientSocket.removeListener('timeout', onTimeout);

        if (!req.valid || !req.host || !req.port) {
          this.deps.connectionManager.recordFailure('socks5');
          clientSocket.end(buildSocks5Reply(0x08)); // Address type not supported
          return;
        }
        if (req.command !== 0x01) {
          // Only CONNECT (0x01) is enabled; reject unimplemented BIND / UDP ASSOCIATE cleanly
          this.deps.connectionManager.recordBlocked('socks5');
          clientSocket.end(buildSocks5Reply(0x07)); // Command not supported
          return;
        }
        const leftover = buffer.subarray(req.bytesConsumed || 0);
        void this.connectUpstream(clientSocket, req.host, req.port, authedUser, leftover);
      }
    };

    clientSocket.on('data', onData);
  }

  private async connectUpstream(
    clientSocket: net.Socket,
    targetHost: string,
    targetPort: number,
    username: string,
    leftover: Buffer,
  ): Promise<void> {
    const portCheck = validateDestinationPort(targetPort, this.deps.getAllowedPorts());
    if (!portCheck.allowed) {
      this.deps.connectionManager.recordBlocked('socks5');
      clientSocket.end(buildSocks5Reply(0x02)); // Connection not allowed by ruleset
      return;
    }

    const adDecision = this.deps.adblock.evaluateDomainSafe(targetHost, 'socks5');
    if (adDecision.blocked) {
      this.deps.connectionManager.recordAdBlock('socks5', clientSocket.remoteAddress || 'unknown', targetHost, targetPort, adDecision.reason);
      clientSocket.end(buildSocks5Reply(0x02));
      return;
    }

    const resolved = await this.deps.dnsResolver.resolveAndValidate(targetHost);
    if (!resolved.allowed || !resolved.address) {
      if (resolved.reason?.includes('ENOTFOUND') || resolved.reason?.includes('DNS lookup') || resolved.reason?.includes('EAI_AGAIN')) {
        this.deps.connectionManager.recordDnsError('socks5', clientSocket.remoteAddress || 'unknown', targetHost, targetPort, resolved.reason);
      } else {
        this.deps.connectionManager.recordBlocked('socks5');
      }
      clientSocket.end(buildSocks5Reply(0x02));
      return;
    }

    const timeouts = this.deps.getTimeouts();
    const conn = this.deps.connectionManager.register({
      protocol: 'socks5',
      clientSocket,
      targetHost,
      targetPort,
      resolvedIp: resolved.address,
      dnsTimeMs: resolved.dnsTimeMs,
      dnsFiltered: adDecision.dnsFiltered,
      username,
    });

    const connectStart = performance.now();
    const targetSocket = net.connect({ host: resolved.address, port: targetPort });
    let established = false;

    const cleanup = () => {
      this.deps.connectionManager.remove(conn.id);
      if (!targetSocket.destroyed) targetSocket.destroy();
      if (!clientSocket.destroyed) clientSocket.destroy();
    };

    targetSocket.setTimeout(timeouts.connectionTimeoutMs);
    clientSocket.setTimeout(timeouts.idleTimeoutMs);

    targetSocket.once('connect', () => {
      established = true;
      const tcpConnectMs = Math.round((performance.now() - connectStart) * 100) / 100;
      targetSocket.setNoDelay(true);
      clientSocket.setNoDelay(true);
      targetSocket.setTimeout(timeouts.idleTimeoutMs);
      this.deps.connectionManager.attachTarget(conn.id, targetSocket, tcpConnectMs);

      if (!clientSocket.writable) {
        cleanup();
        return;
      }
      clientSocket.write(buildSocks5Reply(0x00));
      if (leftover.length > 0) {
        this.deps.connectionManager.addBytes(conn.id, 0, leftover.length);
        targetSocket.write(leftover);
      }

      targetSocket.on('data', (chunk: Buffer) => {
        this.deps.connectionManager.addBytes(conn.id, chunk.length, 0);
      });
      clientSocket.on('data', (chunk: Buffer) => {
        this.deps.connectionManager.addBytes(conn.id, 0, chunk.length);
      });

      targetSocket.pipe(clientSocket);
      clientSocket.pipe(targetSocket);
    });

    targetSocket.on('timeout', () => {
      this.deps.connectionManager.recordTimeout('socks5');
      if (!established && clientSocket.writable) {
        clientSocket.end(buildSocks5Reply(0x06)); // TTL expired
      }
      cleanup();
    });

    clientSocket.on('timeout', () => {
      this.deps.connectionManager.recordTimeout('socks5');
      cleanup();
    });

    targetSocket.on('error', () => {
      this.deps.connectionManager.recordFailure('socks5');
      if (!established && clientSocket.writable) {
        clientSocket.end(buildSocks5Reply(0x05)); // Connection refused
      }
      cleanup();
    });

    clientSocket.on('error', cleanup);
    targetSocket.on('close', cleanup);
    clientSocket.on('close', cleanup);
  }
}
