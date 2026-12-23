// ipd-notes para Mac e Windows: janela própria para as notas online,
// cópia automática em Markdown no computador e leitura sem internet.
const { app, BrowserWindow, Menu, dialog, ipcMain, session, shell } = require("electron");
const fs = require("node:fs");
const path = require("node:path");
const { fileURLToPath } = require("node:url");
const { aplicarCopia, trazerVersoes, pastaPadrao, pastaAntiga, listarCopia, lerDaCopia } = require("./copia");
const { varrer, itensParaEnviar } = require("./varredura");
const { importarSelecao } = require("./envio");

const INTERVALO_COPIA = 60 * 60 * 1000; // 1 hora
const ESPERA_AO_FECHAR = 4000; // quanto o fechamento espera o site responder
// Testes automáticos: janela escondida e dados numa pasta separada.
const OCULTO = process.env.IPD_NOTES_TESTE_OCULTO === "1";
if (process.env.IPD_NOTES_DADOS_APP) app.setPath("userData", process.env.IPD_NOTES_DADOS_APP);
if (process.env.IPD_NOTES_TESTE_CASA) {
  app.setPath("home", process.env.IPD_NOTES_TESTE_CASA);
  app.setPath("documents", path.join(process.env.IPD_NOTES_TESTE_CASA, "Documents"));
}
let janela = null;
let ultimaCopia = null;
// Procurar notas no computador: o que está em andamento e o último resultado (a tela só manda índices dele).
let varreduraAtual = null;
let importacaoAtual = null;
let ultimaVarredura = null;
let jaImportou = false;
let saindoParaProcurar = false;

// ───────── configuração ─────────

const arquivoConfig = () => path.join(app.getPath("userData"), "config.json");
function lerConfig() {
  let padrao = {};
  try {
    padrao = JSON.parse(fs.readFileSync(path.join(__dirname, "padrao.json"), "utf8"));
  } catch {
    /* sem endereço padrão: pergunta na primeira vez */
  }
  try {
    return { ...padrao, ...JSON.parse(fs.readFileSync(arquivoConfig(), "utf8")) };
  } catch {
    return padrao;
  }
}
function gravarConfig(c) {
  fs.mkdirSync(path.dirname(arquivoConfig()), { recursive: true });
  fs.writeFileSync(arquivoConfig(), JSON.stringify(c, null, 2));
}
const config = () => lerConfig();
// Fora de Documentos, que costuma ir para o iCloud ou o OneDrive. `pastaDaCopia` no config.json troca o lugar.
const pastaDaCopia = () => config().pastaDaCopia || pastaPadrao(app.getPath("home"));
const copiaAntiga = () => pastaAntiga(app.getPath("documents"));
/** De onde ler e o que abrir: a cópia antiga só enquanto a primeira na pasta nova não foi feita. */
const pastaParaLer = () => {
  const pasta = pastaDaCopia();
  return !config().pastaDaCopia && !fs.existsSync(pasta) && fs.existsSync(copiaAntiga()) ? copiaAntiga() : pasta;
};
const enderecoValido = (u) => {
  try {
    const url = new URL(u);
    return url.protocol === "https:" || url.hostname === "127.0.0.1" || url.hostname === "localhost";
  } catch {
    return false;
  }
};

// ───────── janela ─────────

function criarJanela() {
  janela = new BrowserWindow({
    width: 1320,
    height: 860,
    minWidth: 380,
    minHeight: 480,
    backgroundColor: "#090b0a",
    title: "ipd-notes",
    show: false,
    webPreferences: {
      preload: path.join(__dirname, "preload.js"),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: true,
    },
  });
  if (!OCULTO) janela.once("ready-to-show", () => janela.show());
  abrirSite();

  const url = () => config().url;
  // Links de fora abrem no navegador; dentro da janela só o próprio ipd-notes.
  janela.webContents.setWindowOpenHandler(({ url: destino }) => {
    if (/^https?:/.test(destino)) void shell.openExternal(destino);
    return { action: "deny" };
  });
  janela.webContents.on("will-navigate", (e, destino) => {
    const base = url();
    if (destino.startsWith("file:") || (base && new URL(destino).origin === new URL(base).origin)) return;
    e.preventDefault();
    if (/^https?:/.test(destino)) void shell.openExternal(destino);
  });
  janela.webContents.on("did-fail-load", (_e, codigo, _descricao, destino, principal) => {
    if (!principal || codigo === -3) return; // -3 = navegação cancelada
    void janela.loadFile(path.join(__dirname, "offline.html"));
  });
  janela.webContents.on("did-finish-load", () => {
    const atual = janela.webContents.getURL();
    if (atual.startsWith("http")) void fazerCopia();
    // Página nova na janela (saiu da tela de procurar ou recarregou): o que estiver em andamento para.
    pararProcura();
  });
  // O site segura a saída enquanto grava uma nota pendente (e já manda gravar). Para abrir a tela de procurar, segue.
  janela.webContents.on("will-prevent-unload", (e) => {
    if (saindoParaProcurar) e.preventDefault();
  });
}

function abrirSite(caminho = "") {
  const { url } = config();
  if (!url || !enderecoValido(url)) return void janela.loadFile(path.join(__dirname, "configurar.html"));
  void janela.loadURL(caminho ? new URL(caminho, url).toString() : url);
}

function abrirProcurar() {
  if (!janela) return;
  saindoParaProcurar = true;
  void janela
    .loadFile(path.join(__dirname, "procurar.html"))
    .catch(() => {})
    .finally(() => (saindoParaProcurar = false));
}

function pararProcura() {
  if (varreduraAtual) varreduraAtual.parar = true;
  if (importacaoAtual) importacaoAtual.parar = true;
}

// ───────── cópia em Markdown ─────────

let copiaEmAndamento = null; // { promessa, cancelar }
let trazendoVersoes = false;

/** Uma cópia por vez: quem chega no meio espera a que já começou. */
function copiar() {
  if (copiaEmAndamento) return copiaEmAndamento.promessa;
  const corte = new AbortController();
  const promessa = baixarEAplicar(corte.signal).finally(() => (copiaEmAndamento = null));
  copiaEmAndamento = { promessa, cancelar: () => corte.abort() };
  return promessa;
}

/** Devolve o resultado, ou null se ainda não há endereço ou conta. Só o download pode ser cancelado. */
async function baixarEAplicar(signal) {
  const { url } = config();
  if (!url) return null;
  const r = await session.defaultSession.fetch(new URL("/api/exportar", url).toString(), { cache: "no-store", signal });
  if (r.status === 401) return null; // ainda não entrou na conta
  if (!r.ok) throw new Error(`o servidor respondeu ${r.status}`);
  const zip = new Uint8Array(await r.arrayBuffer());
  signal.throwIfAborted();
  const res = aplicarCopia(zip, pastaDaCopia());
  ultimaCopia = Date.now();
  void trazerDaPastaAntiga();
  return res;
}

/** As versões diárias da cópia antiga vêm aos poucos, sem segurar nada (podem estar só na nuvem). */
async function trazerDaPastaAntiga() {
  if (trazendoVersoes || fechando || config().pastaDaCopia) return;
  trazendoVersoes = true;
  try {
    await trazerVersoes(copiaAntiga(), pastaDaCopia());
  } catch {
    /* tenta de novo na próxima cópia; a pasta antiga continua intacta */
  } finally {
    trazendoVersoes = false;
  }
}

async function fazerCopia(avisar = false) {
  try {
    const res = await copiar();
    if (!avisar || !res) return;
    const mudou = res.gravados + res.removidos > 0;
    const detail = `${res.arquivos} arquivos em ${res.pasta}` + (mudou ? `\n${res.gravados} gravados, ${res.removidos} removidos` : "");
    void dialog.showMessageBox(janela, { message: mudou ? "Cópia atualizada" : "Nada mudou desde a última cópia", detail });
  } catch (e) {
    if (avisar) void dialog.showMessageBox(janela, { type: "warning", message: "Não deu para fazer a cópia", detail: String(e.message || e) });
  }
}

// ───────── ponte com as telas locais (configurar e sem internet) ─────────

ipcMain.handle("ipd:config", () => ({ url: config().url || "", pasta: pastaParaLer(), ultimaCopia }));
ipcMain.handle("ipd:salvar-endereco", (_e, url) => {
  const limpo = String(url || "").trim().replace(/\/+$/, "");
  if (!enderecoValido(limpo)) return { erro: "Use um endereço que comece com https://" };
  gravarConfig({ ...lerConfig(), url: limpo });
  abrirSite();
  return { ok: true };
});
ipcMain.handle("ipd:listar-copia", () => listarCopia(pastaParaLer()));
ipcMain.handle("ipd:ler-copia", (_e, rel) => lerDaCopia(pastaParaLer(), rel));
ipcMain.handle("ipd:tentar-de-novo", () => abrirSite());
ipcMain.handle("ipd:abrir-pasta", () => shell.openPath(pastaParaLer()));

// ───────── procurar notas no computador ─────────

/** O pedido veio de uma tela local do próprio app (arquivo dentro da pasta do app)? */
function deTelaLocal(e) {
  try {
    const quadro = e.senderFrame;
    if (!quadro || quadro !== e.sender.mainFrame) return false;
    const u = new URL(quadro.url);
    return u.protocol === "file:" && path.dirname(fileURLToPath(u)) === __dirname;
  } catch {
    return false;
  }
}
/** O pedido veio do site configurado (mesma origem de config().url)? */
function doSite(e) {
  try {
    const quadro = e.senderFrame;
    const { url } = config();
    return Boolean(quadro && quadro === e.sender.mainFrame && url && enderecoValido(url) && new URL(quadro.url).origin === new URL(url).origin);
  } catch {
    return false;
  }
}
const mandar = (destino, canal, dados) => {
  if (!destino.isDestroyed()) destino.send(canal, dados);
};

// O preload pergunta a origem do site para decidir se mostra window.ipdNotesApp.
ipcMain.on("ipd:origem-do-site", (e) => {
  try {
    const { url } = config();
    e.returnValue = url && enderecoValido(url) ? new URL(url).origin : "";
  } catch {
    e.returnValue = "";
  }
});
ipcMain.handle("ipd:abrir-procurar", (e) => {
  if (doSite(e) || deTelaLocal(e)) abrirProcurar();
});
// Para quem saiu da tela e voltou (ex.: foi entrar na conta). Depois de importar, a lista antiga não volta sozinha.
ipcMain.handle("ipd:ultima-varredura", (e) => (deTelaLocal(e) && !varreduraAtual && !jaImportou ? ultimaVarredura : null));
ipcMain.handle("ipd:varrer", async (e) => {
  if (!deTelaLocal(e)) return { erro: "Pedido inválido." };
  if (importacaoAtual) return { erro: "Espere a importação terminar." };
  if (varreduraAtual) varreduraAtual.parar = true;
  const controle = { parar: false };
  varreduraAtual = controle;
  try {
    // A raiz é a pasta pessoal (ou IPD_NOTES_VARRER_RAIZ, nos testes); a cópia do próprio app fica de fora (a atual, a antiga e as numeradas pelo iCloud).
    const r = await varrer({
      pular: [pastaDaCopia(), copiaAntiga()],
      deveParar: () => controle.parar,
      aoProgresso: (p) => mandar(e.sender, "ipd:varredura-progresso", p),
    });
    if (varreduraAtual === controle) {
      ultimaVarredura = r;
      jaImportou = false;
    }
    return r;
  } catch (erro) {
    return { erro: `Não deu para procurar: ${erro.message || erro}` };
  } finally {
    if (varreduraAtual === controle) varreduraAtual = null;
  }
});
ipcMain.handle("ipd:parar-varredura", (e) => {
  if (deTelaLocal(e) && varreduraAtual) varreduraAtual.parar = true;
});
// A tela manda só [{ id da coleção, índices dos arquivos }]; os caminhos saem do resultado guardado aqui.
ipcMain.handle("ipd:importar-selecao", async (e, selecao) => {
  if (!deTelaLocal(e)) return { erro: "Pedido inválido." };
  if (importacaoAtual) return { erro: "Já tem uma importação em andamento." };
  const { url } = config();
  if (!url || !enderecoValido(url)) return { erro: "Configure o endereço do ipd-notes primeiro (menu Notas → Trocar o endereço do site…)." };
  if (!ultimaVarredura) return { erro: "Procure as notas de novo antes de importar." };
  const porId = new Map(ultimaVarredura.colecoes.map((c) => [c.id, c]));
  const grupos = [];
  for (const s of Array.isArray(selecao) ? selecao : []) {
    const c = s && porId.get(s.id);
    if (!c || !Array.isArray(s.arquivos)) continue;
    const escolhidos = [...new Set(s.arquivos)].filter((i) => Number.isInteger(i) && i >= 0 && i < c.arquivos.length).map((i) => c.arquivos[i]);
    if (escolhidos.length) grupos.push({ nome: c.nome, total: escolhidos.length, itens: itensParaEnviar(c, escolhidos) });
  }
  if (!grupos.length) return { erro: "Marque pelo menos uma nota." };
  const controle = { parar: false };
  importacaoAtual = controle;
  try {
    const r = await importarSelecao({
      base: url,
      grupos,
      fetch: (endereco, opcoes) => session.defaultSession.fetch(endereco, opcoes),
      deveParar: () => controle.parar,
      aoProgresso: (p) => mandar(e.sender, "ipd:importacao-progresso", p),
    });
    if (r.notas + r.imagens > 0) jaImportou = true;
    return r;
  } catch (erro) {
    return { erro: `Não deu para importar: ${erro.message || erro}` };
  } finally {
    importacaoAtual = null;
  }
});
ipcMain.handle("ipd:parar-importacao", (e) => {
  if (deTelaLocal(e) && importacaoAtual) importacaoAtual.parar = true;
});
ipcMain.handle("ipd:ver-no-site", (e) => {
  if (deTelaLocal(e)) abrirSite("/?pasta=importadas");
});

// ───────── menu ─────────

function montarMenu() {
  const mac = process.platform === "darwin";
  const modelo = [
    ...(mac ? [{ role: "appMenu" }] : []),
    {
      label: "Notas",
      submenu: [
        { label: "Fazer cópia em Markdown agora", click: () => fazerCopia(true) },
        { label: "Abrir a cópia no " + (mac ? "Finder" : "Explorador"), click: () => shell.openPath(pastaParaLer()) },
        { type: "separator" },
        { label: "Procurar notas no computador…", click: () => abrirProcurar() },
        { type: "separator" },
        {
          label: "Trocar o endereço do site…",
          click: () => {
            gravarConfig({ ...lerConfig(), url: "" });
            abrirSite();
          },
        },
        ...(mac ? [] : [{ type: "separator" }, { role: "quit", label: "Sair" }]),
      ],
    },
    { role: "editMenu" },
    {
      label: "Ver",
      submenu: [{ role: "reload", label: "Recarregar" }, { role: "togglefullscreen" }, { type: "separator" }, { role: "resetZoom" }, { role: "zoomIn" }, { role: "zoomOut" }],
    },
    { role: "windowMenu" },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(modelo));
}

// ───────── ciclo do app ─────────

if (!app.requestSingleInstanceLock()) app.quit();
app.on("second-instance", () => {
  if (janela) {
    if (janela.isMinimized()) janela.restore();
    janela.focus();
  }
});

let pronto = false; // fica falso na segunda janela do app, que fecha logo ao abrir
let fechando = false;
app.whenReady().then(() => {
  pronto = true;
  app.setName("ipd-notes");
  if (OCULTO) app.dock?.hide();
  montarMenu();
  criarJanela();
  setInterval(() => void fazerCopia(), INTERVALO_COPIA);
  app.on("activate", () => {
    if (!fechando && BrowserWindow.getAllWindows().length === 0) criarJanela();
  });
});

// Uma última cópia ao fechar, depois que as janelas fecharam (o site já gravou a nota pendente).
// Espera o site por poucos segundos. Se as notas chegaram, termina de gravar antes de sair; se não, nada é tocado.
app.on("will-quit", (e) => {
  if (!pronto || fechando) return;
  fechando = true;
  e.preventDefault();
  const tempo = setTimeout(() => copiaEmAndamento?.cancelar(), ESPERA_AO_FECHAR);
  void copiar()
    .catch(() => {})
    .finally(() => {
      clearTimeout(tempo);
      app.quit();
    });
});

app.on("window-all-closed", () => {
  if (process.platform !== "darwin") app.quit();
});
