import net from 'node:net';
import type { ProxySharedDeps } from './httpProxy.ts';
import { buildSocks4Reply, parseSocks4Request } from './socksProtocol.ts';
import { validateDestinationPort } from '../security/ipGuard.ts';
import type { ServerState } from '../types.ts';

export class Socks4ProxyServer {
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
      this.deps.connectionManager.recordBlocked('socks4');
      clientSocket.end(buildSocks4Reply(false));
      return;
    }

    let buffer = Buffer.alloc(0);
    let handshakeDone = false;

    const onError = () => {
      if (!clientSocket.destroyed) clientSocket.destroy();
    };
    const onTimeout = () => {
      if (!handshakeDone) {
        this.deps.connectionManager.recordTimeout('socks4');
        clientSocket.destroy();
      }
    };

    clientSocket.once('error', onError);
    clientSocket.once('timeout', onTimeout);

    const onData = (chunk: Buffer) => {
      if (handshakeDone) return;
      buffer = Buffer.concat([buffer, chunk]);
      const parsed = parseSocks4Request(buffer);
      if (!parsed.complete) return;

      handshakeDone = true;
      clientSocket.removeListener('data', onData);
      clientSocket.removeListener('timeout', onTimeout);

      if (!parsed.valid || parsed.command !== 0x01 || !parsed.host || !parsed.port) {
        this.deps.connectionManager.recordFailure('socks4');
        clientSocket.end(buildSocks4Reply(false));
        return;
      }

      const protocol = parsed.isSocks4a ? 'socks4a' : 'socks4';
      const leftover = parsed.bytesConsumed ? buffer.subarray(parsed.bytesConsumed) : Buffer.alloc(0);
      void this.connectUpstream(clientSocket, clientIp, protocol, parsed.host, parsed.port, parsed.userId || '', leftover);
    };

    clientSocket.on('data', onData);
  }

  private async connectUpstream(
    clientSocket: net.Socket,
    clientIp: string,
    protocol: 'socks4' | 'socks4a',
    targetHost: string,
    targetPort: number,
    userId: string,
    leftover: Buffer,
  ): Promise<void> {
    if (!this.deps.hasProxyCredentials() || !this.deps.verifySocks4UserId(userId)) {
      this.deps.rateLimiter.recordAuthFailure(`proxy:${clientIp}`);
      this.deps.connectionManager.recordAuthFailure(protocol, clientIp);
      clientSocket.end(buildSocks4Reply(false));
      return;
    }
    this.deps.rateLimiter.recordAuthSuccess(`proxy:${clientIp}`);

    const portCheck = validateDestinationPort(targetPort, this.deps.getAllowedPorts());
    if (!portCheck.allowed) {
      this.deps.connectionManager.recordBlocked(protocol);
      clientSocket.end(buildSocks4Reply(false));
      return;
    }

    const adDecision = this.deps.adblock.evaluateDomainSafe(targetHost, protocol);
    if (adDecision.blocked) {
      this.deps.connectionManager.recordAdBlock(protocol, clientIp, targetHost, targetPort, adDecision.reason);
      clientSocket.end(buildSocks4Reply(false));
      return;
    }

    const resolved = await this.deps.dnsResolver.resolveAndValidate(targetHost);
    if (!resolved.allowed || !resolved.address) {
      if (resolved.reason?.includes('ENOTFOUND') || resolved.reason?.includes('DNS lookup') || resolved.reason?.includes('EAI_AGAIN')) {
        this.deps.connectionManager.recordDnsError(protocol, clientIp, targetHost, targetPort, resolved.reason);
      } else {
        this.deps.connectionManager.recordBlocked(protocol);
      }
      clientSocket.end(buildSocks4Reply(false));
      return;
    }

    const timeouts = this.deps.getTimeouts();
    const conn = this.deps.connectionManager.register({
      protocol,
      clientSocket,
      targetHost,
      targetPort,
      resolvedIp: resolved.address,
      dnsTimeMs: resolved.dnsTimeMs,
      dnsFiltered: adDecision.dnsFiltered,
      username: userId,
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
      clientSocket.write(buildSocks4Reply(true));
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
      this.deps.connectionManager.recordTimeout(protocol);
      if (!established && clientSocket.writable) {
        clientSocket.end(buildSocks4Reply(false));
      }
      cleanup();
    });

    clientSocket.on('timeout', () => {
      this.deps.connectionManager.recordTimeout(protocol);
      cleanup();
    });

    targetSocket.on('error', () => {
      this.deps.connectionManager.recordFailure(protocol);
      if (!established && clientSocket.writable) {
        clientSocket.end(buildSocks4Reply(false));
      }
      cleanup();
    });

    clientSocket.on('error', cleanup);
    targetSocket.on('close', cleanup);
    clientSocket.on('close', cleanup);
  }
}
