import { expect, test } from "@playwright/test";
import type { Identificacao, ReuniaoNaLista } from "../../src/reunioes/tipos";

function somDeTeste() {
  const taxa = 8000;
  const bytes = taxa * 2 * 18;
  const audio = Buffer.alloc(44 + bytes);
  audio.write("RIFF", 0);
  audio.writeUInt32LE(36 + bytes, 4);
  audio.write("WAVEfmt ", 8);
  audio.writeUInt32LE(16, 16);
  audio.writeUInt16LE(1, 20);
  audio.writeUInt16LE(1, 22);
  audio.writeUInt32LE(taxa, 24);
  audio.writeUInt32LE(taxa * 2, 28);
  audio.writeUInt16LE(2, 32);
  audio.writeUInt16LE(16, 34);
  audio.write("data", 36);
  audio.writeUInt32LE(bytes, 40);
  return audio;
}

test("reunião presencial no celular pede nome e papel antes de abrir a nota", async ({ page, request }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const id = "8a08a61f-8bd9-4ccb-94cc-6f886028cf81";
  const titulo = "Teste da reunião presencial";
  const ana = "Pessoas/Ana do Teste.md";
  const headers = { "X-IPD-Notes": "1" };
  expect((await request.post("/api/notas", { headers, data: { titulo: "Ana do Teste", pasta: "Pessoas", corpo: "**Papel habitual:** Sócia\n" } })).ok()).toBe(true);
  const caminho = `Reuniões/${titulo}.md`;
  let enviada: Identificacao[] = [];
  const reuniao: ReuniaoNaLista = {
    id, titulo, data: "2026-12-02", modelo: "padrao", duracao: "00:00:21", status: "aguardando_identificacao", erro: null,
    resumo_pendente: false, resumo_erro: null, destaque: "", participantes: ["Pessoa 1", "Pessoa 2", "Pessoa 3"], revisar_falantes: true,
    falantes_sugeridos: {}, nota_caminho: null, nota_ok: false, tem_audio: true, origem: "arquivo", meet_codigo: null,
    captura_inicio: null, agenda_evento: null, agenda_inicio: null,
  };
  await page.route("**/api/saude", (r) => r.fulfill({ json: { modo: "online" } }));
  await page.route("**/api/reunioes", (r) => r.fulfill({
    json: { reunioes: [reuniao], modelos: [], servicos: { transcricao: true, resumo: true, anotador: false, google: false, contas: [] } },
  }));
  await page.route("**/audio-de-teste.wav", (r) => r.fulfill({ contentType: "audio/wav", body: somDeTeste() }));
  await page.route(`**/api/reunioes/${id}?revisao=1`, (r) => r.fulfill({
    json: { audio: "/audio-de-teste.wav", reuniao, revisao: { pessoas: [{ titulo: "Ana do Teste", caminho: ana }], falantes: reuniao.participantes.map((rotulo, n) => ({
      rotulo, sugestao: n === 1 ? "Bia do Teste" : null, amostra: { inicio: n * 6, fim: n * 6 + 0.5, texto: "Vamos fazer assim." },
    })) } },
  }));
  await page.route(`**/api/reunioes/${id}/identificar`, async (r) => {
    enviada = r.request().postDataJSON().falantes;
    const salva = await request.post("/api/notas", { headers, data: {
      titulo, pasta: "Reuniões", corpo: "**Participantes:** [[Ana do Teste]] (Sócia), Bia do Teste (Cliente), Pessoa 3.\n",
    } });
    expect(salva.ok()).toBe(true);
    Object.assign(reuniao, { status: "pronta", nota_ok: true, nota_caminho: caminho });
    await r.fulfill({ json: { id, status: "resumindo" } });
  });
  await page.route(`**/api/reunioes/${id}`, (r) => r.fulfill({ json: { reuniao, audio: null } }));

  await page.goto(`/?ver=reunioes&reuniao=${id}`);
  const revisao = page.getByRole("form", { name: "Quem é quem" });
  await expect(revisao).toContainText("3 vozes detectadas");
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
  await revisao.getByRole("button", { name: "Ouvir amostra · 00:00:06" }).click();
  await expect.poll(() => revisao.locator("audio").evaluate((a: HTMLAudioElement) => a.paused && a.currentTime > 6.4 && a.currentTime < 8)).toBe(true);
  await revisao.getByRole("group", { name: "Pessoa 1" }).getByLabel("Nota da pessoa").selectOption(ana);
  await expect(revisao.getByLabel("Papel de Pessoa 1 nesta reunião")).toHaveValue("Sócia");
  await expect(revisao.getByLabel("Nome de Pessoa 2")).toHaveValue("");
  await revisao.getByRole("button", { name: /Usar sugestão/ }).click();
  await expect(revisao.getByLabel("Nome de Pessoa 2")).toHaveValue("Bia do Teste");
  await revisao.getByLabel("Papel de Pessoa 2 nesta reunião").fill("Cliente");
  await revisao.getByRole("button", { name: "Consolidar nota" }).click();
  await expect(revisao).toHaveCount(0);
  expect(enviada).toEqual([
    { falante: "Pessoa 1", nota: ana, nome: "", papel: "Sócia" },
    { falante: "Pessoa 2", nome: "Bia do Teste", papel: "Cliente" },
    { falante: "Pessoa 3" },
  ]);
  await page.getByRole("button", { name: /Teste da reunião presencial/ }).first().click();
  await expect(page.locator(".wikilink", { hasText: "Ana do Teste" })).toBeVisible();
});
