import { describe, expect, it } from "vitest";
import { marcaDoDia, textoDoDia } from "@/diario/coletar";

describe("texto do diário", () => {
  it("agrupa por projeto e não repete a marca", () => {
    const texto = textoDoDia("2026-11-19", [
      { tipo: "reuniao", projeto: "IA para Donos", texto: "Call de preço" },
      { tipo: "pedido", projeto: "IA para Donos", texto: "Proposta da turma" },
      { tipo: "convite", texto: "Almoço com o Ricardo" },
    ]);
    expect(texto).toContain(marcaDoDia("2026-11-19"));
    expect(texto).toContain("### IA para Donos");
    expect(texto).toContain("- Call de preço");
    expect(texto).toContain("### Sem projeto");
    expect(texto).toContain("- Almoço com o Ricardo");
  });

  it("diz quando o dia veio vazio", () => {
    expect(textoDoDia("2026-11-19", [])).toContain("Nada registrado neste dia.");
  });
});
