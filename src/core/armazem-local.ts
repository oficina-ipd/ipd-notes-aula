import type { Armazem } from "./armazem";
import type { Cofre } from "./cofre";

/** A pasta de arquivos .md do computador, vista pela interface comum. */
export class ArmazemLocal implements Armazem {
  readonly tipo = "local" as const;
  constructor(readonly cofre: Cofre) {}

  async descricao() {
    return { onde: this.cofre.raiz, indice: this.cofre.indice.arquivo, total: this.cofre.indice.total() };
  }
  async listar() {
    return this.cofre.listar();
  }
  async pastas() {
    return this.cofre.pastas();
  }
  async tags() {
    return this.cofre.tags();
  }
  async naoResolvidos() {
    return this.cofre.naoResolvidos();
  }
  async ligacoes() {
    return this.cofre.indice.ligacoes();
  }
  async ler(caminho: string) {
    return this.cofre.ler(caminho);
  }
  async resolverTitulo(titulo: string, pasta?: string) {
    return this.cofre.resolverTitulo(titulo, pasta);
  }
  async buscar(texto: string, limite?: number) {
    return this.cofre.buscar(texto, limite);
  }
  async criar(entrada: Parameters<Armazem["criar"]>[0]) {
    return this.cofre.criar(entrada);
  }
  async salvar(entrada: Parameters<Armazem["salvar"]>[0]) {
    return this.cofre.salvar(entrada);
  }
  async renomear(caminho: string, titulo: unknown) {
    return this.cofre.renomear(caminho, titulo);
  }
  async mover(caminho: string, pasta: unknown) {
    return this.cofre.mover(caminho, pasta);
  }
  async jogarNaLixeira(caminho: string) {
    return this.cofre.jogarNaLixeira(caminho);
  }
  async diario(data?: string) {
    return this.cofre.diario(data);
  }
  async acrescentar(caminho: string, texto: string) {
    return this.cofre.acrescentar(caminho, texto);
  }
  async salvarAnexo(nome: string, dados: Uint8Array, nota: string) {
    return this.cofre.salvarAnexo(nome, dados, nota);
  }
  async lerImagem(caminho: string) {
    const { dados, tipo } = this.cofre.lerImagem(caminho);
    return { dados: new Uint8Array(dados), tipo };
  }
  async importar(arquivos: Parameters<Armazem["importar"]>[0], opcoes?: Parameters<Armazem["importar"]>[1]) {
    return this.cofre.importar(arquivos, opcoes);
  }
  async exportarZip() {
    return this.cofre.exportarZip();
  }
  async reconstruirIndice() {
    return this.cofre.reconstruirIndice();
  }
}
