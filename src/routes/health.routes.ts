import { Router } from "express";

const router:Router = Router();

router.get("/", (_req, res) => {
  res.status(200).json({
    status: "ok",
    service: "vpn-control-api",
    timestamp: new Date().toISOString(),
  });
});

export default router;