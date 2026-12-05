import express, { type Express } from "express";
import healthRoutes from "./routes/health.routes.js";
import deviceRoutes from "./routes/device.routes.js";
import serverRoutes from "./routes/server.routes.js";

const app: Express = express();

app.use(express.json());

app.use("/api/health", healthRoutes);
app.use("/api/devices", deviceRoutes);
app.use("/api/servers", serverRoutes);

export default app;