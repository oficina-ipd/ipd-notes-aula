import { describe, expect, it, vi } from "vitest";
import {
  AVISO_DE_TENTATIVAS,
  LIMITES,
  MuitasTentativas,
  chaveDaTentativa,
  comTempoMinimo,
  conferirTentativas,
  contadorComReserva,
  contadorEmMemoria,
  ipDoPedido,
} from "@/online/tentativas";

describe("limite de tentativas da conta", () => {
  it("guarda só um hash: nem e-mail nem IP aparecem", () => {
    const k = chaveDaTentativa("conta", "email", "Dona@Exemplo.com", "segredo");
    expect(k).toMatch(/^[a-f0-9]{64}$/);
    expect(k).toBe(chaveDaTentativa("conta", "email", " dona@exemplo.com ", "segredo"));
    expect(k).not.toBe(chaveDaTentativa("codigo", "email", "dona@exemplo.com", "segredo"));
    expect(k).not.toBe(chaveDaTentativa("conta", "email", "dona@exemplo.com", "outro-segredo"));
    expect(chaveDaTentativa("conta", "ip", "203.0.113.9", "")).toMatch(/^[a-f0-9]{64}$/);
  });

  it("lê o IP do cabeçalho da hospedagem", () => {
    expect(ipDoPedido(new Request("http://x", { headers: { "x-real-ip": "203.0.113.9" } }))).toBe("203.0.113.9");
    expect(ipDoPedido(new Request("http://x", { headers: { "x-forwarded-for": "198.51.100.1, 10.0.0.1" } }))).toBe("198.51.100.1");
    expect(ipDoPedido(new Request("http://x"))).toBe("sem-ip");
  });

  it("recusa por e-mail e, com e-mails trocados, por IP", async () => {
    const contar = contadorEmMemoria(() => 0);
    const { porEmail } = LIMITES.codigo;
    for (let i = 0; i < porEmail; i++) await conferirTentativas("codigo", { email: "a@x.com", ip: "1.1.1.1" }, contar, "s");
    await expect(conferirTentativas("codigo", { email: "a@x.com", ip: "2.2.2.2" }, contar, "s")).rejects.toBeInstanceOf(MuitasTentativas);
    // Outro tipo de pedido tem conta separada.
    await expect(conferirTentativas("senha", { email: "a@x.com", ip: "3.3.3.3" }, contar, "s")).resolves.toBeUndefined();
    for (let i = 0; i < LIMITES.conta.porIp; i++) await conferirTentativas("conta", { email: `p${i}@x.com`, ip: "9.9.9.9" }, contar, "s");
    const erro = await conferirTentativas("conta", { email: "nova@x.com", ip: "9.9.9.9" }, contar, "s").catch((e) => e);
    expect(erro).toBeInstanceOf(MuitasTentativas);
    expect((erro as MuitasTentativas).status).toBe(429);
    expect((erro as Error).message).toBe(AVISO_DE_TENTATIVAS);
  });

  it("a janela vira e a conta recomeça", async () => {
    let agora = 0;
    const contar = contadorEmMemoria(() => agora);
    expect(await contar("k", 900)).toBe(1);
    expect(await contar("k", 900)).toBe(2);
    agora = 900_000;
    expect(await contar("k", 900)).toBe(1);
  });

  it("sem banco, conta na memória em vez de travar o login", async () => {
    const erro = vi.spyOn(console, "error").mockImplementation(() => {});
    const contar = contadorComReserva(async () => {
      throw new Error("function ipd_notes_conta_tentar does not exist");
    }, contadorEmMemoria(() => 0));
    expect(await contar("k", 900)).toBe(1);
    expect(await contar("k", 900)).toBe(2);
    expect(erro).toHaveBeenCalled();
    erro.mockRestore();
    const doBanco = contadorComReserva(async () => 7, contadorEmMemoria());
    expect(await doBanco("k", 900)).toBe(7);
  });

  it("tempo mínimo vale para resposta certa e para erro", async () => {
    let agora = 1000;
    const esperas: number[] = [];
    const esperar = async (ms: number) => void esperas.push(ms);
    await comTempoMinimo(1200, async () => ((agora += 200), "ok"), esperar, () => agora);
    await expect(comTempoMinimo(1200, async () => ((agora += 50), Promise.reject(new Error("não"))), esperar, () => agora)).rejects.toThrow("não");
    await comTempoMinimo(1200, async () => void (agora += 5000), esperar, () => agora);
    expect(esperas).toEqual([1000, 1150]);
  });
});
