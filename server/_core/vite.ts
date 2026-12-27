import express, { type Express } from "express";
import fs from "fs";
import { type Server } from "http";
import { nanoid } from "nanoid";
import path from "path";
import { createServer as createViteServer } from "vite";
import viteConfig from "../../vite.config";
import { displayYear, renderMeta, requestOrigin } from "../seo";

export async function setupVite(app: Express, server: Server) {
  const serverOptions = {
    middlewareMode: true,
    hmr: { server },
    allowedHosts: true as const,
  };

  const vite = await createViteServer({
    ...viteConfig,
    configFile: false,
    // Keep the file-serving limits of vite.config.ts; only the options above differ here.
    server: { ...viteConfig.server, ...serverOptions },
    appType: "custom",
  });

  app.use(vite.middlewares);
  app.use("*", async (req, res, next) => {
    const url = req.originalUrl;

    try {
      const clientTemplate = path.resolve(
        import.meta.dirname,
        "../..",
        "client",
        "index.html"
      );

      // always reload the index.html file from disk incase it changes
      let template = await fs.promises.readFile(clientTemplate, "utf-8");
      template = template.replace(
        `src="/src/main.tsx"`,
        `src="/src/main.tsx?v=${nanoid()}"`
      );
      const page = await vite.transformIndexHtml(url, template);
      const html = renderMeta(page, {
        year: await displayYear(),
        origin: requestOrigin(req),
      });
      res.status(200).set({ "Content-Type": "text/html" }).end(html);
    } catch (e) {
      vite.ssrFixStacktrace(e as Error);
      next(e);
    }
  });
}

export function serveStatic(app: Express) {
  const distPath =
    process.env.NODE_ENV === "development"
      ? path.resolve(import.meta.dirname, "../..", "dist", "public")
      : path.resolve(import.meta.dirname, "public");
  if (!fs.existsSync(distPath)) {
    console.error(
      `Could not find the build directory: ${distPath}, make sure to build the client first`
    );
  }

  // index: false — 首頁一律交給下方 renderMeta 處理，才能帶入年度與網址
  app.use(express.static(distPath, { index: false }));

  // 首頁／後台共用的 HTML，開站時讀一次；{{YEAR}}、{{ORIGIN}} 每次請求再替換
  const indexPath = path.resolve(distPath, "index.html");
  const indexHtml = fs.existsSync(indexPath)
    ? fs.readFileSync(indexPath, "utf-8")
    : "";

  async function sendIndex(
    req: express.Request,
    res: express.Response,
    status = 200
  ) {
    const html = renderMeta(indexHtml, {
      year: await displayYear(),
      origin: requestOrigin(req),
    });
    res.status(status).set({ "Content-Type": "text/html; charset=utf-8" }).end(html);
  }

  // the app's not-found page keeps a real 404 status for crawlers
  app.get("/404", (req, res) => {
    void sendIndex(req, res, 404);
  });

  // fall through to index.html if the file doesn't exist
  app.use("*", (req, res) => {
    void sendIndex(req, res);
  });
}
