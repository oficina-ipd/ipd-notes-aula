/**
 * npm run backup — baixa todas as notas online e guarda uma cópia em Markdown no computador.
 * Usa IPD_NOTES_URL e IPD_NOTES_TOKEN do .env (crie a chave em Biblioteca → Chaves de acesso).
 * Pasta: "ipd-notes (cópia online)" na sua pasta pessoal, ou IPD_NOTES_COPIA_DIR. Grava só o que mudou.
 * Se ainda houver a cópia antiga em Documentos, traz as versões dela e não apaga nada lá.
 */
import { carregarAmbiente } from "./ambiente";

carregarAmbiente();
const { ArmazemRemoto, enderecoSeguro } = await import("../src/online/armazem-remoto");
const { aplicarCopia, pastaAnterior, pastaDaCopia, trazerVersoes } = await import("../src/core/copia");
const { copiarEmPartes, ultimoZip } = await import("./backup-partes");

const url = process.env.IPD_NOTES_URL?.trim();
const token = process.env.IPD_NOTES_TOKEN?.trim();
if (!url || !token) {
  console.error("Falta IPD_NOTES_URL ou IPD_NOTES_TOKEN no .env. Crie a chave no site: Biblioteca → Chaves de acesso.");
  process.exit(1);
}
try {
  const base = enderecoSeguro(url); // a chave só viaja por https
  const remoto = new ArmazemRemoto(base, token);
  const destino = pastaDaCopia();
  const antiga = pastaAnterior();
  let anterior = ultimoZip(destino);
  try {
    if (!anterior && antiga) anterior = ultimoZip(antiga);
  } catch {
    // sem acesso à pasta antiga: baixa tudo
  }
  let zip: Uint8Array;
  if (anterior) {
    // Já há uma cópia: baixa só o que mudou, em pedidos pequenos.
    const p = await copiarEmPartes(
      {
        listar: () => remoto.listar(),
        ler: (caminho) => remoto.ler(caminho),
        imagem: async (caminho) => {
          const r = await fetch(`${base}/api/arquivo?caminho=${encodeURIComponent(caminho)}`, {
            headers: { Authorization: `Bearer ${token}` },
            signal: AbortSignal.timeout(60_000),
          });
          if (r.status === 404 || r.status === 400) return null;
          if (!r.ok) throw new Error(`Erro ${r.status} ao baixar uma imagem.`);
          return new Uint8Array(await r.arrayBuffer());
        },
      },
      anterior,
    );
    zip = p.zip;
    console.log(`${p.notas} notas, ${p.baixadas} baixadas agora, ${p.novasImagens} imagens novas, ${p.aproximadas.length} sem conferência exata, ${p.semImagem.length} imagens não encontradas`);
  } else zip = await remoto.exportarZip(); // primeira cópia
  const r = aplicarCopia(zip, destino);
  console.log(r.gravados + r.removidos ? `Cópia atualizada: ${r.arquivos} arquivos em ${r.pasta} (${r.gravados} gravados, ${r.removidos} removidos)` : `Nada mudou: ${r.arquivos} arquivos em ${r.pasta}`);
  if (antiga) {
    const v = await trazerVersoes(antiga, destino).catch(() => ({ trazidas: 0, faltaram: 0 })); // a cópia de hoje já está feita
    if (v.trazidas) console.log(`${v.trazidas} versões diárias trazidas da pasta antiga, que continua em ${antiga}`);
    if (v.faltaram) console.log(`${v.faltaram} versões diárias ainda não puderam ser lidas na pasta antiga; tento de novo na próxima cópia`);
  }
} catch (e) {
  console.error(`Não deu para fazer a cópia: ${e instanceof Error ? e.message : e}`);
  process.exit(1);
}
