import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { unzipSync, zipSync } from "fflate";
import { aplicarCopia, pastaAnterior, pastaDaCopia, trazerVersoes } from "@/core/copia";

const NOME = "ipd-notes (cópia online)";
let base = "";
let destino = "";
beforeEach(() => {
  base = fs.mkdtempSync(path.join(os.tmpdir(), "ipd-notes-copia-"));
  destino = path.join(base, NOME);
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
  vi.unstubAllEnvs();
  fs.rmSync(base, { recursive: true, force: true });
});

const enc = (s: string) => new TextEncoder().encode(s);
/** Um .zip como o do site. A data muda a cada exportação, mesmo com as mesmas notas. */
let hora = Date.UTC(2026, 0, 2);
const zipar = (notas: Record<string, string>) =>
  zipSync(Object.fromEntries(Object.entries(notas).map(([c, t]) => [`ipd-notes/${c}`, enc(t)])), { mtime: (hora += 60_000) });
const ler = (rel: string, raiz = destino) => fs.readFileSync(path.join(raiz, rel), "utf8");
const existe = (rel: string) => fs.existsSync(path.join(destino, rel));
const ino = (abs: string) => fs.statSync(abs).ino;
const versoes = (raiz = destino) => fs.readdirSync(path.join(raiz, ".versoes")).filter((n) => n.endsWith(".zip")).sort();
const visiveis = () => fs.readdirSync(destino).filter((n) => !n.startsWith("."));
const semProvisorio = () => fs.readdirSync(path.join(destino, ".versoes")).every((n) => !n.startsWith(".parcial-"));
function guardar(raiz: string, dia: string, zip: Uint8Array, data = new Date()) {
  fs.mkdirSync(path.join(raiz, ".versoes"), { recursive: true });
  const arq = path.join(raiz, ".versoes", `${dia}.zip`);
  fs.writeFileSync(arq, zip);
  fs.utimesSync(arq, data, data);
}

describe("cópia das notas online", () => {
  it("atualiza a pasta, guarda o zip do dia e ignora caminhos perigosos", () => {
    aplicarCopia(zipar({ "A.md": "a", "Velha.md": "v" }), destino);
    const r = aplicarCopia(zipar({ "A.md": "a2", "P/B.md": "b", "../fora.md": "x", ".oculta/C.md": "c" }), destino);
    expect(r).toMatchObject({ arquivos: 2, gravados: 2, removidos: 1, versaoNova: true });
    expect(ler("A.md")).toBe("a2");
    expect(existe("Velha.md")).toBe(false);
    expect(fs.existsSync(path.join(base, "fora.md"))).toBe(false);
    expect(versoes()).toHaveLength(1);
  });

  // A causa das pastas "ipd-notes (cópia online) 2", "3"…: cada cópia trocava a pasta por outra de mesmo nome.
  it("nunca troca nem renomeia a pasta, e não cria nada ao lado dela", () => {
    aplicarCopia(zipar({ "A.md": "a", "P/B.md": "b" }), destino);
    const antes = [destino, path.join(destino, "P"), path.join(destino, "P/B.md")].map(ino);
    const renomear = vi.spyOn(fs, "renameSync");
    const criar = vi.spyOn(fs, "mkdirSync");
    aplicarCopia(zipar({ "A.md": "a2", "P/B.md": "b", "N/C.md": "c" }), destino);
    expect([destino, path.join(destino, "P"), path.join(destino, "P/B.md")].map(ino)).toEqual(antes);
    for (const alvo of [...renomear.mock.calls.flat(), ...criar.mock.calls.map((c) => c[0])].map(String)) expect(alvo === destino || alvo.startsWith(destino + path.sep)).toBe(true);
    expect(renomear.mock.calls.flat().map(String)).not.toContain(destino);
    expect(fs.readdirSync(base)).toEqual([NOME]);
  });

  it("sem mudança: não lê, não grava e não cria zip, nem no dia seguinte", () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date(2026, 11, 10, 12) });
    const notas = { "A.md": "a", "P/B.md": "b" };
    aplicarCopia(zipar(notas), destino);
    vi.setSystemTime(new Date(2026, 11, 11, 12));
    const gravar = vi.spyOn(fs, "writeFileSync");
    const lidos = vi.spyOn(fs, "readFileSync");
    const r = aplicarCopia(zipar(notas), destino);
    expect(r).toMatchObject({ arquivos: 2, gravados: 0, removidos: 0, versaoNova: false });
    expect(gravar).not.toHaveBeenCalled();
    expect(lidos.mock.calls.map((c) => path.basename(String(c[0])))).toEqual(["estado.json"]);
    expect(versoes()).toEqual(["2026-12-10.zip"]);
  });

  it("guarda as últimas 14 versões diárias", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    for (let d = 1; d <= 16; d++) {
      vi.setSystemTime(new Date(2026, 11, d, 12));
      aplicarCopia(zipar({ "A.md": `dia ${d}` }), destino);
    }
    expect(versoes()).toHaveLength(14);
    expect(versoes()[0]).toBe("2026-12-03.zip");
  });

  it("assume a cópia feita pela versão antiga do app sem regravar nada", () => {
    const notas = { "A.md": "a", "Saiu.md": "s" };
    fs.mkdirSync(destino);
    for (const [n, t] of Object.entries(notas)) fs.writeFileSync(path.join(destino, n), t);
    fs.writeFileSync(path.join(destino, "minha.md"), "posta à mão");
    guardar(destino, "2026-12-01", zipar(notas));
    const a = ino(path.join(destino, "A.md"));
    const r = aplicarCopia(zipar({ "A.md": "a" }), destino);
    expect(r).toMatchObject({ gravados: 0, removidos: 1 });
    expect(ino(path.join(destino, "A.md"))).toBe(a);
    expect(existe("Saiu.md")).toBe(false);
    expect(ler("minha.md")).toBe("posta à mão"); // não veio da cópia: não sai
    expect(versoes()).toHaveLength(2);
  });

  it("conserta arquivo mexido ou apagado na cópia", () => {
    const notas = { "A.md": "a", "B.md": "b" };
    aplicarCopia(zipar(notas), destino);
    fs.writeFileSync(path.join(destino, "A.md"), "z");
    fs.utimesSync(path.join(destino, "A.md"), new Date(2020, 0, 1), new Date(2020, 0, 1));
    fs.rmSync(path.join(destino, "B.md"));
    expect(aplicarCopia(zipar(notas), destino)).toMatchObject({ gravados: 2, versaoNova: false });
    expect([ler("A.md"), ler("B.md")]).toEqual(["a", "b"]);
  });

  it("interrompida em qualquer ponto: nada some, nenhum arquivo fica pela metade e a seguinte termina", () => {
    const antes = { "A.md": "a", "B.md": "b", "Saiu.md": "s" };
    const depois = { "A.md": "a novo", "B.md": "b novo", "P/C.md": "c" };
    const renomear = fs.renameSync;
    let parou = 0;
    for (let corte = 0; ; corte++) {
      fs.rmSync(destino, { recursive: true, force: true });
      aplicarCopia(zipar(antes), destino);
      let n = 0;
      const espiao = vi.spyOn(fs, "renameSync").mockImplementation((a, b) => {
        if (n++ === corte) throw new Error("app encerrado");
        renomear(a, b);
      });
      let caiu = false;
      try {
        aplicarCopia(zipar(depois), destino);
      } catch {
        caiu = true;
      }
      espiao.mockRestore();
      if (!caiu) break;
      parou++;
      expect(["a", "a novo"]).toContain(ler("A.md"));
      expect(["b", "b novo"]).toContain(ler("B.md"));
      expect(versoes()).toHaveLength(1);
      // No meio do caminho uma nota nova também pode sair do caderno: a próxima cópia tira a que já tinha gravado.
      aplicarCopia(zipar({ "A.md": "a novo", "B.md": "b novo" }), destino);
      expect(visiveis().sort()).toEqual(["A.md", "B.md"]);
      expect([ler("A.md"), ler("B.md")]).toEqual(["a novo", "b novo"]);
    }
    expect(parou).toBeGreaterThanOrEqual(5); // zip do dia, anotação e cada arquivo
  });

  it("recusa zip cortado ou vazio e deixa a cópia como estava", () => {
    aplicarCopia(zipar({ "A.md": "a" }), destino);
    const inteiro = zipar({ "A.md": "a2", "B.md": "b" });
    expect(() => aplicarCopia(inteiro.slice(0, inteiro.length - 30), destino)).toThrow(/incompleto/);
    expect(() => aplicarCopia(zipSync({ "ipd-notes/": new Uint8Array() }), destino)).toThrow(/vazio/);
    expect(ler("A.md")).toBe("a");
    expect(versoes()).toHaveLength(1);
    expect(aplicarCopia(zipSync({ "ipd-notes/": new Uint8Array() }), path.join(base, "nova")).arquivos).toBe(0); // caderno novo
  });

  it("nota que só mudou maiúscula no nome não some", () => {
    aplicarCopia(zipar({ "ideia.md": "i", "outra.md": "o" }), destino);
    aplicarCopia(zipar({ "Ideia.md": "i", "Outra.md": "o2" }), destino);
    expect(visiveis().sort()).toEqual(["Ideia.md", "Outra.md"]);
    expect([ler("Ideia.md"), ler("Outra.md")]).toEqual(["i", "o2"]);
  });

  it("limpa as sobras das versões antigas sem perder versão nem nota", () => {
    const velho = Date.now() - 3 * 60 * 60 * 1000;
    const novo = `${destino}.novo-${velho}`;
    const antigo = `${destino}.antigo-${velho}`;
    const emAndamento = `${destino}.novo-${Date.now()}`;
    const alheia = `${destino}.novo-projeto`;
    for (const p of [novo, antigo, emAndamento, alheia]) fs.mkdirSync(p);
    fs.writeFileSync(path.join(novo, "A.md"), "a");
    guardar(novo, "2026-12-01", zipar({ "A.md": "a1" }));
    fs.writeFileSync(path.join(antigo, "A.md"), "a");
    fs.writeFileSync(path.join(antigo, "So aqui.md"), "única");
    aplicarCopia(zipar({ "A.md": "a" }), destino);
    expect(fs.readdirSync(base).sort()).toEqual([destino, emAndamento, alheia].map((p) => path.basename(p)).sort());
    expect(versoes()).toContain("2026-12-01.zip");
    const sobra = versoes().find((n) => n === `sobra-antigo-${velho}.zip`)!;
    const dentro = unzipSync(new Uint8Array(fs.readFileSync(path.join(destino, ".versoes", sobra))));
    expect(Object.keys(dentro)).toEqual(["ipd-notes/So aqui.md"]);
    expect(semProvisorio()).toBe(true);
  });

  it("limpa gravação provisória esquecida", () => {
    aplicarCopia(zipar({ "A.md": "a" }), destino);
    const p = path.join(destino, ".versoes", ".parcial-1-1-0");
    fs.writeFileSync(p, "metade");
    fs.utimesSync(p, new Date(2020, 0, 1), new Date(2020, 0, 1));
    aplicarCopia(zipar({ "A.md": "a" }), destino);
    expect(semProvisorio()).toBe(true);
  });
});

describe("mudança da pasta em Documentos para a pasta pessoal", () => {
  it("o padrão fica fora de Documentos e a pasta escolhida continua valendo", () => {
    vi.stubEnv("IPD_NOTES_COPIA_DIR", "");
    expect(pastaDaCopia("/casa")).toBe(path.join("/casa", NOME));
    expect(pastaAnterior("/casa")).toBe(path.join("/casa", "Documents", NOME));
    vi.stubEnv("IPD_NOTES_COPIA_DIR", "~/outro lugar");
    expect(pastaDaCopia("/casa")).toBe(path.resolve("/casa/outro lugar"));
    expect(pastaAnterior("/casa")).toBeNull();
  });

  it("junta as versões espalhadas pelas pastas numeradas e não mexe em nada na antiga", async () => {
    const docs = path.join(base, "Documents");
    const antiga = path.join(docs, NOME);
    guardar(antiga, "2026-12-11", zipar({ "A.md": "11" }));
    fs.writeFileSync(path.join(antiga, "A.md"), "11");
    guardar(`${antiga} 7`, "2026-12-09", zipar({ "A.md": "9" }));
    guardar(`${antiga} 7`, "2026-12-11", enc("cortado"), new Date(2030, 0, 1)); // mais novo, mas estragado: usa o outro
    guardar(`${antiga}.novo-1765000000000`, "2026-12-08", zipar({ "A.md": "8" }));
    guardar(path.join(docs, `${NOME} do projeto`), "2026-12-07", zipar({ "A.md": "7" }));
    fs.mkdirSync(`${antiga} 8`);
    const foto = () => (fs.readdirSync(docs, { recursive: true }) as string[]).sort().map((r) => [r, fs.statSync(path.join(docs, r)).mtimeMs]);
    const antes = foto();
    aplicarCopia(zipar({ "A.md": "hoje" }), destino);
    expect(await trazerVersoes(antiga, destino)).toEqual({ trazidas: 3, faltaram: 0 });
    expect(versoes().slice(0, 3)).toEqual(["2026-12-08.zip", "2026-12-09.zip", "2026-12-11.zip"]);
    const d11 = unzipSync(new Uint8Array(fs.readFileSync(path.join(destino, ".versoes", "2026-12-11.zip"))));
    expect(new TextDecoder().decode(d11["ipd-notes/A.md"])).toBe("11");
    expect(foto()).toEqual(antes);
    expect(await trazerVersoes(antiga, destino)).toEqual({ trazidas: 0, faltaram: 0 }); // repetir não faz nada
    expect(aplicarCopia(zipar({ "A.md": "hoje" }), destino)).toMatchObject({ gravados: 0, versaoNova: false });
  });

  it("respeita o limite de versões, avisa o que faltou e não olha Documentos à toa", async () => {
    const antiga = path.join(base, "Documents", NOME);
    const olhar = vi.spyOn(fs, "readdirSync");
    expect(await trazerVersoes(antiga, destino)).toEqual({ trazidas: 0, faltaram: 0 });
    expect(olhar).not.toHaveBeenCalled();
    for (const d of ["01", "02", "03"]) guardar(antiga, `2026-12-${d}`, d === "03" ? enc("cortado") : zipar({ "A.md": d }));
    expect(await trazerVersoes(antiga, destino, 2)).toEqual({ trazidas: 1, faltaram: 1 });
    expect(versoes()).toEqual(["2026-12-02.zip"]);
  });
});
