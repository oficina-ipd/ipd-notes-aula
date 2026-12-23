import type { Armazem } from "@/core/armazem";
import type { ResumoNota } from "@/core/cofre";
import { ErroDeUso, JaExiste } from "@/core/erros";
import { caminhoDaNota, chaveDoTitulo, tituloSeguro } from "@/core/nomes";
import { projetosConhecidos, tituloDoIndice } from "@/organizar/casas";
import { LINHA_PAPEL, textoSemLinks } from "./identificacao";
import type { IdentidadeFalante, Identificacao, PessoaNaTela, Reuniao } from "./tipos";
import { semAcento } from "./util";

const PASTA = "Pessoas";
type Notas = Pick<Armazem, "listar" | "criar">;
const ehPessoa = (n: ResumoNota) => n.pasta === PASTA || n.pasta.startsWith(`${PASTA}/`) || n.tags.includes("pessoa");
const limpo = (v?: string) => (v ?? "").replace(/\s+/g, " ").trim();

export async function listarPessoas(notas: Notas): Promise<PessoaNaTela[]> {
  return (await notas.listar())
    .filter(ehPessoa)
    .map(({ titulo, caminho }) => ({ titulo, caminho }))
    .sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR"));
}

/** Só aceita os rótulos desta gravação e notas de pessoas da biblioteca do dono. */
export async function prepararIdentidades(notas: Notas, rotulos: string[], entradas: Identificacao[]): Promise<IdentidadeFalante[]> {
  const recebidos = new Map(entradas.map((e) => [e.falante, e]));
  if (entradas.length !== rotulos.length || recebidos.size !== rotulos.length || rotulos.some((p) => !recebidos.has(p))) {
    throw new ErroDeUso("A lista de falantes mudou. Reabra a revisão e tente novamente.");
  }
  const lista = entradas.some((e) => e.nome?.trim() || e.nota) ? await notas.listar() : [];
  const porCaminho = new Map(lista.map((n) => [n.caminho, n]));
  const porTitulo = new Map(lista.map((n) => [chaveDoTitulo(n.titulo), n]));
  const novos = new Set<string>();
  return rotulos.map((falante) => {
    const e = recebidos.get(falante)!;
    const papel = limpo(e.papel);
    if (e.nota) {
      const pessoa = porCaminho.get(e.nota);
      if (!pessoa || !ehPessoa(pessoa)) throw new ErroDeUso("A nota da pessoa não está mais disponível. Escolha outra nota.");
      return { falante, nome: pessoa.titulo, papel, nota: pessoa.caminho, criar: false };
    }
    const novo = limpo(e.nome);
    if (!novo) return { falante, nome: "", papel, nota: null, criar: false };
    const nome = tituloSeguro(novo);
    if (/^Pessoa \d+$/i.test(nome)) throw new ErroDeUso("Use um nome real ou deixe o campo vazio para manter o rótulo da transcrição.");
    const chave = chaveDoTitulo(nome);
    if (porTitulo.has(chave) || novos.has(chave)) {
      throw new ErroDeUso(`Já existe uma nota ou outra pessoa chamada “${nome}”. Se for a mesma pessoa, escolha a nota existente. Para homônimos, use nomes distintos.`);
    }
    novos.add(chave);
    return { falante, nome, papel, nota: caminhoDaNota(PASTA, nome), criar: true };
  });
}

/** Cria apenas perfis pedidos na revisão. A retomada nunca sobrescreve um perfil. */
export async function garantirPessoas(notas: Notas, identidades: IdentidadeFalante[]): Promise<void> {
  for (const i of identidades) {
    if (!i.criar) continue;
    try {
      await notas.criar({
        titulo: i.nome,
        pasta: PASTA,
        tags: ["pessoa"],
        corpo: i.papel ? `${LINHA_PAPEL}${textoSemLinks(i.papel)}\n` : "",
      });
    } catch (e) {
      if (!(e instanceof JaExiste)) throw e;
      // A revisão pode ter sido retomada após a nota ser gravada.
      // Uma colisão com uma nota de outra pasta não resolve para a pessoa.
      if (!(await notas.listar()).some((n) => n.caminho === i.nota && ehPessoa(n))) throw e;
    }
  }
}

const normalizarMencao = (t: string) => semAcento(t).replace(/[^\p{L}\p{N}]+/gu, " ").trim();

/** O grafo só recebe projetos com nota existente e menção no material da reunião. */
export function projetosParaNota(lista: ResumoNota[], r: Pick<Reuniao, "falas">): string[] {
  const texto = ` ${(r.falas ?? []).map((f) => normalizarMencao(f.texto)).join("  ")} `;
  const contem = (nome: string) => {
    const termo = normalizarMencao(nome);
    return termo.length >= 3 && texto.includes(` ${termo} `);
  };
  const configurados = projetosConhecidos();
  const porPasta = new Map(configurados.map((p) => [p.pasta, p.termos]));
  return [...new Set(lista.filter((n) => {
    const termos = porPasta.get(n.pasta);
    if (termos && n.titulo === tituloDoIndice(n.pasta)) return termos.some(contem);
    return (n.tags.includes("projeto") || n.pasta === "Projetos") && !ehPessoa(n) && contem(n.titulo);
  }).map((n) => n.titulo))].slice(0, 12);
}
