import { Router } from "express";

const upstream = "https://maps.vietmap.vn";
const placeholder = "https://wanderly-map.invalid";
export const mapAssets = Router();

function resourceUrl(value, base) {
  const url = new URL(value, base);
  if (url.origin !== upstream) {
    if (url.searchParams.has("apikey")) throw Error("Unexpected map host");
    return value;
  }
  url.searchParams.delete("apikey");
  return (placeholder + url.pathname + url.search).replace(/%7B/gi, "{").replace(/%7D/gi, "}");
}

function rewriteResources(value, base) {
  if (!value || typeof value !== "object") return;
  for (const [name, child] of Object.entries(value)) {
    if (typeof child === "string" && ["url", "sprite", "glyphs"].includes(name))
      value[name] = resourceUrl(child, base);
    else if (name === "tiles" && Array.isArray(child))
      value[name] = child.map(tile => resourceUrl(tile, base));
    else rewriteResources(child, base);
  }
}

mapAssets.use(async (req, res) => {
  const key = process.env.VIETMAP_TILE_KEY;
  if (!key) return res.sendStatus(503);
  if (req.method !== "GET") return res.sendStatus(405);
  try {
    const target = new URL(upstream + req.url);
    if (target.origin !== upstream || !/^\/maps\/(?:styles\/tm|fonts|tiles)\//.test(target.pathname) ||
        /%25|%2e|%2f|%5c/i.test(target.pathname)) return res.sendStatus(404);
    target.searchParams.set("apikey", key);
    const asset = await fetch(target, { redirect: "error", signal: AbortSignal.timeout(10000) });
    if (!asset.ok) return res.sendStatus(502);
    const mime = asset.headers.get("content-type") || "";
    if (mime.includes("json") || target.pathname.endsWith(".json")) {
      const data = await asset.json();
      rewriteResources(data, target);
      const json = JSON.stringify(data);
      if (json.includes(key) || json.includes(encodeURIComponent(key))) return res.sendStatus(502);
      return res.type("application/json").send(json);
    }
    if (!/\.(png|webp|jpg|pbf|mvt)$/i.test(target.pathname) ||
        /text|html|xml|json/i.test(mime)) return res.sendStatus(502);
    const bytes = Buffer.from(await asset.arrayBuffer());
    if (bytes.includes(Buffer.from(key))) return res.sendStatus(502);
    return res.type(mime || "application/octet-stream").send(bytes);
  } catch {
    return res.sendStatus(502);
  }
});