/**
 * Gera os ícones do app (site instalável e app de Mac) a partir de um desenho em SVG.
 * Uso: npx tsx scripts/ferramentas/gerar-icones.ts  (precisa do Chromium do Playwright)
 */
import fs from "node:fs";
import path from "node:path";
import { chromium } from "@playwright/test";

const raiz = path.resolve(import.meta.dirname, "..", "..");
const fonte = fs.readFileSync(path.join(raiz, "node_modules/@fontsource/anton/files/anton-latin-400-normal.woff2")).toString("base64");

const html = (tamanho: number, margem: number) => `<!doctype html><html><head><style>
@font-face{font-family:Anton;src:url(data:font/woff2;base64,${fonte}) format("woff2")}
html,body{margin:0;width:${tamanho}px;height:${tamanho}px;background:transparent}
.f{position:absolute;inset:${margem}px;border-radius:${margem ? tamanho * 0.18 : 0}px;background:#090b0a;overflow:hidden;
  box-shadow:inset 0 0 0 ${Math.max(1, tamanho / 256)}px rgba(255,255,255,.08)}
.n{position:absolute;left:0;right:${(tamanho - 2 * margem) * 0.08}px;top:50%;transform:translateY(-54%);text-align:center;font-family:Anton;font-size:${(tamanho - 2 * margem) * 0.72}px;line-height:1;
  background:linear-gradient(180deg,#63c896,#2f7a55 70%,#1d4a34);-webkit-background-clip:text;background-clip:text;color:transparent}
.p{position:absolute;width:${(tamanho - 2 * margem) * 0.1}px;height:${(tamanho - 2 * margem) * 0.1}px;background:#ff9859;
  right:${(tamanho - 2 * margem) * 0.23}px;bottom:${(tamanho - 2 * margem) * 0.225}px}
</style></head><body><div class="f"><div class="n">N</div><div class="p"></div></div></body></html>`;

const navegador = await chromium.launch();
const pagina = await navegador.newPage({ deviceScaleFactor: 1 });
async function gerar(arquivo: string, tamanho: number, margem = 0) {
  await pagina.setViewportSize({ width: tamanho, height: tamanho });
  await pagina.setContent(html(tamanho, margem));
  await pagina.evaluate(() => document.fonts.ready);
  await pagina.screenshot({ path: arquivo, omitBackground: true });
}
await gerar(path.join(raiz, "public/icones/icone-192.png"), 192);
await gerar(path.join(raiz, "public/icones/icone-512.png"), 512);
await gerar(path.join(raiz, "public/icones/apple-touch-icon.png"), 180);
await gerar(path.join(raiz, "public/icones/icone-mac-1024.png"), 1024, 100); // estilo macOS: margem e cantos
await gerar(path.join(raiz, "app/icon.png"), 64);
await navegador.close();
console.log("Ícones gerados em public/icones e app/icon.png");
