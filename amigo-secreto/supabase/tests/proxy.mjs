// Imita la puerta de enlace de Supabase: /rest/v1/* -> PostgREST (que sirve en la raíz).
import http from "node:http";
http.createServer((req, res) => {
  const p = http.request({ host: "127.0.0.1", port: 3398, path: req.url.replace(/^\/rest\/v1/, "") || "/", method: req.method, headers: req.headers },
    r => { res.writeHead(r.statusCode, r.headers); r.pipe(res); });
  p.on("error", () => { res.writeHead(502); res.end(); }); req.pipe(p);
}).listen(3399, "127.0.0.1");
