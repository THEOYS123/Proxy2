package com.axgateway.companion

import android.app.NotificationChannel
import android.app.NotificationManager
import android.content.Intent
import android.net.VpnService
import android.os.Build
import android.os.ParcelFileDescriptor
import androidx.core.app.NotificationCompat

/**
 * AX Proxy Gateway Ultimate 2.0 — Android VpnService Companion Starter.
 *
 * IMPORTANT:
 * - This is a starter Kotlin reference module. Building an installable APK
 *   requires Android Studio + Android SDK and must be tested on a real device.
 * - Full-device tunneling of raw IP/UDP/QUIC packets over SOCKS5 requires a
 *   native tun2socks library (e.g. hev-socks5-tunnel / badvpn-tun2socks).
 * - Apps that use hardcoded DNS, DNS-over-HTTPS (DoH), certificate pinning,
 *   or QUIC/UDP may bypass HTTP proxy filtering.
 */
class AxVpnService : VpnService() {
    private var vpnInterface: ParcelFileDescriptor? = null

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val action = intent?.action ?: ACTION_START
        if (action == ACTION_STOP) {
            stopVpn()
            stopSelf()
            return START_NOT_STICKY
        }

        val proxyHost = intent?.getStringExtra(EXTRA_PROXY_HOST).orEmpty()
        val proxyPort = intent?.getIntExtra(EXTRA_PROXY_PORT, 10808) ?: 10808
        startForegroundNotification(proxyHost, proxyPort)
        establishTunnel(proxyHost, proxyPort)
        return START_STICKY
    }

    private fun establishTunnel(proxyHost: String, proxyPort: Int) {
        val builder = Builder()
            .setSession("AX Proxy Gateway")
            .addAddress("10.88.0.2", 32)
            .addDnsServer("1.1.1.1")
            .addRoute("0.0.0.0", 0)
            .setMtu(1500)

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q && proxyHost.isNotBlank()) {
            builder.setHttpProxy(android.net.ProxyInfo.buildDirectProxy(proxyHost, proxyPort))
        }
        vpnInterface = builder.establish()
        // NOTE: Attach tun2socks / packet loop here to forward TCP/UDP to SOCKS5 port 10805
        // and inspect DNS queries on UDP/53 against the AX AdBlock domain list.
    }

    private fun startForegroundNotification(host: String, port: Int) {
        val channelId = "ax_vpn_channel"
        val mgr = getSystemService(NotificationManager::class.java)
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            mgr.createNotificationChannel(
                NotificationChannel(channelId, "AX Proxy Gateway", NotificationManager.IMPORTANCE_LOW)
            )
        }
        val notification = NotificationCompat.Builder(this, channelId)
            .setContentTitle("AX Proxy Gateway Connected")
            .setContentText("Endpoint: $host:$port")
            .setSmallIcon(android.R.drawable.ic_lock_lock)
            .setOngoing(true)
            .build()
        startForeground(101, notification)
    }

    private fun stopVpn() {
        vpnInterface?.close()
        vpnInterface = null
    }

    override fun onDestroy() {
        stopVpn()
        super.onDestroy()
    }

    companion object {
        const val ACTION_START = "com.axgateway.companion.START"
        const val ACTION_STOP = "com.axgateway.companion.STOP"
        const val EXTRA_PROXY_HOST = "proxy_host"
        const val EXTRA_PROXY_PORT = "proxy_port"
    }
}
