import { defineConfig, type ProxyOptions } from "vite";
import react from "@vitejs/plugin-react";
import { loadEnv } from "vite";
const apiPort = loadEnv("production", ".", "MR_").MR_AUDIT_API || "8000";
const proxy = {
  "/api": {
    target: "http://127.0.0.1:" + Number(apiPort),
    changeOrigin: false,
  },
};
// A second preview can be bound to a Wi-Fi address while Django stays
// on loopback. Only translate requests for that exact listening socket.
const lanPreview: ProxyOptions = {
  ...proxy["/api"],
  configure(server) {
    server.on("proxyReq", (upstream, req) => {
      const { localAddress, localPort } = req.socket;
      if (
        !localAddress ||
        !/^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(localAddress)
      )
        return;
      const address = localAddress + ":" + localPort;
      if (req.headers.host !== address) return;
      upstream.setHeader("Host", "127.0.0.1:" + apiPort);
      if (req.headers.origin === "http://" + address)
        upstream.setHeader("Origin", "http://127.0.0.1:" + apiPort);
    });
  },
};
export default defineConfig({
  plugins: [react()],
  server: { proxy },
  preview: { proxy: { "/api": lanPreview } },
});
