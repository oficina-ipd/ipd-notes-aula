// Tela "Procurar notas no computador". A varredura e o envio acontecem no processo principal;
// aqui só se mostra a lista e se escolhe o que importar. Texto de arquivo entra sempre como textContent.
// A lista aguenta centenas de coleções e dezenas de milhares de arquivos na memória: os repositórios de código
// só são desenhados depois de "Mostrar", e os arquivos de uma coleção só ao expandir, 200 por vez.
const api = window.ipdNotes;
const $ = (id) => document.getElementById(id);

const TELAS = ["inicio", "varrendo", "resultado", "importando", "resumo"];
const POR_VEZ = 200; // linhas de arquivo desenhadas por vez em cada coleção
const TIPOS = { cofre: "Cofre do Obsidian", pasta: "Pasta", soltas: "Arquivos soltos", repo: "Repositório de código" };
const SUGESTOES = { notas: "Notas", codigo: "Provável documentação de código", trabalho: "Pasta de trabalho com código" };
// Etiqueta na linha do arquivo. "trabalho" e "copia" valem para a coleção inteira e aparecem só no cabeçalho dela.
const MOTIVOS = { codigo: "documentação de código", vazio: "vazio", grande: "grande demais" };

let resultado = null; // o que a varredura devolveu
let marcas = []; // por coleção, um byte por arquivo (1 = marcado)
let contagem = []; // por coleção, quantos estão marcados
let abertas = new Set(); // índices das coleções expandidas
let mostrando = []; // por coleção, quantas linhas de arquivo estão desenhadas
let codigoAberto = false; // os repositórios de código estão na tela?
let filtro = "";

const numero = (n) => Number(n || 0).toLocaleString("pt-BR");
const plural = (n, um, varios) => `${numero(n)} ${n === 1 ? um : varios}`;
const semAcento = (s) => s.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
const ehRepo = (c) => c.tipo === "repo";
const el = (tag, classe, texto) => {
  const e = document.createElement(tag);
  if (classe) e.className = classe;
  if (texto !== undefined) e.textContent = texto;
  return e;
};

function mostrar(tela) {
  for (const t of TELAS) $(`tela-${t}`).hidden = t !== tela;
  document.querySelector("main").scrollTop = 0;
}

// ───────── procurar ─────────

async function procurar() {
  $("erro-inicio").hidden = true;
  $("andamento").textContent = "0 pastas lidas · 0 notas achadas";
  $("onde").textContent = "";
  mostrar("varrendo");
  const r = await api.varrer();
  if (!r || r.erro) {
    $("erro-inicio").textContent = (r && r.erro) || "Não deu para procurar.";
    $("erro-inicio").hidden = false;
    return mostrar("inicio");
  }
  receber(r);
}

function fraseDoResumo(s) {
  if (!s.notas && !s.deCodigo) return "Não achei nenhum arquivo Markdown.";
  const codigo = `${plural(s.deCodigo, "arquivo", "arquivos")} de documentação de código, que deixei de fora`;
  if (!s.notas) return `Não achei notas: só ${codigo}.`;
  const achei = `Achei ${plural(s.notas, "nota", "notas")} em ${plural(s.pastas, "pasta", "pastas")}${s.deCodigo ? ` (e ${codigo})` : ""}.`;
  return `${achei} ${s.sugeridos ? `Sugiro importar ${numero(s.sugeridos)}.` : "Não sugiro importar nenhuma."}`;
}

function receber(r) {
  resultado = r;
  marcas = r.colecoes.map((c) => Uint8Array.from(c.arquivos, (a) => (a.sugerida ? 1 : 0)));
  contagem = r.colecoes.map((c) => c.sugeridos ?? c.arquivos.filter((a) => a.sugerida).length);
  mostrando = r.colecoes.map(() => POR_VEZ);
  abertas = new Set();
  codigoAberto = false;
  filtro = "";
  $("filtro").value = "";
  $("erro-resultado").textContent = "";
  const s = r.resumo;
  $("resumo").textContent = fraseDoResumo(s);
  const avisos = $("avisos");
  avisos.textContent = "";
  if (s.parou) avisos.appendChild(el("p", "aviso", "Você parou a procura antes do fim: a lista está incompleta."));
  if (s.bateuNoTeto) avisos.appendChild(el("p", "aviso", `Parei em ${numero(s.teto)} notas, que é o teto. Pode haver mais notas que não aparecem aqui.`));
  if (s.bateuNoTetoDeCodigo) avisos.appendChild(el("p", "aviso", `Há mais de ${numero(s.tetoDeCodigo)} arquivos de documentação de código; os que passaram disso ficaram fora da lista.`));
  if (s.semAcesso) {
    const dica = /mac/i.test(navigator.platform) ? " Para incluí-las, libere o ipd-notes em Ajustes do Sistema → Privacidade e Segurança → Arquivos e Pastas e procure de novo." : "";
    avisos.appendChild(el("p", "aviso", `${plural(s.semAcesso, "pasta sem acesso", "pastas sem acesso")}: o sistema não deixou ler.${dica}`));
  }
  desenhar();
  mostrar("resultado");
}

// ───────── lista ─────────

/** Índices dos arquivos da coleção que passam pelo filtro. `null` quer dizer "todos" (sem montar lista nenhuma). */
function visiveis(ci) {
  if (!filtro) return null;
  const c = resultado.colecoes[ci];
  c.busca ??= semAcento(`${c.nome} ${c.caminho}`);
  if (c.busca.includes(filtro)) return null;
  const achados = [];
  for (let i = 0; i < c.arquivos.length; i++) {
    const a = c.arquivos[i];
    a.busca ??= semAcento(`${a.rel} ${a.previa}`);
    if (a.busca.includes(filtro)) achados.push(i);
  }
  return achados;
}
const quantos = (ci, indices) => (indices ? indices.length : resultado.colecoes[ci].arquivos.length);

function definir(ci, i, valor) {
  const novo = valor ? 1 : 0;
  contagem[ci] += novo - marcas[ci][i];
  marcas[ci][i] = novo;
}
/** Aplica `valor(arquivo)` aos arquivos da coleção que estão aparecendo (todos, se não há filtro). */
function definirVisiveis(ci, valor) {
  const c = resultado.colecoes[ci];
  const indices = visiveis(ci);
  const n = quantos(ci, indices);
  for (let k = 0; k < n; k++) {
    const i = indices ? indices[k] : k;
    definir(ci, i, valor(c.arquivos[i]));
  }
}

function atualizarCabeca(ci, no = document.querySelector(`.colecao[data-i="${ci}"]`)) {
  if (!no) return;
  const total = marcas[ci].length;
  const caixa = no.querySelector(".cabeca input");
  caixa.checked = contagem[ci] > 0 && contagem[ci] === total;
  caixa.indeterminate = contagem[ci] > 0 && contagem[ci] < total;
  no.querySelector(".conta").textContent = `${numero(contagem[ci])} de ${numero(total)}`;
}

function atualizarBotao() {
  const n = contagem.reduce((s, x) => s + x, 0);
  $("importar").textContent = `Importar ${plural(n, "nota", "notas")}`;
  $("importar").disabled = n === 0;
}

function desenharArquivos(ci, corpo) {
  const c = resultado.colecoes[ci];
  const indices = visiveis(ci);
  const total = quantos(ci, indices);
  const ate = Math.min(total, mostrando[ci]);
  const pedaco = document.createDocumentFragment();
  for (let k = 0; k < ate; k++) {
    const i = indices ? indices[k] : k;
    const a = c.arquivos[i];
    const linha = el("label", "arquivo");
    const caixa = el("input");
    caixa.type = "checkbox";
    caixa.checked = marcas[ci][i] === 1;
    caixa.onchange = () => {
      definir(ci, i, caixa.checked);
      atualizarCabeca(ci);
      atualizarBotao();
    };
    const texto = el("span", "texto");
    const rel = el("span", "rel");
    rel.appendChild(el("span", "", a.rel));
    if (MOTIVOS[a.motivo] && !(a.motivo === "codigo" && ehRepo(c))) rel.appendChild(el("span", "etiqueta", MOTIVOS[a.motivo]));
    if (a.naNuvem) rel.appendChild(el("span", "etiqueta", "no iCloud"));
    texto.append(rel, el("span", "previa", a.previa || (a.motivo === "vazio" ? "Arquivo sem texto." : "")));
    linha.append(caixa, texto, el("span", "data", new Date(a.data).toLocaleDateString("pt-BR")));
    pedaco.appendChild(linha);
  }
  if (total > ate) {
    const mais = el("button", "contorno mais", `Mostrar mais ${numero(Math.min(total - ate, POR_VEZ))} (faltam ${numero(total - ate)})`);
    mais.onclick = () => {
      mostrando[ci] += POR_VEZ;
      desenharArquivos(ci, corpo);
    };
    pedaco.appendChild(mais);
  }
  corpo.replaceChildren(pedaco);
}

/** Cabeçalho de uma coleção. Os arquivos só viram linhas na tela quando a pessoa expande. */
function noDaColecao(c, ci, noFiltro) {
  const no = el("section", `colecao${abertas.has(ci) ? " aberta" : ""}`);
  no.dataset.i = String(ci);
  const cabeca = el("div", "cabeca");
  const caixa = el("input");
  caixa.type = "checkbox";
  caixa.setAttribute("aria-label", `Marcar ${c.nome}`);
  caixa.onchange = () => {
    // Com filtro, a caixa da coleção mexe só nos arquivos que estão aparecendo.
    const valor = caixa.checked;
    definirVisiveis(ci, () => valor);
    atualizarCabeca(ci, no);
    atualizarBotao();
    const corpo = no.querySelector(".arquivos");
    if (corpo) desenharArquivos(ci, corpo);
  };
  const abrir = el("button", "abrir");
  abrir.setAttribute("aria-expanded", String(abertas.has(ci)));
  const nome = el("span", "nome");
  nome.append(el("span", "", c.nome), el("span", "etiqueta", TIPOS[c.tipo] || "Pasta"));
  if (c.sugestao === "copia") nome.appendChild(el("span", "etiqueta atencao", `Parece cópia de ${c.copiaDe}`));
  else if (!ehRepo(c)) nome.appendChild(el("span", `etiqueta${c.sugestao === "notas" ? " notas" : " atencao"}`, SUGESTOES[c.sugestao] || ""));
  abrir.append(nome, el("span", "caminho", noFiltro < c.arquivos.length ? `${c.caminho} · ${numero(noFiltro)} no filtro` : c.caminho));
  const abrirCorpo = () => {
    const corpo = el("div", "arquivos");
    no.appendChild(corpo);
    desenharArquivos(ci, corpo);
  };
  abrir.onclick = () => {
    if (abertas.has(ci)) abertas.delete(ci);
    else abertas.add(ci);
    const aberta = abertas.has(ci);
    no.classList.toggle("aberta", aberta);
    abrir.setAttribute("aria-expanded", String(aberta));
    no.querySelector(".arquivos")?.remove();
    if (aberta) abrirCorpo();
  };
  cabeca.append(caixa, abrir, el("span", "conta"));
  no.appendChild(cabeca);
  if (abertas.has(ci)) abrirCorpo();
  atualizarCabeca(ci, no);
  return no;
}

function desenhar() {
  const s = resultado.resumo;
  const notas = document.createDocumentFragment();
  const codigo = document.createDocumentFragment();
  resultado.colecoes.forEach((c, ci) => {
    const repo = ehRepo(c);
    if (repo && !codigoAberto) return; // repositórios escondidos não são desenhados nem filtrados
    const noFiltro = quantos(ci, visiveis(ci));
    if (noFiltro) (repo ? codigo : notas).appendChild(noDaColecao(c, ci, noFiltro));
  });
  if (!notas.childNodes.length) {
    notas.appendChild(el("p", "vazio", filtro ? "Nada na lista de notas com esse filtro." : "Nenhuma nota fora de repositórios de código."));
  }
  if (codigoAberto && !codigo.childNodes.length) codigo.appendChild(el("p", "vazio", "Nenhum repositório com esse filtro."));
  $("lista").replaceChildren(notas);
  $("lista-codigo").replaceChildren(codigo);
  $("lista-codigo").hidden = !codigoAberto;
  // Linha recolhida no fim: a documentação de código fica fora da lista até a pessoa pedir.
  $("linha-codigo").hidden = !s.repositorios;
  $("texto-codigo").textContent = `Documentação de código: ${plural(s.deCodigo, "arquivo", "arquivos")} em ${plural(s.repositorios, "repositório", "repositórios")} (${s.deCodigo === 1 ? "não sugerido" : "não sugeridos"})`;
  $("mostrar-codigo").textContent = codigoAberto ? "Esconder" : "Mostrar";
  $("mostrar-codigo").setAttribute("aria-expanded", String(codigoAberto));
  atualizarBotao();
}

/**
 * Marca em massa o que está aparecendo (com filtro, só o que passa por ele).
 * Repositórios escondidos: "Marcar tudo" não toca neles; "Limpar" e "Marcar só as sugeridas", sem filtro, desmarcam.
 */
function marcarEmMassa(valor) {
  resultado.colecoes.forEach((c, ci) => {
    if (ehRepo(c) && !codigoAberto) {
      if (valor !== true && !filtro && contagem[ci]) {
        marcas[ci].fill(0);
        contagem[ci] = 0;
      }
      return;
    }
    definirVisiveis(ci, (a) => (valor === "sugeridas" ? a.sugerida : valor));
  });
  desenhar();
}

// ───────── importar ─────────

async function importar() {
  const enviadas = []; // índice da coleção de cada grupo enviado, na mesma ordem
  const selecao = [];
  marcas.forEach((m, ci) => {
    if (!contagem[ci]) return;
    const arquivos = [];
    for (let i = 0; i < m.length; i++) if (m[i]) arquivos.push(i);
    enviadas.push(ci);
    selecao.push({ id: resultado.colecoes[ci].id, arquivos });
  });
  if (!selecao.length) return;
  $("erro-resultado").textContent = "";
  $("enviando").textContent = "Preparando o envio…";
  $("quanto").textContent = "";
  $("barra").style.width = "0";
  mostrar("importando");
  const r = await api.importarSelecao(selecao);
  if (!r || r.erro) {
    $("erro-resultado").textContent = (r && r.erro) || "Não deu para importar.";
    return mostrar("resultado");
  }
  // O que entrou sem erro sai da seleção, para não ser importado duas vezes por engano.
  r.porGrupo.forEach((g, n) => {
    if (r.precisaEntrar || g.erros || !g.pasta || (r.parou && n === r.porGrupo.length - 1)) return;
    marcas[enviadas[n]].fill(0);
    contagem[enviadas[n]] = 0;
  });
  resumir(r);
}

function resumir(r) {
  const algo = r.notas + r.imagens > 0;
  $("titulo-resumo").textContent = r.precisaEntrar ? "Entre na sua conta primeiro" : r.parou || r.desistiu ? "Importação interrompida" : r.erros ? "Importação concluída, com erros" : "Importação concluída";
  $("texto-resumo").textContent = r.precisaEntrar
    ? "O ipd-notes não aceitou o envio porque você não está com a conta aberta neste app. Entre na conta e volte pelo menu Notas → Procurar notas no computador…"
    : algo
      ? "As notas estão na pasta importadas/ do ipd-notes. Nada mudou nos arquivos do seu computador."
      : "Nenhuma nota entrou desta vez. Nada mudou nos arquivos do seu computador.";
  const contagens = $("contagens");
  contagens.textContent = "";
  const linha = (n, texto) => {
    const li = el("li");
    li.append(el("b", "", numero(n)), ` ${texto}`);
    contagens.appendChild(li);
  };
  linha(r.notas, r.notas === 1 ? "nota importada" : "notas importadas");
  if (r.imagens) linha(r.imagens, r.imagens === 1 ? "imagem que as notas usam" : "imagens que as notas usam");
  linha(r.renomeadas, "com o nome trocado (já existia nota com o mesmo nome; ganhou um número)");
  if (r.encurtados) linha(r.encurtados, "com o caminho encurtado (pastas fundas demais ou nome longo demais para o ipd-notes)");
  linha(r.ignorados, r.ignorados === 1 ? "ignorada pelo ipd-notes" : "ignoradas pelo ipd-notes");
  linha(r.grandes, r.grandes === 1 ? "grande demais (mais de 3,5 MB)" : "grandes demais (mais de 3,5 MB)");
  linha(r.erros, r.erros === 1 ? "com erro (não foi enviada)" : "com erro (não foram enviadas)");
  const destinos = $("destinos");
  destinos.textContent = "";
  for (const g of r.porGrupo) if (g.pasta) destinos.appendChild(el("li", "", `${g.nome} → ${g.pasta}/ (${plural(g.notas, "nota", "notas")})`));
  const mensagens = $("mensagens");
  mensagens.textContent = "";
  for (const m of r.mensagens || []) if (!r.precisaEntrar || m !== "Entre na sua conta primeiro") mensagens.appendChild(el("p", "aviso", m));
  $("ver").textContent = r.precisaEntrar ? "Entrar no ipd-notes" : "Ver no ipd-notes";
  $("ver").onclick = () => (r.precisaEntrar ? api.tentarDeNovo() : api.verNoSite());
  mostrar("resumo");
}

// ───────── ligações ─────────

api.aoProgressoDaVarredura((p) => {
  const codigo = p.deCodigo ? ` · ${numero(p.deCodigo)} de documentação de código` : "";
  $("andamento").textContent = `${plural(p.pastas, "pasta lida", "pastas lidas")} · ${plural(p.notas, "nota achada", "notas achadas")}${codigo}`;
  $("onde").textContent = p.onde || "";
});
api.aoProgressoDaImportacao((p) => {
  $("enviando").textContent = `${p.nome} (${numero(p.indice)} de ${numero(p.grupos)})`;
  $("quanto").textContent = `${numero(Math.min(p.feitas, p.total))} de ${plural(p.total, "nota", "notas")}`;
  $("barra").style.width = `${p.total ? Math.min(100, Math.round((p.feitas / p.total) * 100)) : 0}%`;
});

$("procurar").onclick = procurar;
$("de-novo").onclick = procurar;
$("parar").onclick = () => api.pararVarredura();
$("parar-importacao").onclick = () => api.pararImportacao();
$("voltar").onclick = () => api.tentarDeNovo();
$("voltar-lista").onclick = () => {
  desenhar();
  mostrar("resultado");
};
$("importar").onclick = importar;
$("so-sugeridas").onclick = () => marcarEmMassa("sugeridas");
$("tudo").onclick = () => marcarEmMassa(true);
$("limpar").onclick = () => marcarEmMassa(false);
$("mostrar-codigo").onclick = () => {
  codigoAberto = !codigoAberto;
  desenhar();
};
let espera = 0;
$("filtro").oninput = () => {
  clearTimeout(espera);
  espera = setTimeout(() => {
    filtro = semAcento($("filtro").value.trim());
    desenhar();
  }, 120);
};

// Voltou para esta tela (por exemplo, depois de entrar na conta): mostra a última procura, se ainda valer.
api.ultimaVarredura().then((r) => {
  if (r && r.colecoes && !$("tela-inicio").hidden) receber(r);
});
