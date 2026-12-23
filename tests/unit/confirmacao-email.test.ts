import { describe, expect, it } from "vitest";
import {
  ORIENTACAO_CONFIRMACAO_DESLIGADA,
  ORIENTACAO_CONFIRMACAO_ILEGIVEL,
  decidirConfirmacaoDeEmail,
  enderecoDasSettings,
} from "../../scripts/preparar-logica";

describe("o preparar exige confirmação de e-mail", () => {
  it("segue quando a configuração pública pede a confirmação", () => {
    expect(decidirConfirmacaoDeEmail({ mailer_autoconfirm: false }, undefined)).toEqual({ seguir: true });
    expect(decidirConfirmacaoDeEmail({ autoconfirm: false }, undefined)).toEqual({ seguir: true });
  });

  it("para, com orientação, quando a confirmação está desligada, mesmo se alguém afirmar o contrário", () => {
    const parado = decidirConfirmacaoDeEmail({ mailer_autoconfirm: true }, "sim");
    expect(parado.seguir).toBe(false);
    if (!parado.seguir) expect(parado.orientacao).toBe(ORIENTACAO_CONFIRMACAO_DESLIGADA);
  });

  it("aceita a confirmação explícita só quando a leitura pública não veio", () => {
    expect(decidirConfirmacaoDeEmail(null, "sim")).toEqual({ seguir: true });
    expect(decidirConfirmacaoDeEmail({}, "sim")).toEqual({ seguir: true });
    const parado = decidirConfirmacaoDeEmail(null, undefined);
    expect(parado.seguir).toBe(false);
    if (!parado.seguir) expect(parado.orientacao).toBe(ORIENTACAO_CONFIRMACAO_ILEGIVEL);
    expect(decidirConfirmacaoDeEmail({ mailer_autoconfirm: "nao" }, undefined).seguir).toBe(false);
  });

  it("monta o endereço público e recusa o que não é https", () => {
    expect(enderecoDasSettings("https://abcd.supabase.co/")).toBe("https://abcd.supabase.co/auth/v1/settings");
    expect(enderecoDasSettings("http://abcd.supabase.co")).toBeNull();
    expect(enderecoDasSettings("")).toBeNull();
  });
});
