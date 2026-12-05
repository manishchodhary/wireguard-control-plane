import type { Device, VpnServer } from "../generated/prisma/client.js";

type DeviceWithServer = Device & {
  server: VpnServer;
};

export function generateClientConfig(device: DeviceWithServer) {
  const serverPublicKey = process.env.WG_SERVER_PUBLIC_KEY;
  const dns = process.env.WG_SERVER_DNS ?? "1.1.1.1";

  if (!serverPublicKey) {
    throw new Error("WireGuard server public key is missing");
  }

  return [
    "[Interface]",
    `Address = ${device.vpnIp}/24`,
    `DNS = ${dns}`,
    "",
    "[Peer]",
    `PublicKey = ${serverPublicKey}`,
    `Endpoint = ${device.server.endpoint}`,
    "AllowedIPs = 0.0.0.0/0",
    "PersistentKeepalive = 25",
  ].join("\n");
}