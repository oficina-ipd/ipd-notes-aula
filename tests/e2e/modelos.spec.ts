import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const pastaDasNotas = () => path.join(process.env.IPD_E2E_DIR!, "notas");

test("nova nota com modelo, sumário e modelo próprio", async ({ page }) => {
  await page.goto("/");

  // Modelo de fábrica, com o nome digitado.
  await page.keyboard.press("Alt+KeyN");
  await page.getByPlaceholder("Nome da nota…").fill("Conversa com a gráfica");
  await expect(page.getByRole("option", { name: /em branco/ })).toBeVisible();
  await page.getByRole("option", { name: /^Reunião Pauta/ }).click();
  await expect(page).toHaveURL(/nota=Conversa/);
  await expect(page.locator(".ProseMirror h2")).toHaveCount(4);
  const arquivo = path.join(pastaDasNotas(), "Conversa com a gráfica.md");
  await expect.poll(() => (fs.existsSync(arquivo) ? fs.readFileSync(arquivo, "utf8") : "")).toContain("## Próximos passos\n\n- [ ] Quem faz o quê, até quando");
  // Abre no editor visual, não no Markdown puro.
  await expect(page.locator(".aviso-modo")).toHaveCount(0);

  // Sumário: botão abre a lista e o clique leva ao trecho.
  const botao = page.getByRole("button", { name: "Sumário" });
  await botao.click();
  const painel = page.locator("#sumario-lista");
  await expect(painel.locator(".sumario__item")).toHaveText(["Pauta", "Anotações", "Decisões", "Próximos passos"]);
  await painel.getByRole("button", { name: "Próximos passos" }).click();
  await expect(botao).toHaveAttribute("aria-expanded", "false");

  // Modelo da própria pessoa, na pasta Modelos.
  await page.keyboard.press("Alt+KeyN");
  await page.getByRole("option", { name: /Criar o seu modelo/ }).click();
  await expect(page).toHaveURL(/nota=Modelos/);
  await expect.poll(() => fs.existsSync(path.join(pastaDasNotas(), "Modelos", "Meu modelo.md"))).toBe(true);

  await page.keyboard.press("Alt+KeyN");
  await page.getByPlaceholder("Nome da nota…").fill("Cliente novo");
  await page.getByRole("option", { name: /^Meu modelo/ }).click();
  await expect(page).toHaveURL(/nota=Cliente/);
  const proprio = path.join(pastaDasNotas(), "Cliente novo.md");
  await expect.poll(() => (fs.existsSync(proprio) ? fs.readFileSync(proprio, "utf8") : "")).toMatch(/Escreva \p{L}+-feira|Escreva (sábado|domingo)/u);
});
