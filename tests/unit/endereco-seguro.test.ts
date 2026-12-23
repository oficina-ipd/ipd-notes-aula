import { describe, expect, it } from "vitest";
import { ArmazemRemoto, enderecoSeguro } from "@/online/armazem-remoto";

describe("endereço do site para a chave pessoal", () => {
  it("aceita https e tira a barra do fim", () => {
    expect(enderecoSeguro("https://notas.exemplo.com/")).toBe("https://notas.exemplo.com");
    expect(enderecoSeguro("  https://notas.exemplo.com  ")).toBe("https://notas.exemplo.com");
  });

  it("aceita http só no próprio computador", () => {
    expect(enderecoSeguro("http://127.0.0.1:3210")).toBe("http://127.0.0.1:3210");
    expect(enderecoSeguro("http://localhost:3210/")).toBe("http://localhost:3210");
    expect(enderecoSeguro("http://[::1]:3210")).toBe("http://[::1]:3210");
  });

  it("recusa http de fora, outros esquemas e lixo", () => {
    expect(() => enderecoSeguro("http://notas.exemplo.com")).toThrow(/https/);
    expect(() => enderecoSeguro("http://localhost.exemplo.com")).toThrow(/https/);
    expect(() => enderecoSeguro("ftp://notas.exemplo.com")).toThrow(/https/);
    expect(() => enderecoSeguro("notas.exemplo.com")).toThrow(/https/);
    expect(() => enderecoSeguro("")).toThrow(/https/);
  });

  it("o armazém remoto não aceita http de fora", () => {
    expect(() => new ArmazemRemoto("http://notas.exemplo.com", "ipdn_x")).toThrow(/https/);
    expect(() => new ArmazemRemoto("https://notas.exemplo.com", "ipdn_x")).not.toThrow();
  });
});
