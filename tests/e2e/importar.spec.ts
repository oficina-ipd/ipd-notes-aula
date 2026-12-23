import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { zipSync } from "fflate";

const enc = (s: string) => new TextEncoder().encode(s);
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);
// Zips do Finder gravam nomes em UTF-8 sem marcar; a biblioteca devolve os bytes como latin1.
const comoOFinder = (t: string) => String.fromCharCode(...new TextEncoder().encode(t));

test("importar um .zip pela tela (como o do Craft feito no Finder)", async ({ page }) => {
  const zip = zipSync({
    [comoOFinder("Meu Espaço/Não Ordenado/Reunião com fornecedor.md")]: enc("Falar com [Ana](../Pessoas/Ana.md).\n\n![foto](Reuni%C3%A3o%20com%20fornecedor.assets/Image%20(2).png)\n"),
    [comoOFinder("Meu Espaço/Não Ordenado/Reunião com fornecedor.assets/Image (2).png")]: PNG,
    [comoOFinder("Meu Espaço/Pessoas/Ana.md")]: enc("Contato da Ana."),
    [comoOFinder("__MACOSX/Meu Espaço/._Pessoas")]: enc("x"),
  });

  await page.goto("/");
  await page.locator(".atalho-inicio", { hasText: "Importar" }).click();
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({ name: "Meu Espaço.zip", mimeType: "application/zip", buffer: Buffer.from(zip) });

  await expect(page.locator(".aviso")).toContainText("2 notas importadas do Craft");
  await expect(page).toHaveURL(/pasta=importadas/);

  const raiz = path.join(process.env.IPD_E2E_DIR!, "notas", "importadas", "Meu Espaço");
  expect(fs.readFileSync(path.join(raiz, "Não Ordenado", "Reunião com fornecedor.md"), "utf8")).toContain("[[Ana]]");
  expect(fs.existsSync(path.join(raiz, "Não Ordenado", "Reunião com fornecedor.assets", "Image (2).png"))).toBe(true);

  // A nota abre e mostra a ligação e a imagem.
  await page.getByText("Reunião com fornecedor").first().click();
  await expect(page.locator(".wikilink", { hasText: "Ana" })).toBeVisible();
  const imagem = page.locator(".conteudo img");
  await expect(imagem).toBeVisible();
  // O endereço da imagem resolve para o arquivo importado (o PNG do teste é só um cabeçalho, não precisa desenhar).
  const src = await imagem.getAttribute("src");
  expect(decodeURIComponent(src ?? "")).toContain("importadas/Meu Espaço/Não Ordenado/Reunião com fornecedor.assets/Image (2).png");
  expect((await page.request.get(src!)).status()).toBe(200);
});

test("zip sem notas avisa com clareza", async ({ page }) => {
  await page.goto("/");
  await page.locator(".atalho-inicio", { hasText: "Importar" }).click();
  await page.locator('input[type=file][accept*=".zip"]').setInputFiles({ name: "vazio.zip", mimeType: "application/zip", buffer: Buffer.from(zipSync({ "leia.txt": enc("nada") })) });
  await expect(page.locator(".aviso")).toContainText("Nada para importar");
});
