// `npm start` shows the built website, `npm run dev` the one being edited.
import http from "node:http";
import path from "node:path";
import serve from "serve-handler";
const dev = process.argv.includes("--dev");
const port = Number(process.env.PORT || (dev ? 3000 : 4173));

const server = http.createServer(async (req, res) => {
  try {
    if (editor) return await editor(req, res);
    if (req.url.split("?")[0] === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      return res.end(JSON.stringify({ ok: true }));
    }
    await serve(req, res, {
      public: path.join(import.meta.dirname, "out"),
      cleanUrls: true,
      directoryListing: false,
    });
  } catch (error) {
    console.error(error);
    if (!res.headersSent) res.writeHead(500);
    res.end();
  }
});

let editor;
if (dev) {
  const { default: next } = await import("next");
  const app = next({
    dev,
    webpack: true,
    dir: import.meta.dirname,
    hostname: "localhost",
    port,
    httpServer: server,
  });
  await app.prepare();
  editor = app.getRequestHandler();
}
server.listen(port, () =>
  console.log("ECR Beach Stays on http://localhost:" + port),
);
