import { describe, expect, it } from "vitest";
import { RECIBO_VALE_MS, assinarRecibo, lerRecibo } from "@/voz/recibo";

const ID = "5551722-f677-48a6-a1bb-0d3c8b0c1a2e";
const AGORA = 1_800_000_000_000;

describe("recibo da transcrição da fala", () => {
  it("quem gravou lê o próprio texto", () => {
    const r = assinarRecibo(ID, "online:ana", "segredo", AGORA);
    expect(r).not.toBe(ID);
    expect(lerRecibo(r, "online:ana", "segredo", AGORA + 1000)).toBe(ID);
  });

  it("outra pessoa com o mesmo recibo é recusada", () => {
    const r = assinarRecibo(ID, "online:ana", "segredo", AGORA);
    expect(() => lerRecibo(r, "online:bia", "segredo", AGORA)).toThrow(/inválida/);
  });

  it("o id cru da AssemblyAI não vale mais", () => {
    expect(() => lerRecibo(ID, "online:ana", "segredo", AGORA)).toThrow(/inválida/);
  });

  it("trocar o id ou a validade quebra a assinatura", () => {
    const [v, , exp, mac] = assinarRecibo(ID, "online:ana", "segredo", AGORA).split(".");
    expect(() => lerRecibo([v, "outro-id-12345678", exp, mac].join("."), "online:ana", "segredo", AGORA)).toThrow(/inválida/);
    const maisTarde = (AGORA + 10 * RECIBO_VALE_MS).toString(36);
    expect(() => lerRecibo([v, ID, maisTarde, mac].join("."), "online:ana", "segredo", AGORA)).toThrow(/inválida/);
  });

  it("outro segredo de servidor não aceita", () => {
    const r = assinarRecibo(ID, "online:ana", "segredo", AGORA);
    expect(() => lerRecibo(r, "online:ana", "outro", AGORA)).toThrow(/inválida/);
  });

  it("vence depois de meia hora", () => {
    const r = assinarRecibo(ID, "local", "", AGORA);
    expect(lerRecibo(r, "local", "", AGORA + RECIBO_VALE_MS - 1)).toBe(ID);
    expect(() => lerRecibo(r, "local", "", AGORA + RECIBO_VALE_MS + 1)).toThrow(/venceu/);
  });

  it("lixo e formatos estranhos são recusados", () => {
    for (const lixo of ["", "v1", "v1.a.b.c", `v2.${ID}.zz.abc`, `v1.${ID}.zz.${"a".repeat(43)}`, `v1.../etc.x.y`]) {
      expect(() => lerRecibo(lixo, "local", "", AGORA)).toThrow(/inválida/);
    }
    expect(() => assinarRecibo("../segredo", "local", "", AGORA)).toThrow();
  });
});
