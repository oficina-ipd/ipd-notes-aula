import { beforeEach, describe, expect, it, vi } from "vitest";

// Banco e Storage de mentira, em memória: o suficiente para seguir o caminho dos recortes.
const fake = vi.hoisted(() => {
  type Linha = Record<string, unknown>;
  const estado = {
    recortes: [] as Linha[],
    reunioes: [] as Linha[],
    objetos: new Map<string, Uint8Array>(),
    selects: [] as string[],
    assinados: [] as string[],
    removidos: [] as string[],
  };
  let n = 0;

  function projetar(linha: Linha, campos: string, tabela: string): Linha {
    const saida: Linha = {};
    const juncao = /(\w+)\(([^)]*)\)/g;
    for (const m of campos.matchAll(juncao)) {
      const outra = m[1] === "reunioes" ? estado.reunioes.find((r) => r.id === linha.reuniao_id) : undefined;
      saida[m[1]] = outra ? Object.fromEntries(m[2].split(",").map((c) => [c.trim(), outra[c.trim()]])) : null;
    }
    for (const c of campos.replace(juncao, "").split(",").map((x) => x.trim()).filter(Boolean)) {
      if (c === "*") Object.assign(saida, linha);
      else saida[c] = linha[c];
    }
    void tabela;
    return saida;
  }

  function consulta(tabela: string) {
    const lista = () => (tabela === "recortes" ? estado.recortes : estado.reunioes);
    const filtros: Array<(l: Linha) => boolean> = [];
    let op: "select" | "insert" | "update" | "delete" = "select";
    let campos = "*";
    let carga: Linha = {};
    const rodar = async (modo: "um" | "talvez" | "varios") => {
      if (op === "insert") {
        const linha = { token: (++n).toString(16).padStart(32, "a"), criado_em: new Date().toISOString(), trecho_pronto_em: null, ...carga };
        estado.recortes.push(linha);
        return { data: projetar(linha, campos, tabela), error: null };
      }
      const achadas = lista().filter((l) => filtros.every((f) => f(l)));
      if (op === "delete") {
        for (const l of achadas) lista().splice(lista().indexOf(l), 1);
        return { data: null, error: null };
      }
      if (op === "update") for (const l of achadas) Object.assign(l, carga);
      if (op === "select") estado.selects.push(campos);
      const dados = achadas.map((l) => projetar(l, campos, tabela));
      if (modo === "varios") return { data: dados, error: null };
      return { data: dados[0] ?? null, error: null };
    };
    const b = {
      select(c: string) {
        campos = c;
        return b;
      },
      insert(c: Linha) {
        op = "insert";
        carga = c;
        return b;
      },
      update(c: Linha) {
        op = "update";
        carga = c;
        return b;
      },
      delete() {
        op = "delete";
        return b;
      },
      eq(k: string, v: unknown) {
        filtros.push((l) => l[k] === v);
        return b;
      },
      not(k: string) {
        filtros.push((l) => l[k] != null);
        return b;
      },
      is(k: string) {
        filtros.push((l) => l[k] == null);
        return b;
      },
      gt(k: string, v: string) {
        filtros.push((l) => l[k] != null && String(l[k]) > v);
        return b;
      },
      lt(k: string, v: string) {
        filtros.push((l) => l[k] != null && String(l[k]) < v);
        return b;
      },
      order: () => b,
      limit: () => b,
      single: () => rodar("um"),
      maybeSingle: () => rodar("talvez"),
      then: (ok: (v: unknown) => unknown, falha?: (e: unknown) => unknown) => rodar("varios").then(ok, falha),
    };
    return b;
  }

  const gravacoes = {
    createSignedUrl: async (caminho: string) => {
      estado.assinados.push(caminho);
      return estado.objetos.has(caminho) ? { data: { signedUrl: `https://storage.exemplo/assinado/${caminho}?t=x` }, error: null } : { data: null, error: { message: "Object not found" } };
    },
    createSignedUploadUrl: async (caminho: string) => ({ data: { signedUrl: `https://storage.exemplo/envio/${caminho}?t=y`, token: "t", path: caminho }, error: null }),
    info: async (caminho: string) => {
      const o = estado.objetos.get(caminho);
      return o ? { data: { size: o.length }, error: null } : { data: null, error: { message: "Object not found" } };
    },
    download: async (caminho: string) => {
      const o = estado.objetos.get(caminho);
      return o ? { data: new Blob([o as BlobPart]), error: null } : { data: null, error: { message: "Object not found" } };
    },
    remove: async (caminhos: string[]) => {
      for (const c of caminhos) {
        estado.removidos.push(c);
        estado.objetos.delete(c);
      }
      return { data: [], error: null };
    },
  };

  return { estado, consulta, gravacoes, zerar: () => {
    estado.recortes.length = 0;
    estado.reunioes.length = 0;
    estado.objetos.clear();
    estado.selects.length = 0;
    estado.assinados.length = 0;
    estado.removidos.length = 0;
  } };
});

vi.mock("@/reunioes/reunioes", () => ({
  banco: () => ({ from: (t: string) => fake.consulta(t) }),
  gravacoes: () => fake.gravacoes,
  falhou: (erro: { message: string } | null, contexto: string) => {
    if (erro) throw new Error(`${contexto}: ${erro.message}`);
  },
  obterReuniao: async (dono: string, id: string) => {
    const r = fake.estado.reunioes.find((x) => x.dono === dono && x.id === id);
    if (!r) throw Object.assign(new Error("Reunião não encontrada."), { status: 404 });
    return r;
  },
}));
vi.mock("@/reunioes/config", () => ({ cfg: { urlPublica: "https://notas.exemplo", recorteSegundos: 15 } }));

import { NaoEncontrada } from "@/core/erros";
import { cancelarRecorte, confirmarTrecho, criarRecorte, listarRecortes, obterRecorte } from "@/reunioes/recortes";
import { trechoEhDoRecorte } from "@/reunioes/util";
import { lerWav, misturarEmMono, montarWav } from "@/reunioes/wav";

const DONO = "11111111-1111-4111-8111-111111111111";
const OUTRO = "22222222-2222-4222-8222-222222222222";
const REUNIAO = "33333333-3333-4333-8333-333333333333";
const GRAVACAO = `${DONO}/${REUNIAO}/gravacao-inteira.m4a`;

const wavDe = (segundos: number, taxa = 16000) => montarWav(new Float32Array(Math.round(segundos * taxa)).fill(0.1), taxa);
const dia = 86400 * 1000;

beforeEach(() => {
  fake.zerar();
  fake.estado.reunioes.push({
    id: REUNIAO,
    dono: DONO,
    titulo: "Conversa de teste",
    data: "2026-12-10",
    duracao_seg: 3600,
    audio_path: GRAVACAO,
    audio_apagado_em: null,
    audio_mime: "video/mp4",
    falas: [{ inicio: 95, fim: 110, falante: "Pessoa 1", texto: "Uma frase inventada para o teste." }],
  });
  fake.estado.objetos.set(GRAVACAO, new Uint8Array(1000));
});

/** Cria o recorte, manda o WAV do trecho e confirma, como o navegador do dono faz. */
async function recortePronto() {
  const criado = await criarRecorte(DONO, REUNIAO, 100, { base: "https://outro.exemplo" });
  fake.estado.objetos.set(criado.envio.path, wavDe(criado.fim - criado.inicio));
  await confirmarTrecho(DONO, REUNIAO, criado.token);
  return criado;
}

describe("criar recorte", () => {
  it("guarda o trecho na pasta do dono e da reunião, com prazo de 30 dias", async () => {
    const antes = Date.now();
    const criado = await criarRecorte(DONO, REUNIAO, 100);
    expect(criado).toMatchObject({ inicio: 85, fim: 115, com_audio: false, link: `https://notas.exemplo/c/${criado.token}` });
    expect(trechoEhDoRecorte(criado.envio.path, DONO, REUNIAO)).toBe(true);
    expect(criado.envio.path).not.toBe(GRAVACAO);
    const vence = new Date(criado.expira_em).getTime();
    expect(vence).toBeGreaterThanOrEqual(antes + 30 * dia - 1000);
    expect(vence).toBeLessThanOrEqual(Date.now() + 30 * dia + 1000);
    expect(fake.estado.recortes[0]).toMatchObject({ dono: DONO, reuniao_id: REUNIAO, trecho_path: criado.envio.path });
  });

  it("aceita outro prazo dentro do limite e recusa recorte longo demais ou prazo fora do limite", async () => {
    const curto = await criarRecorte(DONO, REUNIAO, 100, { dias: 7 });
    expect(new Date(curto.expira_em).getTime()).toBeLessThan(Date.now() + 8 * dia);
    await expect(criarRecorte(DONO, REUNIAO, 100, { antes: 40, depois: 40 })).rejects.toThrow("no máximo 60 segundos");
    await expect(criarRecorte(DONO, REUNIAO, 100, { dias: 365 })).rejects.toThrow("1 a 90 dias");
    await expect(criarRecorte(DONO, REUNIAO, 100, { dias: 0 })).rejects.toThrow("1 a 90 dias");
  });
});

describe("página pública do recorte", () => {
  it("nunca recebe o caminho nem o link da gravação inteira", async () => {
    const criado = await recortePronto();
    const publico = await obterRecorte(criado.token);
    expect(publico.audio).toBe(`https://storage.exemplo/assinado/${criado.envio.path}?t=x`);
    expect(publico).toMatchObject({ titulo: "Conversa de teste", inicio: 85, fim: 115, texto: "Pessoa 1: Uma frase inventada para o teste." });
    const json = JSON.stringify(publico);
    expect(json).not.toContain(GRAVACAO);
    expect(json).not.toContain("gravacao-inteira");
    expect(fake.estado.assinados).not.toContain(GRAVACAO);
    expect(fake.estado.selects.every((s) => !s.includes("audio_path"))).toBe(true);
  });

  it("antes de o áudio do trecho ser conferido, mostra só o texto", async () => {
    const criado = await criarRecorte(DONO, REUNIAO, 100);
    fake.estado.objetos.set(criado.envio.path, wavDe(30));
    const publico = await obterRecorte(criado.token);
    expect(publico.audio).toBeNull();
    expect(fake.estado.assinados).toEqual([]);
  });

  it("recorte antigo, sem arquivo do trecho, mostra título e frase sem áudio e sem cair na gravação inteira", async () => {
    fake.estado.recortes.push({
      token: "b".repeat(32), dono: DONO, reuniao_id: REUNIAO, momento: 100, inicio: 85, fim: 115,
      texto: "Pessoa 1: frase antiga", expira_em: new Date(Date.now() + dia).toISOString(), trecho_path: null, trecho_pronto_em: null,
    });
    const publico = await obterRecorte("b".repeat(32));
    expect(publico).toMatchObject({ titulo: "Conversa de teste", texto: "Pessoa 1: frase antiga", audio: null });
    expect(fake.estado.assinados).toEqual([]);
  });

  it("não assina arquivo fora da pasta de recortes, mesmo se a linha apontar para a gravação", async () => {
    for (const caminho of [GRAVACAO, `${DONO}/${REUNIAO}/recortes/../gravacao-inteira.m4a`, `${OUTRO}/${REUNIAO}/recortes/44444444-4444-4444-8444-444444444444.wav`]) {
      fake.estado.recortes.length = 0;
      fake.estado.recortes.push({
        token: "c".repeat(32), dono: DONO, reuniao_id: REUNIAO, momento: 100, inicio: 85, fim: 115, texto: null,
        expira_em: new Date(Date.now() + dia).toISOString(), trecho_path: caminho, trecho_pronto_em: new Date().toISOString(),
      });
      expect((await obterRecorte("c".repeat(32))).audio).toBeNull();
    }
    expect(fake.estado.assinados).toEqual([]);
  });

  it("recorte vencido ou sem prazo não abre", async () => {
    const criado = await recortePronto();
    fake.estado.recortes[0].expira_em = new Date(Date.now() - 1000).toISOString();
    await expect(obterRecorte(criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
    fake.estado.recortes[0].expira_em = null;
    await expect(obterRecorte(criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
    await expect(confirmarTrecho(DONO, REUNIAO, criado.token)).rejects.toThrow("venceu");
  });

  it("token malformado e recorte sem dono não abrem", async () => {
    await expect(obterRecorte("../../x")).rejects.toBeInstanceOf(NaoEncontrada);
    fake.estado.recortes.push({ token: "d".repeat(32), dono: null, reuniao_id: REUNIAO, momento: 1, inicio: 0, fim: 2, texto: null, expira_em: new Date(Date.now() + dia).toISOString() });
    await expect(obterRecorte("d".repeat(32))).rejects.toBeInstanceOf(NaoEncontrada);
  });
});

describe("conferência do áudio do trecho", () => {
  it("recusa arquivo que falta, que não é WAV ou que é mais longo que o recorte, e apaga o que veio errado", async () => {
    const criado = await criarRecorte(DONO, REUNIAO, 100);
    await expect(confirmarTrecho(DONO, REUNIAO, criado.token)).rejects.toThrow("não chegou");

    fake.estado.objetos.set(criado.envio.path, new TextEncoder().encode("isto não é um wav, é texto qualquer com tamanho suficiente"));
    await expect(confirmarTrecho(DONO, REUNIAO, criado.token)).rejects.toThrow("formato certo");
    expect(fake.estado.objetos.has(criado.envio.path)).toBe(false);

    fake.estado.objetos.set(criado.envio.path, wavDe(45, 8000));
    await expect(confirmarTrecho(DONO, REUNIAO, criado.token)).rejects.toThrow("formato certo");
    expect(fake.estado.objetos.has(criado.envio.path)).toBe(false);
    expect(fake.estado.recortes[0].trecho_pronto_em).toBeNull();
  });

  it("outro dono não confirma o recorte de ninguém", async () => {
    const criado = await criarRecorte(DONO, REUNIAO, 100);
    fake.estado.objetos.set(criado.envio.path, wavDe(30));
    await expect(confirmarTrecho(OUTRO, REUNIAO, criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
    expect(fake.estado.recortes[0].trecho_pronto_em).toBeNull();
  });
});

describe("cancelar link", () => {
  it("outro dono não cancela: a linha e o áudio do trecho continuam", async () => {
    const criado = await recortePronto();
    await expect(cancelarRecorte(OUTRO, REUNIAO, criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
    await expect(cancelarRecorte(OUTRO, "44444444-4444-4444-8444-444444444444", criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
    expect(fake.estado.recortes).toHaveLength(1);
    expect(fake.estado.objetos.has(criado.envio.path)).toBe(true);
    expect((await obterRecorte(criado.token)).audio).not.toBeNull();
  });

  it("o dono cancela: o link para na hora e o áudio do trecho é apagado", async () => {
    const criado = await recortePronto();
    expect(await cancelarRecorte(DONO, REUNIAO, criado.token)).toEqual({ cancelado: criado.token });
    expect(fake.estado.recortes).toHaveLength(0);
    expect(fake.estado.objetos.has(criado.envio.path)).toBe(false);
    expect(fake.estado.removidos).toEqual([criado.envio.path]);
    expect(fake.estado.objetos.has(GRAVACAO)).toBe(true);
    await expect(obterRecorte(criado.token)).rejects.toBeInstanceOf(NaoEncontrada);
  });

  it("a lista do dono só mostra os links dele que ainda valem", async () => {
    const valendo = await recortePronto();
    const vencido = await criarRecorte(DONO, REUNIAO, 200);
    fake.estado.recortes.find((l) => l.token === vencido.token)!.expira_em = new Date(Date.now() - 1000).toISOString();
    const { recortes } = await listarRecortes(DONO, REUNIAO);
    expect(recortes.map((r) => r.token)).toEqual([valendo.token]);
    expect(recortes[0].com_audio).toBe(true);
    expect((await listarRecortes(OUTRO, REUNIAO)).recortes).toEqual([]);
  });
});

describe("WAV do trecho", () => {
  it("monta e lê de volta um WAV mono de 16 bits", () => {
    const wav = montarWav(new Float32Array([0, 0.5, -0.5, 1, -1, 2]), 16000);
    expect(wav.length).toBe(44 + 12);
    expect(lerWav(wav)).toMatchObject({ formato: 1, canais: 1, taxa: 16000, bits: 16, bytesDeAudio: 12 });
    expect(lerWav(wavDe(30))?.segundos).toBeCloseTo(30, 3);
    expect(lerWav(new Uint8Array(10))).toBeNull();
    expect(lerWav(new TextEncoder().encode("RIFF....WAVEfmt ".padEnd(60, "x")))).toBeNull();
  });

  it("junta os canais num só pela média", () => {
    expect(Array.from(misturarEmMono([new Float32Array([1, 0]), new Float32Array([0, 1])]))).toEqual([0.5, 0.5]);
    const um = new Float32Array([0.25]);
    const mono = misturarEmMono([um]);
    expect(Array.from(mono)).toEqual([0.25]);
    expect(mono).not.toBe(um);
  });

  it("só aceita o caminho <dono>/<reunião>/recortes/<uuid>.wav", () => {
    const ok = `${DONO}/${REUNIAO}/recortes/44444444-4444-4444-8444-444444444444.wav`;
    expect(trechoEhDoRecorte(ok, DONO, REUNIAO)).toBe(true);
    expect(trechoEhDoRecorte(ok, OUTRO, REUNIAO)).toBe(false);
    expect(trechoEhDoRecorte(GRAVACAO, DONO, REUNIAO)).toBe(false);
    expect(trechoEhDoRecorte(`${DONO}/${REUNIAO}/recortes/../x.wav`, DONO, REUNIAO)).toBe(false);
    expect(trechoEhDoRecorte(`${DONO}/${REUNIAO}/recortes/44444444-4444-4444-8444-444444444444.wav/x`, DONO, REUNIAO)).toBe(false);
    expect(trechoEhDoRecorte(null, DONO, REUNIAO)).toBe(false);
  });
});
