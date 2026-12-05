import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";
import { generateClientConfig } from "../services/config.service.js";
import { getPeerStatus } from "../services/wireguard.service.js";
import { removePeer } from "../services/wireguard.service.js";
import { addPeer} from "../services/wireguard.service.js";

const router:Router = Router();

const registerDeviceSchema = z.object({
  name: z.string().min(1).max(50),
  publicKey: z.string().regex(/^[A-Za-z0-9+/]{43}=$/),
  serverId: z.string().uuid(),
});

router.post("/", async (req, res) => {
  const parsed = registerDeviceSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid request",
      details: parsed.error.flatten(),
    });
  }

  const { name, publicKey, serverId } = parsed.data;

  try {
    const server = await prisma.vpnServer.findUnique({
      where: { id: serverId },
    });

    if (!server) {
      return res.status(404).json({ error: "VPN server not found" });
    }

    const existingDevice = await prisma.device.findUnique({
      where: { publicKey },
    });

    if (existingDevice) {
      return res.status(409).json({
        error: "Public key is already registered",
      });
    }

    const devices = await prisma.device.findMany({
      where: { serverId },
      select: { vpnIp: true },
    });

    const usedIps = new Set(devices.map((device) => device.vpnIp));

    let allocatedIp: string | null = null;

    for (let host = 2; host <= 254; host++) {
      const candidate = `10.8.0.${host}`;

      if (!usedIps.has(candidate)) {
        allocatedIp = candidate;
        break;
      }
    }

    if (!allocatedIp) {
      return res.status(409).json({
        error: "No VPN IP addresses available",
      });
    }

    const device = await prisma.device.create({
      data: {
        name,
        publicKey,
        vpnIp: allocatedIp,
        serverId,
      },
    });

    try {
      await addPeer(device.publicKey, device.vpnIp);
    } catch (error) {
      console.error("WireGuard peer registration failed:", error);

      try {
        await removePeer(device.publicKey);
      } catch (cleanupError) {
        console.error("WireGuard peer cleanup failed:", cleanupError);
      }

      await prisma.device.delete({
        where: { id: device.id },
      });

      return res.status(502).json({
        error: "Unable to register device with WireGuard",
      });
    }

    return res.status(201).json({
      message: "Device registered successfully",
      device,
    });
  } catch (error) {
    console.error("Device registration failed:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});


router.get("/:id/config", async (req, res) => {
  try {
    const device = await prisma.device.findUnique({
      where: {
        id: req.params.id,
      },
      include: {
        server: true,
      },
    });

    if (!device) {
      return res.status(404).json({
        error: "Device not found",
      });
    }

    if (device.status !== "ACTIVE") {
      return res.status(409).json({
        error: "Device is not active",
      });
    }

    const config = generateClientConfig(device);

    return res
      .status(200)
      .type("text/plain")
      .send(config);
  } catch (error) {
    console.error("Client configuration generation failed:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});


router.get("/:id/status", async (req, res) => {
  try {
    const device = await prisma.device.findUnique({
      where: { id: req.params.id },
    });

    if (!device) {
      return res.status(404).json({
        error: "Device not found",
      });
    }

    const status = await getPeerStatus(device.publicKey);

    return res.status(200).json({
      deviceId: device.id,
      name: device.name,
      vpnIp: device.vpnIp,
      status: device.status,
      connection: status ?? {
        connected: false,
        latestHandshake: null,
        receivedBytes: 0,
        sentBytes: 0,
      },
    });
  } catch (error) {
    console.error("Peer status lookup failed:", error);

    return res.status(500).json({
      error: "Unable to retrieve device status",
    });
  }
});

router.delete("/:id", async (req, res) => {
  try {
    const device = await prisma.device.findUnique({
      where: { id: req.params.id },
    });

    if (!device) {
      return res.status(404).json({
        error: "Device not found",
      });
    }

    if (device.status === "REVOKED") {
      return res.status(409).json({
        error: "Device is already revoked",
      });
    }

    await removePeer(device.publicKey);

    const updatedDevice = await prisma.device.update({
      where: { id: device.id },
      data: { status: "REVOKED" },
    });

    return res.status(200).json({
      message: "Device revoked successfully",
      device: updatedDevice,
    });
  } catch (error) {
    console.error("Device revocation failed:", error);

    return res.status(500).json({
      error: "Unable to revoke device",
    });
  }
});

export default router;