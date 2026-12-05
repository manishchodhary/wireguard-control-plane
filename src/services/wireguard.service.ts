import { execFile } from "node:child_process";
import { promisify } from "node:util";

const execFileAsync = promisify(execFile);

const SSH_HOST = process.env.WG_SSH_HOST;
const SSH_USER = process.env.WG_SSH_USER;
const SSH_KEY_PATH = process.env.WG_SSH_KEY_PATH;
const WG_INTERFACE = process.env.WG_INTERFACE ?? "wg0";

function validatePeer(publicKey: string, vpnIp: string) {
  const validPublicKey = /^[A-Za-z0-9+/]{43}=$/.test(publicKey);
  const validVpnIp = /^10\.8\.0\.(?:[2-9]|[1-9]\d|1\d\d|2[0-4]\d|25[0-4])$/.test(vpnIp);

  if (!validPublicKey || !validVpnIp) {
    throw new Error("Invalid WireGuard peer details");
  }
}

export async function addPeer(
  publicKey: string,
  vpnIp: string
): Promise<void> {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(publicKey)) {
    throw new Error("Invalid WireGuard public key");
  }

  if (!/^10\.8\.0\.(?:[2-9]|[1-9]\d|1\d\d|2[0-4]\d|25[0-4])$/.test(vpnIp)) {
    throw new Error("Invalid VPN IP");
  }

  if (!SSH_HOST || !SSH_USER || !SSH_KEY_PATH) {
    throw new Error("WireGuard SSH configuration is missing");
  }

  await execFileAsync(
    "ssh",
    [
      "-i", SSH_KEY_PATH,
      "-o", "BatchMode=yes",
      "-o", "StrictHostKeyChecking=yes",
      `${SSH_USER}@${SSH_HOST}`,
      `sudo -n /usr/local/sbin/wg-peer-control add ${publicKey} ${vpnIp}`,
    ],
    { timeout: 15000 }
  );
}
export async function getPeerStatus(publicKey: string) {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(publicKey)) {
    throw new Error("Invalid WireGuard public key");
  }

  if (!SSH_HOST || !SSH_USER || !SSH_KEY_PATH) {
    throw new Error("WireGuard SSH configuration is missing");
  }

  const { stdout } = await execFileAsync(
    "ssh",
    [
      "-i", SSH_KEY_PATH,
      "-o", "BatchMode=yes",
      "-o", "StrictHostKeyChecking=yes",
      `${SSH_USER}@${SSH_HOST}`,
      `sudo wg show ${WG_INTERFACE} dump`,
    ],
    { timeout: 15000 },
  );

  const peer = stdout
    .trim()
    .split("\n")
    .slice(1)
    .map((line) => line.split("\t"))
    .find((fields) => fields[0] === publicKey);

  if (!peer) {
    return null;
  }

  const [, , , , latestHandshake, transferRx, transferTx] = peer;

  const handshakeTimestamp = Number(latestHandshake);

  return {
    connected:
      handshakeTimestamp > 0 &&
      Date.now() / 1000 - handshakeTimestamp < 180,
    latestHandshake:
      handshakeTimestamp > 0
        ? new Date(handshakeTimestamp * 1000).toISOString()
        : null,
    receivedBytes: Number(transferRx),
    sentBytes: Number(transferTx),
  };
}

export async function removePeer(publicKey: string): Promise<void> {
  if (!/^[A-Za-z0-9+/]{43}=$/.test(publicKey)) {
    throw new Error("Invalid WireGuard public key");
  }

  if (!SSH_HOST || !SSH_USER || !SSH_KEY_PATH) {
    throw new Error("WireGuard SSH configuration is missing");
  }

  await execFileAsync(
    "ssh",
    [
      "-i", SSH_KEY_PATH,
      "-o", "BatchMode=yes",
      "-o", "StrictHostKeyChecking=yes",
      `${SSH_USER}@${SSH_HOST}`,
      `sudo -n /usr/local/sbin/wg-peer-control remove ${publicKey}`,
    ],
    { timeout: 15000 }
  );
}