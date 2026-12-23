// Cópia das notas online no computador. Usada pelo app de desktop e, via src/core/copia.ts, pelo `npm run backup`.
//
// Regras:
// - A pasta da cópia nunca é trocada nem renomeada: só os arquivos que mudaram são gravados, um por um.
//   (Trocar a pasta inteira fazia o iCloud criar "ipd-notes (cópia online) 2", "3"… a cada cópia.)
// - Cada gravação é inteira ou não acontece: vai para um arquivo provisório e só então toma o nome certo.
//   Parar no meio não estraga nada; a cópia seguinte continua de onde parou.
// - Só sai da pasta o que a própria cópia pôs lá.
const crypto = require("node:crypto");
const fs = require("node:fs");
const path = require("node:path");
const zlib = require("node:zlib");
const { unzipSync, zipSync } = require("fflate");

const NOME_DA_PASTA = "ipd-notes (cópia online)";
const VERSOES = ".versoes";
const ESTADO = "estado.json"; // dentro de .versoes: o que a última cópia gravou
const PARCIAL = ".parcial-";
const ZIP_DO_DIA = /^\d{4}-\d{2}-\d{2}\.zip$/;
const UMA_HORA = 60 * 60 * 1000;

function dataLocal(d = new Date()) {
  const p = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`;
}

/** Pasta padrão: direto na pasta pessoal. Documentos e Mesa costumam ir para o iCloud ou o OneDrive. */
const pastaPadrao = (casa) => path.join(casa, NOME_DA_PASTA);
/** Onde a cópia ficava até a versão 0.2.0 do app. */
const pastaAntiga = (documentos) => path.join(documentos, NOME_DA_PASTA);

// ───────── ajudantes ─────────

const estadoDoArquivo = (abs) => fs.statSync(abs, { throwIfNoEntry: false });
/** Arquivo que só existe na nuvem: ler obrigaria a baixar. */
const soNaNuvem = (st) => st.size > 0 && st.blocks === 0 && process.platform === "darwin";

/** Caminho dentro da cópia, ou null se for pasta, oculto ou apontar para fora. */
function relativo(nome) {
  const rel = nome.replace(/^ipd-notes\//, "");
  if (!rel || rel.endsWith("/") || (path.sep === "\\" && rel.includes("\\"))) return null;
  return rel.split("/").some((p) => p === "" || p.startsWith(".")) ? null : rel;
}

/** Lista do .zip sem abrir os arquivos: caminho → { nome, crc, tam }. Devolve null se não for um .zip inteiro. */
function lerIndice(zip) {
  const b = Buffer.from(zip.buffer, zip.byteOffset, zip.byteLength);
  let fim = b.length - 22;
  for (const limite = Math.max(0, fim - 65535); fim >= limite && b.readUInt32LE(fim) !== 0x06054b50; ) fim--;
  if (fim < 0 || b.readUInt32LE(fim) !== 0x06054b50) return null;
  const total = b.readUInt16LE(fim + 10);
  const indice = new Map();
  let p = b.readUInt32LE(fim + 16);
  for (let i = 0; i < total; i++) {
    if (p + 46 > b.length || b.readUInt32LE(p) !== 0x02014b50) return null;
    const n = b.readUInt16LE(p + 28);
    const nome = b.toString("utf8", p + 46, p + 46 + n);
    const rel = relativo(nome);
    if (rel) indice.set(rel, { nome, crc: b.readUInt32LE(p + 16), tam: b.readUInt32LE(p + 24) });
    p += 46 + n + b.readUInt16LE(p + 30) + b.readUInt16LE(p + 32);
  }
  return indice;
}

/** Igual para dois .zip com os mesmos arquivos, mesmo gerados em horas diferentes. */
function assinar(indice) {
  const h = crypto.createHash("sha256");
  for (const rel of [...indice.keys()].sort()) h.update(`${rel}\0${indice.get(rel).crc}\0${indice.get(rel).tam}\n`);
  return h.digest("hex");
}

let contador = 0;
const provisorio = (versoes) => path.join(versoes, `${PARCIAL}${process.pid}-${Date.now()}-${contador++}`);

/** Grava inteiro ou não grava. */
function gravarInteiro(versoes, alvo, dados, data) {
  const parcial = provisorio(versoes);
  try {
    fs.writeFileSync(parcial, dados);
    if (data) fs.utimesSync(parcial, data, data);
    fs.renameSync(parcial, alvo);
  } catch (e) {
    fs.rmSync(parcial, { force: true });
    throw e;
  }
}

const zipsDoDia = (versoes) => {
  try {
    return fs.readdirSync(versoes).filter((n) => ZIP_DO_DIA.test(n)).sort();
  } catch {
    return [];
  }
};

function lerEstado(versoes) {
  try {
    const e = JSON.parse(fs.readFileSync(path.join(versoes, ESTADO), "utf8"));
    if (e && e.arquivos && typeof e.arquivos === "object") return { zip: e.zip || null, arquivos: new Map(Object.entries(e.arquivos)) };
  } catch {
    /* primeira cópia neste formato, ou arquivo estragado: confere tudo de novo */
  }
  return null;
}
const gravarEstado = (versoes, zip, arquivos) =>
  gravarInteiro(versoes, path.join(versoes, ESTADO), JSON.stringify({ zip, arquivos: Object.fromEntries(arquivos) }));

/** Lista de um .zip guardado, sem baixar da nuvem. */
function indiceGuardado(arquivo) {
  try {
    return soNaNuvem(fs.statSync(arquivo)) ? null : lerIndice(fs.readFileSync(arquivo));
  } catch {
    return null;
  }
}

// ───────── a cópia ─────────

/**
 * Deixa a pasta da cópia igual ao .zip exportado, gravando só o que mudou.
 * O .zip do dia vai para .versoes/ só se algo mudou desde o último, e ficam os últimos `manter`.
 * Devolve { arquivos, gravados, removidos, versaoNova, pasta }.
 */
function aplicarCopia(zip, destino, manter = 14) {
  destino = path.resolve(destino);
  const novo = lerIndice(zip);
  if (!novo) throw new Error("o arquivo com as notas veio incompleto; a cópia anterior ficou como estava");
  const versoes = path.join(destino, VERSOES);
  const estado = lerEstado(versoes);
  const ultimo = zipsDoDia(versoes).pop();
  const indiceDoUltimo = !estado && ultimo ? indiceGuardado(path.join(versoes, ultimo)) : null;
  // O que a cópia anterior pôs na pasta: só isso pode sair dela.
  const anterior = estado ? estado.arquivos : new Map([...(indiceDoUltimo?.keys() ?? [])].map((rel) => [rel, null]));
  if (!novo.size && anterior.size) throw new Error("o caderno veio vazio; a cópia anterior ficou como estava");

  fs.mkdirSync(versoes, { recursive: true });
  limparProvisorios(versoes);

  // 1. O que falta gravar. Arquivo com a data e o tamanho da última cópia não é nem lido.
  const agora = new Map();
  const gravar = [];
  for (const [rel, { crc, tam }] of novo) {
    const abs = path.join(destino, ...rel.split("/"));
    const st = estadoDoArquivo(abs);
    const antes = anterior.get(rel);
    const igual =
      st?.isFile() &&
      st.size === tam &&
      ((antes && antes[0] === crc && antes[1] === st.mtimeMs) || (!soNaNuvem(st) && zlib.crc32(fs.readFileSync(abs)) === crc));
    if (igual) agora.set(rel, [crc, st.mtimeMs]);
    else gravar.push(rel);
  }
  const sairam = [...anterior.keys()].filter((rel) => !novo.has(rel) && relativo(rel) === rel);

  // 2. O .zip do dia primeiro: daqui em diante, tudo que chegou já está guardado.
  const assinatura = assinar(novo);
  let guardado = estado?.zip;
  if (!ultimo) guardado = null;
  else if (guardado?.nome !== ultimo) {
    const indice = indiceDoUltimo ?? indiceGuardado(path.join(versoes, ultimo));
    guardado = indice && { nome: ultimo, assinatura: assinar(indice) };
  }
  const versaoNova = guardado?.assinatura !== assinatura;
  if (versaoNova) {
    guardado = { nome: `${dataLocal()}.zip`, assinatura };
    gravarInteiro(versoes, path.join(versoes, guardado.nome), zip);
  }

  // 3. Anota o que vai mexer antes de mexer: se parar no meio, a próxima cópia sabe o que é dela.
  if (gravar.length || sairam.length) gravarEstado(versoes, guardado, new Map([...anterior, ...gravar.map((rel) => [rel, null])]));

  // 4. Grava o que mudou.
  if (gravar.length) {
    const nomes = new Map(gravar.map((rel) => [novo.get(rel).nome, rel]));
    const conteudo = unzipSync(zip, { filter: (f) => nomes.has(f.name) });
    for (const [nome, rel] of nomes) {
      const abs = path.join(destino, ...rel.split("/"));
      fs.mkdirSync(path.dirname(abs), { recursive: true });
      gravarInteiro(versoes, abs, conteudo[nome]);
      agora.set(rel, [novo.get(rel).crc, fs.statSync(abs).mtimeMs]);
    }
  }

  // 5. Tira o que não existe mais no caderno (continua nos .zip de .versoes).
  const semCaixa = (rel) => rel.normalize("NFC").toLowerCase();
  const porNome = sairam.length ? new Map([...novo.keys()].map((rel) => [semCaixa(rel), rel])) : null;
  let removidos = 0;
  for (const rel of sairam) {
    const abs = path.join(destino, ...rel.split("/"));
    const st = estadoDoArquivo(abs);
    if (!st) tirarPastasVazias(destino, path.dirname(abs)); // a cópia parou entre criar a pasta e gravar
    if (!st?.isFile()) continue;
    // "nota.md" que virou "Nota.md": no Mac e no Windows é o mesmo arquivo no disco.
    const gemeo = porNome.get(semCaixa(rel));
    const absDoGemeo = gemeo && path.join(destino, ...gemeo.split("/"));
    if (gemeo && estadoDoArquivo(absDoGemeo)?.ino === st.ino) {
      fs.renameSync(abs, absDoGemeo); // só acerta as maiúsculas do nome
      continue;
    }
    fs.rmSync(abs);
    removidos++;
    tirarPastasVazias(destino, path.dirname(abs));
  }

  arrumarSobras(destino);
  const zips = zipsDoDia(versoes);
  for (const velho of zips.slice(0, Math.max(0, zips.length - manter))) fs.rmSync(path.join(versoes, velho));
  if (gravar.length || sairam.length || versaoNova || !estado || estado.zip?.nome !== guardado.nome || [...agora].some(([rel, v]) => anterior.get(rel)?.[1] !== v[1]))
    gravarEstado(versoes, guardado, agora);
  return { arquivos: novo.size, gravados: gravar.length, removidos, versaoNova, pasta: destino };
}

function tirarPastasVazias(destino, pasta) {
  for (let p = pasta; p !== destino && p.startsWith(destino + path.sep); p = path.dirname(p)) {
    try {
      fs.rmdirSync(p); // só funciona em pasta vazia
    } catch {
      return;
    }
  }
}

function limparProvisorios(versoes) {
  for (const n of fs.readdirSync(versoes)) {
    if (!n.startsWith(PARCIAL)) continue;
    const abs = path.join(versoes, n);
    const st = estadoDoArquivo(abs);
    if (st && Date.now() - st.mtimeMs > UMA_HORA) fs.rmSync(abs, { force: true });
  }
}

/** Todos os arquivos de uma pasta (caminhos com "/"), menos os ocultos. */
function arquivosDe(pasta, rel = "") {
  return fs.readdirSync(path.join(pasta, rel), { withFileTypes: true }).flatMap((i) => {
    if (i.name.startsWith(".")) return [];
    const r = rel ? `${rel}/${i.name}` : i.name;
    return i.isDirectory() ? arquivosDe(pasta, r) : i.isFile() ? [r] : [];
  });
}

/**
 * Limpa as pastas ".novo-<carimbo>" e ".antigo-<carimbo>" que as versões antigas deixavam ao lado da cópia
 * quando eram interrompidas. Antes de apagar: os .zip por dia voltam para .versoes e todo arquivo diferente
 * do que está na cópia vai para .versoes/sobra-<carimbo>.zip.
 */
function arrumarSobras(destino) {
  const pai = path.dirname(destino);
  const inicio = path.basename(destino);
  let vizinhos = [];
  try {
    vizinhos = fs.readdirSync(pai, { withFileTypes: true });
  } catch {
    return;
  }
  for (const i of vizinhos) {
    const m = i.isDirectory() && i.name.startsWith(inicio) && /^\.(?:novo|antigo)-(\d{13})$/.exec(i.name.slice(inicio.length));
    if (!m || Date.now() - Number(m[1]) < UMA_HORA) continue; // pode ser de uma cópia em andamento
    const sobra = path.join(pai, i.name);
    const rotulo = `sobra${i.name.slice(inicio.length).replace(".", "-")}`; // sobra-novo-<carimbo>
    try {
      const versoes = path.join(destino, VERSOES);
      for (const z of zipsDoDia(path.join(sobra, VERSOES))) {
        const de = path.join(sobra, VERSOES, z);
        const para = path.join(versoes, z);
        if (!fs.existsSync(para)) {
          fs.renameSync(de, para);
          continue;
        }
        // Mesmo dia dos dois lados: guarda os dois, a não ser que tenham as mesmas notas.
        const [a, b] = [indiceGuardado(de), indiceGuardado(para)];
        if (!a || !b || assinar(a) !== assinar(b)) fs.renameSync(de, path.join(versoes, `${rotulo}-${z}`));
      }
      const diferentes = {};
      let naNuvem = false;
      for (const rel of arquivosDe(sobra)) {
        const abs = path.join(sobra, ...rel.split("/"));
        if (soNaNuvem(fs.statSync(abs))) {
          naNuvem = true;
          break;
        }
        const dados = fs.readFileSync(abs);
        const naCopia = path.join(destino, ...rel.split("/"));
        if (!estadoDoArquivo(naCopia)?.isFile() || !fs.readFileSync(naCopia).equals(dados)) diferentes[`ipd-notes/${rel}`] = new Uint8Array(dados);
      }
      if (naNuvem) continue; // não dá para conferir sem baixar: fica onde está
      if (Object.keys(diferentes).length) gravarInteiro(versoes, path.join(versoes, `${rotulo}.zip`), zipSync(diferentes));
      fs.rmSync(sobra, { recursive: true, force: true });
    } catch {
      /* não deu para conferir ou apagar: fica para a próxima cópia */
    }
  }
}

// ───────── mudança da pasta antiga (Documentos) para a nova ─────────

/**
 * Traz para a pasta nova os .zip por dia guardados na pasta antiga e nas irmãs que o iCloud numerou
 * ("ipd-notes (cópia online) 2", "3"…). Só lê a pasta antiga: nada é movido nem apagado lá.
 * Pode repetir à vontade: traz só o dia que falta. Devolve { trazidas, faltaram }.
 */
async function trazerVersoes(antiga, destino, manter = 14) {
  const r = { trazidas: 0, faltaram: 0 };
  // Só olha dentro de Documentos se a pasta antiga existir (senão o Mac pediria permissão à toa).
  if (path.resolve(antiga) === path.resolve(destino) || !fs.existsSync(antiga)) return r;
  const inicio = path.basename(antiga);
  const pai = path.dirname(antiga);
  const achados = new Map(); // dia → [{ arquivo, data }], a mais nova primeiro
  for (const i of fs.readdirSync(pai, { withFileTypes: true })) {
    if (!i.isDirectory() || !i.name.startsWith(inicio) || !/^(| \d+|\.(novo|antigo)-\d{13})$/.test(i.name.slice(inicio.length))) continue;
    const pasta = path.join(pai, i.name, VERSOES);
    for (const z of zipsDoDia(pasta)) {
      const arquivo = path.join(pasta, z);
      const st = estadoDoArquivo(arquivo);
      if (st?.isFile()) achados.set(z, [...(achados.get(z) ?? []), { arquivo, data: st.mtime }].sort((a, b) => b.data - a.data));
    }
  }
  const versoes = path.join(destino, VERSOES);
  fs.mkdirSync(versoes, { recursive: true });
  const jaTem = new Set(zipsDoDia(versoes));
  const ficam = [...new Set([...jaTem, ...achados.keys()])].sort().slice(-manter);
  for (const z of ficam.reverse()) {
    if (jaTem.has(z)) continue;
    let veio = false;
    for (const { arquivo, data } of achados.get(z)) {
      try {
        const dados = await fs.promises.readFile(arquivo); // se estiver só na nuvem, o sistema baixa aqui
        if (!lerIndice(dados)) continue; // .zip cortado: tenta o mesmo dia em outra pasta
        if (!fs.existsSync(path.join(versoes, z))) gravarInteiro(versoes, path.join(versoes, z), dados, data);
        veio = true;
        break;
      } catch {
        /* sem internet ou sem permissão: tenta de novo na próxima cópia */
      }
    }
    if (veio) r.trazidas++;
    else r.faltaram++;
  }
  return r;
}

// ───────── leitura (tela sem internet) ─────────

/** Lista as notas da cópia (para a tela sem internet). */
function listarCopia(destino) {
  const saida = [];
  const andar = (abs, rel) => {
    let itens = [];
    try {
      itens = fs.readdirSync(abs, { withFileTypes: true });
    } catch {
      return;
    }
    for (const i of itens) {
      if (i.name.startsWith(".")) continue;
      const r = rel ? `${rel}/${i.name}` : i.name;
      if (i.isDirectory()) andar(path.join(abs, i.name), r);
      else if (i.name.endsWith(".md")) saida.push({ caminho: r, atualizada: fs.statSync(path.join(abs, i.name)).mtimeMs });
    }
  };
  andar(destino, "");
  return saida.sort((a, b) => a.caminho.localeCompare(b.caminho, "pt-BR"));
}

function lerDaCopia(destino, rel) {
  const partes = String(rel).split("/");
  if (!rel.endsWith(".md") || partes.some((p) => p === ".." || p === "" || p.startsWith("."))) throw new Error("Caminho inválido.");
  return fs.readFileSync(path.join(destino, ...partes), "utf8");
}

module.exports = { NOME_DA_PASTA, pastaPadrao, pastaAntiga, aplicarCopia, trazerVersoes, listarCopia, lerDaCopia };
