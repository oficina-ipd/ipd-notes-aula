import fs from "node:fs";
import path from "node:path";
import { describe, expect, it, vi } from "vitest";
import { aberturaPeloLinkDoEmail } from "../../src/online/link-do-email";
import { concluirPrimeiroAcesso, pedirLinkDePrimeiroAcesso, pedirTrocaDeSenha, type DepsDoPrimeiroAcesso } from "../../src/online/primeiro-acesso";
import { MuitasTentativas, conferirTentativas, contadorEmMemoria } from "../../src/online/tentativas";

const EMAIL = "dona@exemplo.com";
const SENHA = "senha-bem-longa";

function deps(parcial: Partial<DepsDoPrimeiroAcesso> = {}): DepsDoPrimeiroAcesso {
  return {
    online: () => true,
    permitido: (email) => email === EMAIL,
    limitar: vi.fn(async () => {}),
    depois: (tarefa) => void tarefa(),
    enviarLink: vi.fn(async () => {}),
    enviarRecuperacao: vi.fn(async () => {}),
    conferirCodigo: vi.fn(async () => ({ ok: false as const })),
    definirSenhaConfirmada: vi.fn(async () => {}),
    ...parcial,
  };
}

describe("primeiro acesso só depois da prova do e-mail", () => {
  it("não grava senha quando o código não confere", async () => {
    const d = deps();
    await expect(concluirPrimeiroAcesso({ email: EMAIL, senha: SENHA, codigo: "123456" }, d)).rejects.toThrow(/não confere/);
    expect(d.conferirCodigo).toHaveBeenCalledWith(EMAIL, "123456");
    expect(d.definirSenhaConfirmada).not.toHaveBeenCalled();
  });

  it("não consulta o código se o e-mail está fora da lista", async () => {
    const d = deps();
    await expect(concluirPrimeiroAcesso({ email: "outro@exemplo.com", senha: SENHA, codigo: "123456" }, d)).rejects.toThrow(/código não confere/);
    expect(d.conferirCodigo).not.toHaveBeenCalled();
    expect(d.definirSenhaConfirmada).not.toHaveBeenCalled();
  });

  it("não consulta o código se ele veio vazio", async () => {
    const d = deps();
    await expect(concluirPrimeiroAcesso({ email: EMAIL, senha: SENHA, codigo: "   " }, d)).rejects.toThrow(/código/);
    expect(d.conferirCodigo).not.toHaveBeenCalled();
    expect(d.definirSenhaConfirmada).not.toHaveBeenCalled();
  });

  it("grava a senha só depois que a prova volta certa", async () => {
    let senhaGravada = false;
    const d = deps({
      conferirCodigo: vi.fn(async () => {
        expect(senhaGravada).toBe(false);
        return { ok: true as const, userId: "usuario-1" };
      }),
      definirSenhaConfirmada: vi.fn(async () => {
        senhaGravada = true;
      }),
    });
    await expect(concluirPrimeiroAcesso({ email: EMAIL, senha: SENHA, codigo: "654321" }, d)).resolves.toEqual({ ok: true });
    expect(d.definirSenhaConfirmada).toHaveBeenCalledWith("usuario-1", SENHA);
  });

  it("não manda link para e-mail de fora da lista, responde igual e não devolve segredo", async () => {
    const d = deps();
    await expect(pedirLinkDePrimeiroAcesso("outro@exemplo.com", d)).resolves.toEqual({ ok: true });
    expect(d.enviarLink).not.toHaveBeenCalled();
    const resposta = await pedirLinkDePrimeiroAcesso(EMAIL, d);
    expect(resposta).toEqual({ ok: true });
    expect(Object.keys(resposta)).toEqual(["ok"]);
    expect(d.enviarLink).toHaveBeenCalledTimes(1);
  });

  it("conta a tentativa antes de olhar a lista, para qualquer e-mail", async () => {
    const d = deps();
    await pedirLinkDePrimeiroAcesso("outro@exemplo.com", d);
    await pedirTrocaDeSenha("outro@exemplo.com", d);
    await expect(concluirPrimeiroAcesso({ email: "outro@exemplo.com", senha: SENHA, codigo: "123456" }, d)).rejects.toThrow(/não confere/);
    expect(d.limitar).toHaveBeenNthCalledWith(1, "codigo", "outro@exemplo.com");
    expect(d.limitar).toHaveBeenNthCalledWith(2, "senha", "outro@exemplo.com");
    expect(d.limitar).toHaveBeenNthCalledWith(3, "conta", "outro@exemplo.com");
  });

  it("passou do limite: recusa igual, sem consultar o código nem mandar e-mail", async () => {
    const contar = contadorEmMemoria(() => 0);
    const d = deps({ limitar: (acao, email) => conferirTentativas(acao, { email, ip: "203.0.113.9" }, contar, "segredo") });
    for (let i = 0; i < 5; i++) {
      await expect(concluirPrimeiroAcesso({ email: EMAIL, senha: SENHA, codigo: "000000" }, d)).rejects.toThrow(/não confere/);
    }
    await expect(concluirPrimeiroAcesso({ email: EMAIL, senha: SENHA, codigo: "000000" }, d)).rejects.toBeInstanceOf(MuitasTentativas);
    expect(d.conferirCodigo).toHaveBeenCalledTimes(5);
    for (let i = 0; i < 3; i++) await pedirLinkDePrimeiroAcesso(EMAIL, d);
    await expect(pedirLinkDePrimeiroAcesso(EMAIL, d)).rejects.toBeInstanceOf(MuitasTentativas);
    expect(d.enviarLink).toHaveBeenCalledTimes(3);
    // Fora da lista o limite chega igual: o 429 não revela quem tem acesso.
    for (let i = 0; i < 3; i++) await pedirLinkDePrimeiroAcesso("fora@exemplo.com", d);
    await expect(pedirLinkDePrimeiroAcesso("fora@exemplo.com", d)).rejects.toBeInstanceOf(MuitasTentativas);
  });

  it("o envio do e-mail fica para depois da resposta", async () => {
    const tarefas: Array<() => Promise<void>> = [];
    const d = deps({ depois: (t) => void tarefas.push(t) });
    await expect(pedirLinkDePrimeiroAcesso(EMAIL, d)).resolves.toEqual({ ok: true });
    await expect(pedirTrocaDeSenha(EMAIL, d)).resolves.toEqual({ ok: true });
    expect(d.enviarLink).not.toHaveBeenCalled();
    expect(d.enviarRecuperacao).not.toHaveBeenCalled();
    for (const t of tarefas) await t();
    expect(d.enviarLink).toHaveBeenCalledWith(EMAIL);
    expect(d.enviarRecuperacao).toHaveBeenCalledWith(EMAIL);
    await pedirTrocaDeSenha("fora@exemplo.com", d);
    expect(tarefas).toHaveLength(2);
  });

  it("senha curta tem a mesma resposta para e-mail da lista ou de fora", async () => {
    const d = deps();
    for (const email of [EMAIL, "fora@exemplo.com"]) {
      await expect(concluirPrimeiroAcesso({ email, senha: "curta", codigo: "123456" }, d)).rejects.toThrow(/pelo menos 10/);
    }
    expect(d.limitar).not.toHaveBeenCalled();
  });

  it("reconhece a volta do link do e-mail", () => {
    expect(aberturaPeloLinkDoEmail("#access_token=abc&type=invite")).toBe(true);
    expect(aberturaPeloLinkDoEmail("#type=magiclink")).toBe(true);
    expect(aberturaPeloLinkDoEmail("#type=recovery")).toBe(true);
    expect(aberturaPeloLinkDoEmail("#type=outro")).toBe(false);
    expect(aberturaPeloLinkDoEmail("")).toBe(false);
  });

  it("a rota pública não cria a conta com createUser", () => {
    const raiz = process.cwd();
    const rota = fs.readFileSync(path.join(raiz, "app/api/conta/route.ts"), "utf8");
    const depsDaRota = fs.readFileSync(path.join(raiz, "app/api/conta/deps.ts"), "utf8");
    expect(rota).toContain("concluirPrimeiroAcesso");
    expect(rota).not.toContain("createUser");
    expect(depsDaRota).not.toContain("createUser");
    expect(depsDaRota).not.toContain("generateLink");
    expect(depsDaRota).toContain("inviteUserByEmail");
    expect(depsDaRota).toContain("verifyOtp");
    expect(depsDaRota.indexOf("verifyOtp")).toBeLessThan(depsDaRota.indexOf("updateUserById"));
  });
});
