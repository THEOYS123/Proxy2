# AX Proxy Gateway Ultimate 2.0 — Windows PowerShell Helper
param(
  [Parameter(Mandatory=$false)][ValidateSet("on","off","status","test")][string]$Action = "status",
  [string]$ProxyHost = "",
  [int]$HttpPort = 10808,
  [int]$Socks5Port = 10805
)

$regPath = "HKCU:\Software\Microsoft\Windows\CurrentVersion\Internet Settings"

switch ($Action) {
  "on" {
    if (-not $ProxyHost) { Write-Error "Pass -ProxyHost <your-railway-tcp-host>"; exit 1 }
    Set-ItemProperty -Path $regPath -Name ProxyEnable -Value 1
    Set-ItemProperty -Path $regPath -Name ProxyServer -Value "${ProxyHost}:${HttpPort}"
    Write-Host "Windows system HTTP proxy enabled: ${ProxyHost}:${HttpPort}"
    Write-Host "Note: Applies to WinINET-aware apps. Use a SOCKS5/TUN client (Firefox, sing-box, Clash) for port $Socks5Port."
  }
  "off" {
    Set-ItemProperty -Path $regPath -Name ProxyEnable -Value 0
    Write-Host "Windows system HTTP proxy disabled."
  }
  "status" {
    $enabled = (Get-ItemProperty -Path $regPath -Name ProxyEnable).ProxyEnable
    $server = (Get-ItemProperty -Path $regPath -Name ProxyServer -ErrorAction SilentlyContinue).ProxyServer
    Write-Host "ProxyEnable=$enabled ProxyServer=$server"
  }
  "test" {
    if (-not $ProxyHost) { Write-Error "Pass -ProxyHost <your-railway-tcp-host>"; exit 1 }
    Test-NetConnection -ComputerName $ProxyHost -Port $HttpPort
    Test-NetConnection -ComputerName $ProxyHost -Port $Socks5Port
  }
}
