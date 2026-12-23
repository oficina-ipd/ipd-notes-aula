import { describe, expect, it } from "vitest";
import { VALIDADES_EM_DIAS, donoDaChave, expiraEm, hashDaChave, novaChave, type DepsDaChave } from "@/online/chaves";

const AGORA = Date.parse("2026-12-13T12:00:00Z");

function cenario(linha: Partial<{ revogada_em: string | null; expira_em: string | null }> = {}, email: string | null = "ana@exemplo.com") {
  const { chave, hash } = novaChave();
  const usadas: string[] = [];
  const deps: DepsDaChave = {
    buscar: async (h) => (h === hash ? { id: "k1", dono: "u1", revogada_em: null, expira_em: null, ...linha } : null),
    emailDoDono: async () => email,
    marcarUso: (id) => usadas.push(id),
    permitido: (e) => !!e && ["ana@exemplo.com"].includes(e.toLowerCase()),
    agora: () => AGORA,
  };
  return { chave, deps, usadas };
}

describe("chave pessoal", () => {
  it("guarda só o hash e mostra um prefixo curto", () => {
    const { chave, hash, prefixo } = novaChave();
    expect(chave).toMatch(/^ipdn_[A-Za-z0-9_-]{43}$/);
    expect(hash).toBe(hashDaChave(chave));
    expect(hash).not.toContain(chave);
    expect(prefixo).toBe(chave.slice(0, 9));
  });

  it("vale para o dono que está na lista e marca o uso", async () => {
    const { chave, deps, usadas } = cenario();
    expect(await donoDaChave(chave, deps)).toBe("u1");
    expect(usadas).toEqual(["k1"]);
  });

  it("recusa formato estranho sem consultar o banco", async () => {
    const { deps } = cenario();
    let consultou = false;
    deps.buscar = async () => ((consultou = true), null);
    expect(await donoDaChave("ipdn_curta", deps)).toBeNull();
    expect(await donoDaChave("Bearer ipdn_x", deps)).toBeNull();
    expect(consultou).toBe(false);
  });

  it("recusa chave desconhecida ou revogada", async () => {
    const { deps } = cenario({ revogada_em: "2026-12-01T00:00:00Z" });
    expect(await donoDaChave(novaChave().chave, deps)).toBeNull();
    const revogada = cenario({ revogada_em: "2026-12-01T00:00:00Z" });
    expect(await donoDaChave(revogada.chave, revogada.deps)).toBeNull();
    expect(revogada.usadas).toEqual([]);
  });

  it("recusa chave vencida e aceita antes de vencer", async () => {
    const vencida = cenario({ expira_em: "2026-12-13T11:59:59Z" });
    expect(await donoDaChave(vencida.chave, vencida.deps)).toBeNull();
    const noLimite = cenario({ expira_em: new Date(AGORA).toISOString() });
    expect(await donoDaChave(noLimite.chave, noLimite.deps)).toBeNull();
    const valendo = cenario({ expira_em: "2026-12-14T00:00:00Z" });
    expect(await donoDaChave(valendo.chave, valendo.deps)).toBe("u1");
    const ilegivel = cenario({ expira_em: "amanhã" });
    expect(await donoDaChave(ilegivel.chave, ilegivel.deps)).toBeNull();
  });

  it("para de valer quando o e-mail do dono sai de IPD_NOTES_EMAILS", async () => {
    const fora = cenario({}, "saiu@exemplo.com");
    expect(await donoDaChave(fora.chave, fora.deps)).toBeNull();
    expect(fora.usadas).toEqual([]);
    const semEmail = cenario({}, null);
    expect(await donoDaChave(semEmail.chave, semEmail.deps)).toBeNull();
    const maiusculas = cenario({}, "ANA@exemplo.com");
    expect(await donoDaChave(maiusculas.chave, maiusculas.deps)).toBe("u1");
  });

  it("validade em dias vira data; sem validade fica nula", () => {
    expect(VALIDADES_EM_DIAS).toEqual([7, 30, 90, 365]);
    expect(expiraEm(null, AGORA)).toBeNull();
    expect(expiraEm(undefined, AGORA)).toBeNull();
    expect(expiraEm(7, AGORA)).toBe("2026-12-20T12:00:00.000Z");
  });
});
