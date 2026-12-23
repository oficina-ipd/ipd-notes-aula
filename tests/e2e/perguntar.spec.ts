import { expect, test } from "@playwright/test";

// Perguntar às notas sem chave da IA (o servidor de teste não tem): busca, trechos e fonte.
// Dados inventados.
test("perguntar às notas acha o trecho, mostra a fonte e abre a nota", async ({ page, request }) => {
  const headers = { "X-IPD-Notes": "1" };
  const criar = async (titulo: string, pasta: string, corpo: string) => {
    const r = await request.post("/api/notas", { headers, data: { titulo, pasta, corpo } });
    expect(r.ok()).toBe(true);
  };
  await criar(
    "2026-12-08 Reunião Lumen",
    "Projetos/Lumen",
    "**Data:** 08/12/2026 · **Duração:** 20 min\n\n## Decisões\n\n- Abertura da loja Lumen passa de 12/12 para 19/12 · `00:06:32`\n\n## Próximos passos\n\n- [ ] Cotar frete — **Bia** · até 15/12\n",
  );
  await criar("Cardápio Lumen", "Outros", "Abertura da cozinha às 11h.\n");

  // A rota só aceita a sessão do app: chave pessoal (Bearer) fica de fora.
  const comChave = await request.post("/api/perguntar", {
    headers: { ...headers, Authorization: "Bearer ipdn_teste" },
    data: { acao: "buscar", pergunta: "abertura", escopo: { tipo: "todas" } },
  });
  expect(comChave.status()).toBe(403);

  await page.goto("/?nota=Projetos/Lumen/2026-12-08%20Reuni%C3%A3o%20Lumen.md");
  await expect(page.locator(".ProseMirror")).toContainText("Abertura da loja");

  // Pela nota, o painel começa em "Esta nota".
  await page.keyboard.press("Alt+KeyJ");
  const painel = page.getByRole("complementary", { name: "Perguntar às notas" });
  await expect(painel).toBeVisible();
  await expect(painel.getByRole("radio", { name: "Esta nota" })).toHaveAttribute("aria-checked", "true");

  await painel.getByLabel("Sua pergunta").fill("Para quando ficou a abertura?");
  await painel.getByRole("button", { name: "Buscar nas notas" }).click();
  await expect(painel.locator(".perguntar__trecho").first()).toContainText("19/12");
  await expect(painel.locator(".perguntar__meta").first()).toContainText("00:06:32");
  // Escopo de uma nota: o cardápio, que também fala de abertura, não entra.
  await expect(painel).not.toContainText("Cardápio");
  // Sem chave no servidor, não há botão de IA e o aviso é claro.
  await expect(painel.getByRole("button", { name: "Responder com IA" })).toHaveCount(0);
  await expect(painel).toContainText("A IA não está ligada neste servidor");

  // "Minhas notas" procura em tudo.
  await painel.getByRole("radio", { name: "Minhas notas" }).click();
  await painel.getByLabel("Sua pergunta").fill("abertura");
  await painel.getByRole("button", { name: "Buscar nas notas" }).click();
  await expect(painel).toContainText("Cardápio Lumen");

  // "Onde paramos?" puxa a tarefa aberta.
  await painel.getByRole("radio", { name: "Esta pasta" }).click();
  await painel.getByRole("button", { name: "Onde paramos?" }).click();
  await expect(painel).toContainText("☐ Cotar frete");

  // Ver na nota abre a fonte e marca o trecho.
  await painel.getByRole("button", { name: "Ver na nota" }).first().click();
  await expect(page).toHaveURL(/nota=Projetos/);
  await expect(page.locator(".destaque-pergunta")).toHaveCount(1);

  // Fechar apaga a conversa.
  await painel.getByRole("button", { name: "Fechar e apagar a conversa" }).click();
  await expect(painel).toHaveCount(0);
});
