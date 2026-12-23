// Envia notas e imagens para POST <site>/api/importar, em lotes que cabem no limite do servidor.
// Não depende do Electron: quem chama passa o `fetch` (no app, o da sessão, que leva o login da janela).
const crypto = require("node:crypto");
const path = require("node:path");

/** Limite do servidor: cada requisição inteira precisa ter menos que isto. */
const LIMITE_DA_REQUISICAO = 3.5 * 1024 * 1024;
/** Tamanho máximo do corpo de um lote (com folga para cabeçalhos e para o campo `continuar`). */
const LIMITE_DO_LOTE = 3_300_000;
const RESERVA = 2048; // campo `continuar` + fechamento do corpo
const MAXIMO_POR_LOTE = 200; // arquivos por requisição: mantém cada pedido rápido e o progresso vivo
const FALHAS_SEGUIDAS = 3;
const TEMPO_DE_ESPERA = 5 * 60 * 1000;
const MENSAGEM_SEM_LOGIN = "Entre na sua conta primeiro";
// O servidor ignora caminho com mais de 8 níveis de subpasta e nome com mais de 120 caracteres.
const NIVEIS_NO_SERVIDOR = 8;
const NIVEIS_MANTIDOS = 7; // passou de 8: ficam os 7 primeiros e o resto entra no nome do arquivo
const NOME_MAXIMO = 110;

const TIPOS = { ".md": "text/markdown", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".gif": "image/gif", ".webp": "image/webp", ".avif": "image/avif" };
const nomeNoCabecalho = (s) => s.replace(/"/g, "%22").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
const campo = (fronteira, nome, valor) => Buffer.from(`--${fronteira}\r\nContent-Disposition: form-data; name="${nome}"\r\n\r\n${String(valor).replace(/[\r\n]+/g, " ")}\r\n`);

/** Corta um nome em `maximo` caracteres, guardando a extensão e um sufixo opcional (como " (2)"). */
function cortarNome(nome, { maximo = NOME_MAXIMO, sufixo = "", comExtensao = true } = {}) {
  const inteiro = nome.normalize("NFC");
  const ext = comExtensao ? (/\.[A-Za-z0-9]{1,10}$/.exec(inteiro)?.[0] ?? "") : "";
  const base = inteiro.slice(0, inteiro.length - ext.length);
  if (inteiro.length + sufixo.length <= maximo) return `${base}${sufixo}${ext}`;
  const cabem = maximo - ext.length - sufixo.length;
  let curto = "";
  for (const letra of base) {
    if (curto.length + letra.length > cabem) break; // letra inteira: nunca parte um emoji ao meio
    curto += letra;
  }
  return `${curto.replace(/[.\s]+$/, "")}${sufixo}${ext}`;
}

/**
 * Ajusta um caminho ("Grupo/a/b/Nota.md") ao que o servidor aceita: com mais de 8 níveis de subpasta,
 * ficam os 7 primeiros e o resto vira parte do nome ("h - i - Nota.md"); nomes são cortados em 110 caracteres.
 */
function caberNoServidor(caminho) {
  const partes = String(caminho).split("/").filter(Boolean);
  if (partes.length < 2) return String(caminho);
  const grupo = partes[0];
  let pastas = partes.slice(1, -1);
  let nome = partes.at(-1);
  if (pastas.length > NIVEIS_NO_SERVIDOR) {
    nome = [...pastas.slice(NIVEIS_MANTIDOS), nome].join(" - ");
    pastas = pastas.slice(0, NIVEIS_MANTIDOS);
  }
  return [grupo, ...pastas.map((p) => cortarNome(p, { comExtensao: false })), cortarNome(nome)].join("/");
}

/** Devolve o caminho, ou o mesmo com " (2)", " (3)"… se outro arquivo do grupo já ficou com ele. */
function caminhoLivre(caminho, usados) {
  const chave = (c) => c.normalize("NFC").toLowerCase();
  const barra = caminho.lastIndexOf("/");
  let livre = caminho;
  for (let n = 2; usados.has(chave(livre)); n++) livre = caminho.slice(0, barra + 1) + cortarNome(caminho.slice(barra + 1), { sufixo: ` (${n})` });
  usados.add(chave(livre));
  return livre;
}

/** As partes de um item no corpo multipart: o arquivo e, logo depois, o caminho dele. */
function partesDoItem(fronteira, item) {
  const nome = item.caminho.split("/").pop() || "arquivo";
  const tipo = TIPOS[path.extname(nome).toLowerCase()] || "application/octet-stream";
  return [
    Buffer.from(`--${fronteira}\r\nContent-Disposition: form-data; name="arquivo"; filename="${nomeNoCabecalho(nome)}"\r\nContent-Type: ${tipo}\r\n\r\n`),
    item.dados,
    Buffer.from("\r\n"),
    campo(fronteira, "caminho", item.caminho),
  ];
}

/** Corpo multipart/form-data de um lote. Do segundo lote em diante leva `continuar`. */
function montarCorpo(fronteira, lote, continuar) {
  const partes = [];
  if (continuar) partes.push(campo(fronteira, "continuar", continuar));
  for (const item of lote) partes.push(...item.partes);
  partes.push(Buffer.from(`--${fronteira}--\r\n`));
  return Buffer.concat(partes);
}

async function mensagemDoServidor(resposta) {
  try {
    const j = await resposta.json();
    if (j && typeof j.erro === "string") return j.erro;
  } catch {
    /* resposta sem JSON */
  }
  return `o servidor respondeu ${resposta.status}`;
}

/**
 * Envia um grupo (uma coleção) em lotes. `itens` é uma sequência (pode ser assíncrona) de
 * { tipo, caminho, dados } — ou { caminho, grande: true } / { caminho, erro }, que só são contados.
 * Todos os caminhos começam pelo nome do grupo. Devolve as somas do que o servidor respondeu.
 */
async function enviarGrupo({ endereco, itens, fetch, aoLote = () => {}, deveParar = () => false, limite = LIMITE_DO_LOTE, maximo = MAXIMO_POR_LOTE, tentativas = 3, espera = 1200 }) {
  const r = { pasta: "", notas: 0, imagens: 0, ignorados: 0, renomeadas: 0, grandes: 0, erros: 0, encurtados: 0, lotes: 0, processadas: 0, mensagens: [], precisaEntrar: false, desistiu: false, parou: false };
  const usados = new Set(); // caminhos já dados a arquivos deste grupo: dois arquivos nunca ficam com o mesmo
  const fronteira = `----ipd-notes-${crypto.randomBytes(16).toString("hex")}`;
  const anotar = (m) => {
    if (r.mensagens.length < 5 && !r.mensagens.includes(m)) r.mensagens.push(m);
  };
  let lote = [];
  let tamanho = 0;
  let falhas = 0;

  /** Manda o lote atual. Devolve false quando não adianta continuar. */
  const despachar = async () => {
    if (!lote.length) return true;
    const enviando = lote;
    lote = [];
    tamanho = 0;
    const corpo = montarCorpo(fronteira, enviando, r.pasta);
    r.lotes++;
    let falhou = "";
    if (corpo.length >= LIMITE_DA_REQUISICAO) falhou = "lote maior que o limite do servidor";
    // Falha passageira (erro 5xx ou rede): tenta de novo. Reenviar não duplica, o servidor reconhece o que já entrou.
    else for (let tentativa = 1; tentativa <= tentativas; tentativa++) {
      falhou = "";
      let passageira = false;
      try {
        const resposta = await fetch(endereco, {
          method: "POST",
          headers: { "X-IPD-Notes": "1", "Content-Type": `multipart/form-data; boundary=${fronteira}` },
          body: corpo,
          signal: AbortSignal.timeout(TEMPO_DE_ESPERA),
        });
        if (resposta.status === 401) {
          r.precisaEntrar = true;
          anotar(MENSAGEM_SEM_LOGIN);
          return false;
        }
        if (!resposta.ok) {
          passageira = resposta.status >= 500;
          falhou = await mensagemDoServidor(resposta);
        } else {
          const j = await resposta.json();
          if (!r.pasta && typeof j.pasta === "string") r.pasta = j.pasta;
          for (const k of ["notas", "imagens", "ignorados", "renomeadas"]) r[k] += Number(j[k]) || 0;
          falhas = 0;
        }
      } catch (e) {
        passageira = true;
        falhou = e && e.name === "TimeoutError" ? "o servidor demorou demais para responder" : `sem resposta do servidor (${(e && (e.cause?.code || e.message)) || e})`;
      }
      if (!falhou || !passageira || tentativa === tentativas) break;
      await new Promise((ok) => setTimeout(ok, espera * tentativa));
    }
    if (falhou) {
      r.erros += enviando.length;
      anotar(`Não deu para enviar um lote: ${falhou}`);
      if (++falhas >= FALHAS_SEGUIDAS) {
        r.desistiu = true;
        anotar("Parei porque o envio falhou várias vezes seguidas. Confira a internet e tente de novo.");
      }
    }
    r.processadas += enviando.filter((i) => i.tipo !== "imagem").length;
    aoLote(r);
    return !r.desistiu;
  };

  for await (const item of itens) {
    if (deveParar()) {
      r.parou = true;
      break;
    }
    const ehNota = item.tipo !== "imagem";
    if (item.erro || item.grande || !item.dados) {
      if (item.grande) r.grandes++;
      else {
        r.erros++;
        anotar(item.erro || `Arquivo sem conteúdo: ${item.caminho}`);
      }
      if (ehNota) r.processadas++;
      continue;
    }
    // Caminho fundo ou nome longo demais seria ignorado pelo servidor: achata, corta e garante que não repete.
    const cabe = caberNoServidor(item.caminho);
    if (cabe !== item.caminho.normalize("NFC")) r.encurtados++;
    const partes = partesDoItem(fronteira, { ...item, caminho: caminhoLivre(cabe, usados) });
    const custo = partes.reduce((s, p) => s + p.length, 0);
    if (custo + RESERVA > limite) {
      r.grandes++;
      if (ehNota) r.processadas++;
      continue;
    }
    if (tamanho + custo + RESERVA > limite || lote.length >= maximo) {
      if (!(await despachar())) return r;
    }
    lote.push({ tipo: item.tipo, partes });
    tamanho += custo;
  }
  if (!r.parou) await despachar();
  return r;
}

/**
 * Importa vários grupos, um de cada vez. `grupos`: [{ nome, total, itens }].
 * `aoProgresso({ indice, grupos, nome, feitas, total })` é chamado a cada lote.
 * Para no primeiro 401 ("Entre na sua conta primeiro").
 */
async function importarSelecao({ base, grupos, fetch, aoProgresso = () => {}, deveParar = () => false, limite, maximo }) {
  const endereco = new URL("/api/importar", base).toString();
  const total = { notas: 0, imagens: 0, ignorados: 0, renomeadas: 0, grandes: 0, erros: 0, encurtados: 0, lotes: 0, precisaEntrar: false, desistiu: false, parou: false, mensagens: [], porGrupo: [] };
  const todas = grupos.reduce((s, g) => s + (g.total || 0), 0);
  let feitasAntes = 0;
  for (let i = 0; i < grupos.length; i++) {
    const g = grupos[i];
    const avisar = (r) => aoProgresso({ indice: i + 1, grupos: grupos.length, nome: g.nome, feitas: feitasAntes + r.processadas, total: todas });
    avisar({ processadas: 0 });
    const r = await enviarGrupo({ endereco, itens: g.itens, fetch, aoLote: avisar, deveParar, limite, maximo });
    feitasAntes += g.total || 0;
    for (const k of ["notas", "imagens", "ignorados", "renomeadas", "grandes", "erros", "encurtados", "lotes"]) total[k] += r[k];
    for (const m of r.mensagens) if (total.mensagens.length < 8 && !total.mensagens.includes(m)) total.mensagens.push(m);
    total.porGrupo.push({ nome: g.nome, pasta: r.pasta, notas: r.notas, imagens: r.imagens, ignorados: r.ignorados, renomeadas: r.renomeadas, grandes: r.grandes, erros: r.erros });
    total.precisaEntrar = r.precisaEntrar;
    total.desistiu = r.desistiu;
    total.parou = r.parou;
    if (r.precisaEntrar || r.desistiu || r.parou) break;
  }
  return total;
}

module.exports = { enviarGrupo, importarSelecao, montarCorpo, partesDoItem, caberNoServidor, caminhoLivre, cortarNome, LIMITE_DA_REQUISICAO, LIMITE_DO_LOTE, MAXIMO_POR_LOTE, MENSAGEM_SEM_LOGIN };
