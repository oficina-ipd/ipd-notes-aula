import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { ArmazemLocal } from "@/core/armazem-local";
import { Cofre } from "@/core/cofre";
import { amostrasDeFalantes, nomesNaTranscricao, papelDaPessoa } from "@/reunioes/identificacao";
import { modeloPorId } from "@/reunioes/modelos";
import { escreverNota } from "@/reunioes/nota-no-armazem";
import { garantirPessoas, prepararIdentidades, projetosParaNota } from "@/reunioes/pessoas";
import { montarPrompt } from "@/reunioes/resumo";
import { falasDaAssemblyAI } from "@/reunioes/transcricao";

describe("reunião presencial", () => {
  it("preserva a troca de voz mesmo quando o serviço só devolve palavras", () => {
    const falas = falasDaAssemblyAI({ words: [
      { start: 0, end: 800, speaker: "A", text: "Sim" },
      { start: 850, end: 1500, speaker: "B", text: "Vamos" },
      { start: 1510, end: 2400, speaker: "B", text: "lá." },
    ] });
    expect(falas.map(({ falante, texto }) => [falante, texto])).toEqual([["Pessoa 1", "Sim"], ["Pessoa 2", "Vamos lá."]]);
  });

  it("seleciona uma amostra aproveitável de até 5 segundos por voz", () => {
    const amostras = amostrasDeFalantes([
      { inicio: 0, fim: 0.3, falante: "Pessoa 1", texto: "Sim." },
      { inicio: 2, fim: 10, falante: "Pessoa 1", texto: "Vamos falar do projeto." },
      { inicio: 10, fim: 9, falante: "Pessoa 2", texto: "Trecho com tempo inválido." },
      { inicio: 12, fim: 15, falante: "Pessoa 2", texto: "Combinado para sexta." },
    ]);
    expect(amostras.get("Pessoa 1")).toEqual({ inicio: 2, fim: 7, texto: "Vamos falar do projeto." });
    expect(amostras.get("Pessoa 2")).toEqual({ inicio: 12, fim: 15, texto: "Combinado para sexta." });
  });

  it("reutiliza pessoas, cria só as confirmadas e liga a reunião sem gerar notas fantasmas", async () => {
    const raiz = fs.mkdtempSync(path.join(os.tmpdir(), "ipdn-presencial-"));
    const cofre = new Cofre(path.join(raiz, "notas"), ":memory:");
    const notas = new ArmazemLocal(cofre);
    try {
      const ana = await notas.criar({ titulo: "Ana Ribeiro", pasta: "Pessoas", corpo: "**Papel habitual:** Sócia\n" });
      const projeto = await notas.criar({ titulo: "Café da Praça", pasta: "Projetos" });
      await notas.criar({ titulo: "Homônimo", pasta: "Anotações" });
      const rotulos = ["Pessoa 1", "Pessoa 2", "Pessoa 3"];
      await expect(prepararIdentidades(notas, rotulos, [{ falante: "Pessoa 9" }])).rejects.toThrow("lista de falantes mudou");
      await expect(prepararIdentidades(notas, ["Pessoa 1"], [{ falante: "Pessoa 1", nome: "Homônimo" }])).rejects.toThrow("Já existe");
      const identidades = await prepararIdentidades(notas, rotulos, [
        { falante: "Pessoa 1", nota: ana.caminho, papel: "Sócia" },
        { falante: "Pessoa 2", nome: "Bruno Lima", papel: "Cliente" },
        { falante: "Pessoa 3" },
      ]);
      await garantirPessoas(notas, identidades);
      await garantirPessoas(notas, identidades);
      expect(papelDaPessoa((await notas.ler("Pessoas/Bruno Lima.md")).corpo)).toBe("Cliente");
      const falas = [{ inicio: 3, fim: 8, falante: "Pessoa 1", texto: "Café da Praça. [[Fantasma]] [link](Ausente.md)" }];
      const prompt = montarPrompt(modeloPorId("padrao"), nomesNaTranscricao(falas, identidades), { identidades });
      expect(prompt.usuario).toContain('"papel":"Sócia"');
      expect(prompt.usuario).toContain("Ana Ribeiro: Café da Praça");
      const nota = await escreverNota(notas, {
        id: "3f2b8c1e-4d5a-4b6c-8d7e-9f0a1b2c3d4e", titulo: "Reunião de teste", data: "2026-12-02", duracao_seg: 8,
        participantes: rotulos, falas, resumo: null, resumo_erro: null, nota_caminho: null, nota_hash: null,
        vinculos: identidades.map((i) => ({ ...i, alvo: i.nota ? i.nome : undefined })),
        projetos: projetosParaNota(await notas.listar(), { falas }),
      }, modeloPorId("padrao"));
      const salva = await notas.ler(nota.caminho);
      expect(salva.corpo).toContain("[[Ana Ribeiro]] (Sócia), [[Bruno Lima]] (Cliente), Pessoa 3");
      expect(salva.corpo).toContain("`00:00:03` [[Ana Ribeiro]]:");
      expect(salva.links.map((l) => l.caminho).sort()).toEqual([ana.caminho, "Pessoas/Bruno Lima.md", projeto.caminho].sort());
      expect((await notas.ler(ana.caminho)).backlinks[0]?.caminho).toBe(nota.caminho);
      expect((await notas.ler(projeto.caminho)).backlinks[0]?.caminho).toBe(nota.caminho);
    } finally {
      cofre.fechar();
      fs.rmSync(raiz, { recursive: true, force: true });
    }
  });
});
