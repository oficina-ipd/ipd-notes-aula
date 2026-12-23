/**
 * Teste do modo online contra um Supabase de verdade.
 * Só roda com IPD_NOTES_TESTE_ONLINE=1 e as variáveis do .env.teste-online:
 *   NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY, SUPABASE_SECRET_KEY
 * Cria duas contas temporárias, confere tudo e apaga as contas (as notas vão junto).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { unzipSync } from "fflate";
import { ArmazemSupabase } from "@/online/armazem-supabase";
import { Conflito, JaExiste } from "@/core/erros";

const ligado = process.env.IPD_NOTES_TESTE_ONLINE === "1" && !!process.env.NEXT_PUBLIC_SUPABASE_URL && !!process.env.SUPABASE_SECRET_KEY;
const url = process.env.NEXT_PUBLIC_SUPABASE_URL ?? "";
const publica = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY ?? "";
const secreta = process.env.SUPABASE_SECRET_KEY ?? "";
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 1, 2, 3, 4]);

describe.skipIf(!ligado)("modo online (Supabase de verdade)", () => {
  let admin: SupabaseClient;
  const usuarios: string[] = [];
  let a: ArmazemSupabase;
  let dbB: SupabaseClient;
  let idB = "";

  async function entrar(email: string) {
    const senha = `Teste-${crypto.randomUUID()}`;
    const { data, error } = await admin.auth.admin.createUser({ email, password: senha, email_confirm: true });
    if (error) throw error;
    usuarios.push(data.user.id);
    const db = createClient(url, publica, { auth: { persistSession: false } });
    const r = await db.auth.signInWithPassword({ email, password: senha });
    if (r.error) throw r.error;
    return { db, id: data.user.id };
  }

  beforeAll(async () => {
    admin = createClient(url, secreta, { auth: { persistSession: false } });
    const sufixo = Date.now();
    const A = await entrar(`ipd-notes-teste-a-${sufixo}@exemplo.invalid`);
    const B = await entrar(`ipd-notes-teste-b-${sufixo}@exemplo.invalid`);
    a = new ArmazemSupabase(A.db, A.id);
    dbB = B.db;
    idB = B.id;
  }, 60_000);

  afterAll(async () => {
    for (const id of usuarios) {
      const { data: arqs } = await admin.from("ipd_notes_arquivos").select("caminho").eq("dono", id);
      const { chaveNoStorage } = await import("@/online/armazem-supabase");
      if (arqs?.length) await admin.storage.from("ipd-notes-anexos").remove(arqs.map((x) => chaveNoStorage(id, x.caminho as string)));
      await admin.auth.admin.deleteUser(id);
    }
  }, 60_000);

  it("cria, liga, busca sem acento e mostra quem cita", async () => {
    await a.criar({ titulo: "Fornecedor Café", corpo: "Contato: Ana. Entrega às terças. #compras\n" });
    await a.criar({ titulo: "Reunião", pasta: "Projetos", corpo: "Falei com [[Fornecedor Café]] sobre preço.\n" });
    const n = await a.ler("Fornecedor Café.md");
    expect(n.backlinks.map((b) => b.caminho)).toEqual(["Projetos/Reunião.md"]);
    expect((await a.buscar("reuniao"))[0].caminho).toBe("Projetos/Reunião.md");
    expect((await a.buscar("terca"))[0].trecho).toContain("\u0001terças");
    expect(await a.tags()).toEqual([{ tag: "compras", total: 1 }]);
    await expect(a.criar({ titulo: "fornecedor café" })).rejects.toBeInstanceOf(JaExiste);
  }, 60_000);

  it("renomeia atualizando links e recusa gravação com versão velha", async () => {
    const r = await a.renomear("Fornecedor Café.md", "Café Grão Bom");
    expect(r.notasAtualizadas).toBe(1);
    const reuniao = await a.ler("Projetos/Reunião.md");
    expect(reuniao.corpo).toContain("[[Café Grão Bom]]");
    await a.salvar({ caminho: reuniao.caminho, corpo: "outra versão\n", baseHash: reuniao.hash });
    await expect(a.salvar({ caminho: reuniao.caminho, corpo: "versão velha\n", baseHash: reuniao.hash })).rejects.toBeInstanceOf(Conflito);
  }, 60_000);

  it("diário, fixar, mover, lixeira e restaurar", async () => {
    const d = await a.diario("2026-11-18");
    expect(d.caminho).toBe("diario/2026-11-18.md");
    const c = await a.ler("Café Grão Bom.md");
    expect((await a.salvar({ caminho: c.caminho, baseHash: c.hash, fixada: true })).fixada).toBe(true);
    const movida = await a.mover("Café Grão Bom.md", "Fornecedores");
    expect(movida.caminho).toBe("Fornecedores/Café Grão Bom.md");
    await a.jogarNaLixeira(movida.caminho);
    expect((await a.listar()).some((n) => n.titulo === "Café Grão Bom")).toBe(false);
    const [item] = await a.lixeira();
    expect((await a.restaurar(item.id)).caminho).toBe("Fornecedores/Café Grão Bom.md");
  }, 60_000);

  it("anexa imagem, exporta zip e importa sem sobrescrever", async () => {
    const { relativo } = await a.salvarAnexo("foto.png", PNG, "Projetos/Reunião.md");
    expect(relativo).toBe("../anexos/foto.png");
    expect((await a.lerImagem("anexos/foto.png")).dados.byteLength).toBe(PNG.byteLength);
    // Nome com acento, como um print do Mac: o Storage só aceita o endereço codificado.
    const print = await a.salvarAnexo("Captura de Tela às 10.00.png", new Uint8Array([...PNG, 9]), "Projetos/Reunião.md");
    expect((await a.lerImagem(print.arquivo)).dados.byteLength).toBe(PNG.byteLength + 1);
    const r = await a.importar([
      { caminho: "Craft/Reunião.md", dados: new TextEncoder().encode("importada, ver [[Ana]]") },
      { caminho: "Craft/Não Ordenado/Ana.md", dados: new TextEncoder().encode("contato") },
      { caminho: "Craft/Não Ordenado/Ana.assets/Image (2).png", dados: PNG },
    ]);
    expect(r).toMatchObject({ pasta: "importadas/Craft", notas: 2, imagens: 1, renomeadas: 1 });
    expect((await a.lerImagem("importadas/Craft/Não Ordenado/Ana.assets/Image (2).png")).dados.byteLength).toBe(PNG.byteLength);
    expect((await a.ler("importadas/Craft/Não Ordenado/Ana.md")).backlinks.map((b) => b.titulo)).toEqual(["Reunião (2)"]);
    // Reenviar o mesmo lote (rede falhou no meio) não duplica nada, nem a nota que ganhou " (2)".
    const de_novo = await a.importar(
      [
        { caminho: "Craft/Reunião.md", dados: new TextEncoder().encode("importada, ver [[Ana]]") },
        { caminho: "Craft/Não Ordenado/Ana.md", dados: new TextEncoder().encode("contato") },
        { caminho: "Craft/Não Ordenado/Ana.assets/Image (2).png", dados: PNG },
      ],
      { continuar: "importadas/Craft" },
    );
    expect(de_novo).toMatchObject({ pasta: "importadas/Craft", notas: 0, imagens: 0, ignorados: 3 });
    const zip = Object.keys(unzipSync(await a.exportarZip())).sort();
    expect(zip).toContain("ipd-notes/anexos/foto.png");
    expect(zip).toContain("ipd-notes/importadas/Craft/Reunião (2).md");
  }, 60_000);

  it("uma conta não enxerga nem altera as notas da outra (RLS)", async () => {
    const { data } = await dbB.from("ipd_notes_notas").select("id");
    expect(data).toEqual([]);
    const intruso = new ArmazemSupabase(dbB, a.dono); // finge ser o dono A usando a sessão de B
    expect(await intruso.listar()).toEqual([]);
    const { error } = await dbB.from("ipd_notes_notas").insert({ dono: a.dono, caminho: "x.md", titulo: "x", chave: "x", hash: "x" });
    expect(error).not.toBeNull();
    const imagem = await dbB.storage.from("ipd-notes-anexos").download(`${a.dono}/anexos/foto.png`);
    expect(imagem.data).toBeNull();
    expect(idB).not.toBe(a.dono);
  }, 60_000);
});
