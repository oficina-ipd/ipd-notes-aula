import fs from "node:fs";
import path from "node:path";
import { expect, test } from "@playwright/test";

const pastaDasNotas = () => path.join(process.env.IPD_E2E_DIR!, "notas");
// Frase e valor inventados para o teste.
const FRASE = "girafa azul come pastel de vento";
const SEGREDO = "wifi-de-teste-8841";

test("campo seguro: o arquivo só tem a cifra e a frase abre o valor", async ({ page }) => {
  await page.goto("/");
  await page.keyboard.press("Alt+KeyN");
  await page.getByPlaceholder("Nome da nota…").fill("Acessos da loja");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/nota=Acessos/);
  const editor = page.locator(".ProseMirror");
  await editor.click();
  await page.keyboard.type("Wi-fi do escritório:");
  await page.keyboard.press("Enter");

  // Primeira vez: cria a frase do cofre, com o aviso de que ninguém recupera.
  await page.getByRole("button", { name: /^Campo seguro/ }).click();
  const criar = page.getByRole("alertdialog", { name: "Criar a frase do cofre" });
  await expect(criar).toContainText("Se esquecer a frase, ninguém recupera esses campos, nem o suporte.");
  await criar.getByLabel("Frase do cofre").fill(FRASE);
  await criar.getByLabel("Repita a frase").fill(FRASE);
  await criar.getByRole("button", { name: "Criar e abrir" }).click();

  const novo = page.getByRole("dialog", { name: "Novo campo seguro" });
  await novo.getByLabel(/Rótulo/).fill("Senha do wi-fi");
  await novo.getByLabel(/Valor/).fill(SEGREDO);
  await novo.getByRole("button", { name: "Salvar" }).click();
  await expect(novo).toHaveCount(0);
  const campo = page.locator(".campo-seguro");
  await expect(campo).toContainText("Senha do wi-fi");
  await expect(campo).toContainText("••••");

  // No disco: bloco ipd-seguro com a cifra, sem o valor em claro.
  const arquivo = path.join(pastaDasNotas(), "Acessos da loja.md");
  const ler = () => (fs.existsSync(arquivo) ? fs.readFileSync(arquivo, "utf8") : "");
  await expect.poll(ler).toMatch(/Wi-fi do escritório:\n\n```ipd-seguro\nrotulo: Senha do wi-fi\nv1:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+:[A-Za-z0-9_-]+\n```/);
  const gravado = ler();
  expect(gravado).not.toContain(SEGREDO);

  // Depois de recarregar, o cofre está trancado.
  await page.reload();
  await expect(campo).toContainText("••••");
  await expect(page.getByTestId("valor-do-campo-seguro")).toHaveCount(0);
  await campo.getByRole("button", { name: "Mostrar" }).click();

  // Frase errada: erro claro e nada muda.
  const abrir = page.getByRole("dialog", { name: "Abrir os campos seguros" });
  await abrir.getByLabel("Frase do cofre").fill("girafa azul come pastel de ventO");
  await abrir.getByRole("button", { name: "Abrir", exact: true }).click();
  await expect(abrir.getByRole("alert")).toContainText("não abre este campo");
  expect(ler()).toBe(gravado);

  // Frase certa: mostra o valor.
  await abrir.getByLabel("Frase do cofre").fill(FRASE);
  await abrir.getByRole("button", { name: "Abrir", exact: true }).click();
  await expect(page.getByTestId("valor-do-campo-seguro")).toHaveText(SEGREDO);
  await campo.getByRole("button", { name: "Esconder" }).click();
  await expect(page.getByTestId("valor-do-campo-seguro")).toHaveCount(0);
  expect(ler()).toBe(gravado);
});
