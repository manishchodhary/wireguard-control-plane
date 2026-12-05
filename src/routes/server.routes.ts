import { Router } from "express";
import { z } from "zod";
import prisma from "../lib/prisma.js";

const router:Router = Router();

const createServerSchema = z.object({
  name: z.string().min(1).max(50),
  endpoint: z.string().min(1),
  subnet: z.string().default("10.8.0.0/24"),
});

router.post("/", async (req, res) => {
  const parsed = createServerSchema.safeParse(req.body);

  if (!parsed.success) {
    return res.status(400).json({
      error: "Invalid request",
      details: parsed.error.flatten(),
    });
  }

  try {
    const server = await prisma.vpnServer.create({
      data: parsed.data,
    });

    return res.status(201).json({
      message: "VPN server registered",
      server,
    });
  } catch (error) {
    console.error("Server registration failed:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

router.get("/", async (_req, res) => {
  try {
    const servers = await prisma.vpnServer.findMany({
      include: {
        _count: {
          select: { devices: true },
        },
      },
    });

    return res.status(200).json({ servers });
  } catch (error) {
    console.error("Fetching servers failed:", error);

    return res.status(500).json({
      error: "Internal server error",
    });
  }
});

export default router;