import { expect, test } from "@playwright/test";

test("rede abre pelos macrotemas da pasta Mapa", async ({ page, request }) => {
  const criar = async (titulo: string, pasta: string, corpo: string) => {
    const r = await request.post("/api/notas", { headers: { "X-IPD-Notes": "1" }, data: { titulo, pasta, corpo } });
    expect(r.ok()).toBe(true);
  };
  await criar("Mapa · Empresa (macro)", "Mapa", "- [[Mapa · Clientes (macro)]]\n- [[Mapa · Produtos (macro)]]\n");
  await criar("Mapa · Clientes (macro)", "Mapa", "Volta para [[Mapa · Empresa (macro)]].\n");
  await criar("Mapa · Produtos (macro)", "Mapa", "Volta para [[Mapa · Empresa (macro)]].\n");
  await criar("Mapa · Padaria", "Mapa", "> Macrotema: [[Mapa · Clientes (macro)]].\n\n- [[2026-08-06 Impromptu Google Meet Meeting]]\n");
  await criar("2026-08-06 Impromptu Google Meet Meeting", "Reuniões", "Pedido\n");
  await criar("Nota de código", "GitHub/x", "nada\n");

  await page.goto("/?ver=rede");
  await expect(page.getByRole("button", { name: "Por tema", exact: true })).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByLabel("Macrotemas visíveis")).toContainText("Empresa");
  await expect(page.locator(".rede__rodape")).toContainText("4 notas · 3 ligações");

  // Escolher o tema abre as notas dele, com o nome da reunião legível.
  await page.locator(".rede__busca").fill("Padaria");
  await page.locator(".rede__busca").press("Enter");
  await expect(page.locator(".rede__ficha")).toContainText("Padaria");
  await expect(page.locator(".rede__rodape")).toContainText("5 notas · 4 ligações");
  await expect(page.locator(".rede__ficha")).toContainText("Reunião de 06/08/2026");
  await expect(page.locator(".rede__ficha")).toContainText("Clientes (macrotema)");

  // Achar uma nota recolhida abre o tema dela.
  await page.goto("/?ver=rede");
  await expect(page.locator(".rede__rodape")).toContainText("4 notas");
  await page.locator(".rede__busca").fill("Impromptu");
  await page.locator(".rede__busca").press("Enter");
  await expect(page.locator(".rede__nome")).toHaveText("Reunião de 06/08/2026");

  // Clicar no centro da tela, com tudo enquadrado, escolhe o macrotema central.
  await page.goto("/?ver=rede");
  await page.waitForTimeout(3500);
  await page.getByLabel("Enquadrar tudo").click();
  const c = (await page.locator(".rede__tela").boundingBox())!;
  await page.mouse.click(c.x + c.width / 2, c.y + c.height / 2);
  await expect(page.locator(".rede__nome")).toHaveText("Empresa");

  // Voltar para a visão por pasta mostra tudo, inclusive GitHub.
  await page.getByRole("button", { name: "Por tema", exact: true }).click();
  await expect(page.getByLabel("Pastas visíveis")).toContainText("Mapa");
  await expect(page.getByRole("button", { name: "Por pasta" })).toBeVisible();
});
