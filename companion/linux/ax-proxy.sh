#!/usr/bin/env bash
# AX Proxy Gateway Ultimate 2.0 — Linux Environment Helper
# Usage: source companion/linux/ax-proxy.sh <host> <user> <pass> [http_port] [socks5_port]

AX_HOST="${1:-}"
AX_USER="${2:-}"
AX_PASS="${3:-}"
AX_HTTP_PORT="${4:-10808}"
AX_SOCKS5_PORT="${5:-10805}"

if [[ -z "$AX_HOST" || -z "$AX_USER" || -z "$AX_PASS" ]]; then
  echo "Usage: source ax-proxy.sh <host> <user> <pass> [http_port] [socks5_port]"
  return 1 2>/dev/null || exit 1
fi

export HTTP_PROXY="http://${AX_USER}:${AX_PASS}@${AX_HOST}:${AX_HTTP_PORT}"
export HTTPS_PROXY="http://${AX_USER}:${AX_PASS}@${AX_HOST}:${AX_HTTP_PORT}"
export ALL_PROXY="socks5h://${AX_USER}:${AX_PASS}@${AX_HOST}:${AX_SOCKS5_PORT}"
export NO_PROXY="localhost,127.0.0.1,::1"

echo "AX Proxy environment exported (HTTP :${AX_HTTP_PORT}, SOCKS5h :${AX_SOCKS5_PORT})."
echo "Test IP with: curl -s https://ipinfo.io/json"
echo "Unset with:   unset HTTP_PROXY HTTPS_PROXY ALL_PROXY NO_PROXY"
