import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { unzipSync } from "fflate";

const pastaDasNotas = () => path.join(process.env.IPD_E2E_DIR!, "notas");

test("escrever, ligar, ver backlink, buscar e exportar", async ({ page, request }) => {
  await page.goto("/");

  // Primeira vez: boas-vindas e criar a primeira nota pelo botão.
  await expect(page.getByRole("heading", { name: /ache tudo na hora/ })).toBeVisible();
  await page.getByRole("button", { name: /Criar a primeira nota/ }).click();
  await page.getByPlaceholder("Nome da nota…").fill("Fornecedor de Café");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/nota=Fornecedor/);
  const editor = page.locator(".ProseMirror");
  await expect(editor).toBeFocused();
  await page.keyboard.type("Contato da Ana, entrega às terças. #compras");
  await expect(page.getByText(/^Salvo/)).toBeVisible();

  // Segunda nota pelo atalho, com link [[ escolhido na sugestão.
  await page.keyboard.press("Alt+KeyN");
  await page.getByPlaceholder("Nome da nota…").fill("Plano da loja");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/nota=Plano/);
  await expect(editor).toBeFocused();
  await page.keyboard.type("Falar com [[Forn");
  await expect(page.locator(".sugestoes")).toContainText("Fornecedor de Café");
  await page.keyboard.press("Enter");
  await page.keyboard.type("amanhã sobre o preço.");
  await page.keyboard.press("Enter");
  await page.keyboard.type("[ ] Pedir orçamento");
  await expect(page.getByText(/^Salvo/)).toBeVisible();

  // O arquivo no disco é Markdown comum.
  await expect
    .poll(() => fs.readFileSync(path.join(pastaDasNotas(), "Plano da loja.md"), "utf8"))
    .toBe("Falar com [[Fornecedor de Café]] amanhã sobre o preço.\n\n- [ ] Pedir orçamento\n");

  // Clicar no link abre a outra nota, que mostra quem a cita.
  await page.locator(".wikilink", { hasText: "Fornecedor de Café" }).click();
  await expect(page).toHaveURL(/nota=Fornecedor/);
  await expect(page.locator(".mencao")).toContainText("Plano da loja");
  await expect(page.locator(".mencao")).toContainText("Falar com [[Fornecedor de Café]] amanhã");

  // Busca instantânea pelo texto, sem acento.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByPlaceholder(/Buscar notas/).fill("orcamento");
  await expect(page.locator(".paleta__lista")).toContainText("Plano da loja");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/nota=Plano/);

  // Tag aparece na barra lateral.
  await expect(page.getByRole("button", { name: "#compras" })).toBeVisible();
  // A tag abre a lista das notas dela, e a pasta da nota aparece como caminho curto.
  await page.getByRole("button", { name: "#compras" }).click();
  await expect(page).toHaveURL(/tag=compras/);
  await expect(page.locator(".cabecalho-secao__titulo")).toContainText("#compras");
  await expect(page.locator(".linha")).toHaveCount(1);
  await page.locator(".linha__principal").click();
  await expect(page).toHaveURL(/nota=Fornecedor/);

  // Exportar: um .zip com os arquivos .md.
  const zip = await request.get("/api/exportar");
  expect(zip.ok()).toBe(true);
  const arquivos = Object.keys(unzipSync(new Uint8Array(await zip.body())));
  expect(arquivos.sort()).toEqual(["ipd-notes/Fornecedor de Café.md", "ipd-notes/Plano da loja.md"]);

  // Celular: a nota continua legível e o menu vira gaveta.
  await page.setViewportSize({ width: 390, height: 844 });
  await expect(page.locator(".titulo-nota")).toBeVisible();
  const largura = await page.evaluate(() => document.documentElement.scrollWidth);
  expect(largura).toBeLessThanOrEqual(390);
  await page.waitForTimeout(400); // fim da animação da gaveta, só para a captura
  await page.screenshot({ path: "test-results/celular-nota.png" });
  await page.getByRole("button", { name: /Barra lateral/ }).click();
  await expect(page.getByRole("navigation", { name: "Navegação das notas" })).toBeInViewport();
  await page.waitForTimeout(400);
  await page.screenshot({ path: "test-results/celular-menu.png" });
});

test("o servidor recusa pedidos de outros sites", async ({ request }) => {
  const semCabecalho = await request.post("/api/notas", { data: { titulo: "x" } });
  expect(semCabecalho.status()).toBe(403);
  const outraOrigem = await request.post("/api/notas", {
    data: { titulo: "x" },
    headers: { "X-IPD-Notes": "1", Origin: "https://exemplo-malicioso.com" },
  });
  expect(outraOrigem.status()).toBe(403);
  const fuga = await request.get("/api/nota?caminho=" + encodeURIComponent("../../etc/passwd.md"));
  expect(fuga.status()).toBe(400);
});
