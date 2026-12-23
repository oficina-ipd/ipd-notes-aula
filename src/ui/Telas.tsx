"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { api, ErroApi, type Lista, type ResumoNota } from "./api";
import { Microfone, type FalaSalva } from "./Microfone";
import { useAvisos } from "./Avisos";
import { Icone } from "./icones";
import { trancarCofre } from "./chave-dos-campos";
import { pendenciasDaConta, sairDaConta } from "./conta-do-aparelho";
import { enviarPendencias } from "./copia-iphone";
import { dataPorExtenso, hojeLocal, quando, semAcento, teclaAlt, teclaCmd, tituloExibido } from "./util";

// ───────────── Início ─────────────

export function Inicio({
  lista,
  abrir,
  hoje,
  novaNota,
  verTodas,
  criarComTitulo,
  atalhos = [],
  online = false,
  aoSalvarFala,
}: {
  online?: boolean;
  aoSalvarFala?: FalaSalva;
  atalhos?: Array<{ rotulo: string; apoio: string; icone: React.ReactNode; fazer: () => void }>;
  lista: Lista;
  abrir: (caminho: string) => void;
  hoje: () => void;
  novaNota: () => void;
  verTodas: () => void;
  criarComTitulo: (titulo: string) => void;
}) {
  const fixadas = lista.notas.filter((n) => n.fixada);
  const recentes = lista.notas.filter((n) => !n.fixada).slice(0, 8);
  const temHoje = lista.notas.some((n) => n.diario && n.titulo === hojeLocal());
  return (
    <div className="inicio">
      <h1 className="cabecalho-secao__titulo">
        Suas notas, <span className="verde">{online ? "em qualquer lugar" : "no seu computador"}</span>
        <span className="ponto">.</span>
      </h1>

      {aoSalvarFala && <Microfone aoSalvar={aoSalvarFala} />}

      <button className="cartao-hoje" onClick={hoje}>
        <span>
          <span className="cartao-hoje__data">{dataPorExtenso(hojeLocal())}</span>
          <span className="cartao-hoje__apoio">{temHoje ? "Abrir a nota de hoje" : "Começar a nota de hoje"}</span>
        </span>
        <Icone.Seta tamanho={22} className="seta" />
      </button>

      {atalhos.length > 0 && (
        <div className="atalhos-inicio">
          {atalhos.map((a) => (
            <button key={a.rotulo} className="atalho-inicio" onClick={a.fazer}>
              <span className="anel">{a.icone}</span>
              <span>
                <span className="atalho-inicio__rotulo">{a.rotulo}</span>
                <span className="atalho-inicio__apoio">{a.apoio}</span>
              </span>
            </button>
          ))}
        </div>
      )}

      {fixadas.length > 0 && (
        <section className="bloco" aria-labelledby="titulo-fixadas">
          <div className="bloco__cabeca">
            <h2 className="rotulo" id="titulo-fixadas">
              01 / Fixadas
            </h2>
          </div>
          <div className="grade">
            {fixadas.map((n) => (
              <Cartao key={n.caminho} nota={n} abrir={abrir} />
            ))}
          </div>
        </section>
      )}

      <section className="bloco" aria-labelledby="titulo-recentes">
        <div className="bloco__cabeca">
          <h2 className="rotulo" id="titulo-recentes">
            {fixadas.length ? "02" : "01"} / Mexidas por último
          </h2>
          <button className="link-seta" onClick={verTodas}>
            Ver todas <Icone.Seta tamanho={14} />
          </button>
        </div>
        {recentes.length ? (
          <Linhas notas={recentes} abrir={abrir} />
        ) : (
          <p className="mencoes__vazio">
            Nenhuma outra nota ainda. <button className="link-seta" onClick={novaNota}>Criar nota</button>
          </p>
        )}
      </section>

      {lista.naoResolvidos.length > 0 && (
        <section className="bloco" aria-labelledby="titulo-pendentes">
          <div className="bloco__cabeca">
            <h2 className="rotulo" id="titulo-pendentes">
              Links para notas que ainda não existem
            </h2>
          </div>
          <div className="tags">
            {lista.naoResolvidos.slice(0, 30).map((l) => (
              <button key={l.titulo} className="chip chip--texto" onClick={() => criarComTitulo(l.titulo)} title="Criar esta nota">
                + {l.titulo}
              </button>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}

function Cartao({ nota, abrir }: { nota: ResumoNota; abrir: (c: string) => void }) {
  return (
    <button className="cartao" onClick={() => abrir(nota.caminho)}>
      <span className="cartao__titulo">{tituloExibido(nota)}</span>
      {nota.resumo && <span className="cartao__resumo">{nota.resumo}</span>}
      <span className="cartao__meta">
        {nota.pasta ? `${nota.pasta} · ` : ""}
        {quando(nota.atualizada)}
      </span>
    </button>
  );
}

/** "importadas/Minha exportação/Projetos/Padaria" → "Projetos › Padaria" (o caminho inteiro fica na dica). */
function caminhoCurto(pasta: string): string {
  const partes = pasta.split("/");
  return (partes.length > 2 ? ["…", ...partes.slice(-2)] : partes).join(" › ");
}

export function Linhas({
  notas,
  abrir,
  abrirTag,
  semPasta,
}: {
  notas: ResumoNota[];
  abrir: (c: string) => void;
  abrirTag?: (tag: string) => void;
  /** Esconde o caminho quando a tela já é a da própria pasta. */
  semPasta?: string;
}) {
  return (
    <div className="linhas">
      {notas.map((n) => {
        // Dentro da tela de uma pasta, mostra só o que vem depois dela ("Padaria", não "… › Projetos › Padaria").
        const pasta = n.diario || n.pasta === semPasta ? "" : semPasta && n.pasta.startsWith(`${semPasta}/`) ? n.pasta.slice(semPasta.length + 1) : n.pasta;
        return (
          <div key={n.caminho} className="linha" role="group">
            <button className="linha__principal" onClick={() => abrir(n.caminho)} onPointerEnter={() => api.preaquecer(n.caminho)}>
              <span className="linha__titulo">{tituloExibido(n)}</span>
              <span className="linha__quando">{quando(n.atualizada)}</span>
              <span className={`linha__resumo${n.resumo ? "" : " linha__resumo--vazio"}`}>{n.resumo || "Nota vazia"}</span>
            </button>
            {(pasta || n.tags.length > 0) && (
              <span className="linha__rodape">
                {pasta && (
                  <span className="linha__pasta" title={pasta}>
                    <Icone.Pasta tamanho={12} /> {caminhoCurto(pasta)}
                  </span>
                )}
                {n.tags.slice(0, 4).map((t) =>
                  abrirTag ? (
                    <button key={t} className="linha__tag" onClick={() => abrirTag(t)}>
                      #{t}
                    </button>
                  ) : (
                    <span key={t} className="linha__tag">
                      #{t}
                    </span>
                  ),
                )}
                {n.tags.length > 4 && <span className="linha__tag">+{n.tags.length - 4}</span>}
              </span>
            )}
          </div>
        );
      })}
    </div>
  );
}

// ───────────── Lista filtrada ─────────────

export type AtalhoDeLista = { rotulo: string; conta?: number; icone?: React.ReactNode; fazer: () => void };

export function ListaDeNotas({
  titulo,
  rotulo,
  notas,
  abrir,
  abrirTag,
  vazio,
  migalhas = [],
  atalhos = [],
  rotuloDosAtalhos,
  acao,
  semPasta,
}: {
  titulo: string;
  rotulo: string;
  notas: ResumoNota[];
  abrir: (c: string) => void;
  abrirTag?: (tag: string) => void;
  vazio: React.ReactNode;
  /** Caminho clicável acima do título (pastas-mãe). */
  migalhas?: AtalhoDeLista[];
  /** Subpastas ou tags relacionadas, logo abaixo do título. */
  atalhos?: AtalhoDeLista[];
  rotuloDosAtalhos?: string;
  acao?: AtalhoDeLista;
  semPasta?: string;
}) {
  const [filtro, setFiltro] = useState("");
  const [ordem, setOrdem] = useState<"recentes" | "nome">("recentes");
  const visiveis = useMemo(() => {
    const q = semAcento(filtro.trim());
    const filtradas = q ? notas.filter((n) => semAcento(`${n.titulo} ${n.resumo} ${n.tags.join(" ")}`).includes(q)) : notas;
    return ordem === "nome" ? [...filtradas].sort((a, b) => a.titulo.localeCompare(b.titulo, "pt-BR", { numeric: true })) : filtradas;
  }, [notas, filtro, ordem]);
  const [mostrando, setMostrando] = useState(60);
  useEffect(() => setMostrando(60), [filtro, ordem, titulo]);

  return (
    <div className="inicio inicio--lista">
      <p className="cabecalho-secao__rotulo">
        {migalhas.map((m) => (
          <span key={m.rotulo}>
            <button className="migalha" onClick={m.fazer}>
              {m.rotulo}
            </button>
            {" › "}
          </span>
        ))}
        {rotulo}
      </p>
      <div className="lista__cabeca">
        <h1 className="cabecalho-secao__titulo">
          {titulo}
          <span className="ponto">.</span>
        </h1>
        {acao && (
          <button className="botao" onClick={acao.fazer}>
            {acao.icone} {acao.rotulo}
          </button>
        )}
      </div>

      {atalhos.length > 0 && (
        <div className="lista__atalhos">
          {rotuloDosAtalhos && <span className="rotulo">{rotuloDosAtalhos}</span>}
          {atalhos.map((a) => (
            <button key={a.rotulo} className="chip" onClick={a.fazer}>
              {a.icone} {a.rotulo}
              {a.conta !== undefined && <span className="item__conta">{a.conta}</span>}
            </button>
          ))}
        </div>
      )}

      {notas.length > 6 && (
        <div className="lista__filtro">
          <label className="lista__busca">
            <Icone.Busca tamanho={15} />
            <input placeholder={`Filtrar ${notas.length} notas…`} aria-label="Filtrar as notas desta lista" value={filtro} onChange={(e) => setFiltro(e.target.value)} />
          </label>
          <button className="chip" aria-pressed={ordem === "recentes"} onClick={() => setOrdem("recentes")}>
            Recentes
          </button>
          <button className="chip" aria-pressed={ordem === "nome"} onClick={() => setOrdem("nome")}>
            A–Z
          </button>
        </div>
      )}

      <div className="bloco bloco--lista">
        {notas.length === 0 ? (
          vazio
        ) : visiveis.length === 0 ? (
          <p className="mencoes__vazio">
            Nada com “{filtro}” aqui.{" "}
            <button className="link-seta" onClick={() => setFiltro("")}>
              Limpar filtro
            </button>
          </p>
        ) : (
          <>
            <Linhas notas={visiveis.slice(0, mostrando)} abrir={abrir} abrirTag={abrirTag} semPasta={semPasta} />
            {visiveis.length > mostrando && (
              <button className="botao botao--contorno lista__mais" onClick={() => setMostrando((m) => m + 120)}>
                Mostrar mais ({visiveis.length - mostrando})
              </button>
            )}
          </>
        )}
      </div>
    </div>
  );
}

// ───────────── Primeira vez ─────────────

export function BoasVindas({
  pasta,
  novaNota,
  hoje,
  importar,
  online = false,
  aoSalvarFala,
}: {
  pasta: string;
  novaNota: () => void;
  hoje: () => void;
  importar: () => void;
  online?: boolean;
  aoSalvarFala?: FalaSalva;
}) {
  return (
    <div className="boas-vindas">
      <p className="boas-vindas__marca" aria-hidden="true">
        Notas<span className="ponto-quadrado" />
      </p>
      <h1 className="boas-vindas__titulo">
        Escreva, ligue uma nota na outra e <span className="verde">ache tudo na hora</span>
        <span className="ponto">.</span>
      </h1>
      {aoSalvarFala && <Microfone aoSalvar={aoSalvarFala} />}
      <p className="boas-vindas__texto">
        {online
          ? "Este caderno é seu. O que você escrever fica na sua conta e, neste aparelho, continua aqui mesmo sem internet."
          : "Cada nota é um arquivo Markdown comum numa pasta do seu computador. Dá para abrir os arquivos em qualquer outro editor."}
      </p>
      <ol className="passos">
        <li className="passo">
          <span>
            <span className="passo__titulo">Crie a primeira nota</span>
            <span className="passo__texto">
              Ou aperte {teclaAlt()}N a qualquer momento. {teclaCmd()}K busca e faz todo o resto pelo teclado.
            </span>
          </span>
        </li>
        <li className="passo">
          <span>
            <span className="passo__titulo">Ligue as notas com [[</span>
            <span className="passo__texto">Escreva [[ e o nome de outra nota. Ela vai mostrar de onde é citada.</span>
          </span>
        </li>
        <li className="passo">
          <span>
            <span className="passo__titulo">Já tem notas em Markdown?</span>
            <span className="passo__texto">Importe uma pasta (do Craft, Obsidian, Notion exportado…). Nada é sobrescrito.</span>
          </span>
        </li>
      </ol>
      <div className="estado__acoes">
        <button className="botao botao--grande" onClick={novaNota}>
          Criar a primeira nota <Icone.Seta />
        </button>
        <button className="botao botao--contorno botao--grande" onClick={hoje}>
          Nota de hoje
        </button>
        <button className="botao botao--contorno botao--grande" onClick={importar}>
          Importar pasta
        </button>
      </div>
      <p className="estado__nota">Suas notas ficam em: {pasta || "…"}</p>
    </div>
  );
}

// ───────────── Biblioteca: exportar, importar, índice ─────────────

export function Biblioteca({
  modo,
  pasta,
  arquivoDoIndice,
  aoFechar,
  aoImportar,
  aoOrganizar,
}: {
  aoOrganizar?: () => void;
  modo: "local" | "online";
  pasta: string;
  arquivoDoIndice: string;
  aoFechar: () => void;
  aoImportar: (pastaImportada: string) => void;
}) {
  const { avisar } = useAvisos();
  const [ocupado, setOcupado] = useState<string | null>(null);
  const entrada = useRef<HTMLInputElement>(null);
  const entradaZip = useRef<HTMLInputElement>(null);
  const [andamento, setAndamento] = useState("");
  const appDeMesa = typeof window !== "undefined" ? (window as unknown as { ipdNotesApp?: { procurarNotas?: () => void } }).ipdNotesApp : undefined;
  const suportaPasta = typeof document !== "undefined" && "webkitdirectory" in document.createElement("input");

  async function copiar(texto: string) {
    try {
      await navigator.clipboard.writeText(texto);
      avisar({ tom: "ok", titulo: "Caminho copiado" });
    } catch {
      avisar({ tom: "erro", titulo: "Não deu para copiar", texto: "Seu navegador bloqueou a área de transferência. Selecione o texto e copie à mão." });
    }
  }

  async function importar(lista: FileList | null) {
    // Copia já: a lista do campo é "viva" e esvazia quando o campo é limpo logo depois da escolha.
    const arquivos = Array.from(lista ?? []);
    if (!arquivos.length) return;
    setOcupado("importar");
    setAndamento("Lendo os arquivos…");
    try {
      const { prepararImportacao, emLotes } = await import("@/core/importacao");
      const brutos = await Promise.all(
        arquivos.map(async (a) => ({
          caminho: (a as File & { webkitRelativePath?: string }).webkitRelativePath || a.name,
          dados: new Uint8Array(await a.arrayBuffer()),
        })),
      );
      const pronto = prepararImportacao(brutos);
      if (!pronto.notas) {
        avisar({ tom: "erro", titulo: "Nada para importar", texto: "Não achei notas em Markdown (.md) aí dentro." });
        return;
      }
      const { lotes, grandes } = emLotes(pronto.arquivos);
      const soma = { pasta: "", notas: 0, imagens: 0, renomeadas: 0 };
      for (let n = 0; n < lotes.length; n++) {
        setAndamento(`Enviando ${n + 1} de ${lotes.length}…`);
        const corpo = lotes[n].map((a) => ({ arquivo: new Blob([a.dados as BlobPart]), caminho: a.caminho }));
        // Falha passageira do servidor ou da rede: tenta de novo. Reenviar não duplica (o servidor reconhece o que já entrou).
        let r: Awaited<ReturnType<typeof api.importar>> | null = null;
        for (let tentativa = 1; !r; tentativa++) {
          try {
            r = await api.importar(corpo, soma.pasta || undefined);
          } catch (e) {
            const passageira = e instanceof ErroApi && (e.status === 0 || e.status >= 500);
            if (!passageira || tentativa >= 4) throw e;
            setAndamento(`Enviando ${n + 1} de ${lotes.length} (tentando de novo)…`);
            await new Promise((ok) => setTimeout(ok, 1200 * tentativa));
          }
        }
        soma.pasta ||= r.pasta;
        soma.notas += r.notas;
        soma.imagens += r.imagens;
        soma.renomeadas += r.renomeadas;
      }
      const deFora = Object.entries(pronto.ignorados).map(([ext, q]) => `${q} .${ext}`).join(", ");
      avisar({
        tom: "ok",
        titulo: `${soma.notas} ${soma.notas === 1 ? "nota importada" : "notas importadas"}${pronto.origem === "notion" ? " do Notion" : pronto.origem === "craft" ? " do Craft" : ""}`,
        texto: [
          `Em ${soma.pasta}.`,
          soma.imagens ? `${soma.imagens} imagens.` : "",
          soma.renomeadas ? `${soma.renomeadas} ganharam (2) no nome porque já existia uma nota igual.` : "",
          grandes.length ? `${grandes.length} arquivos grandes demais ficaram de fora.` : "",
          deFora ? `Não entraram: ${deFora}.` : "",
        ]
          .filter(Boolean)
          .join(" "),
      });
      aoImportar(soma.pasta);
    } catch (e) {
      avisar({ tom: "erro", titulo: "A importação parou", texto: `${e instanceof Error ? e.message : ""} O que já entrou continua salvo.`.trim() });
    } finally {
      setOcupado(null);
      setAndamento("");
    }
  }

  async function reconstruir() {
    setOcupado("indice");
    try {
      const r = await api.reconstruir();
      avisar({ tom: "ok", titulo: "Índice refeito", texto: `${r.total} notas lidas em ${r.ms} ms.` });
    } catch (e) {
      avisar({ tom: "erro", titulo: "Não deu para refazer o índice", texto: e instanceof Error ? e.message : undefined });
    } finally {
      setOcupado(null);
    }
  }

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()} onKeyDown={(e) => e.key === "Escape" && aoFechar()}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="biblioteca-titulo">
        <div className="dialogo__cabeca">
          <div>
            <h2 className="dialogo__titulo" id="biblioteca-titulo">
              Biblioteca
            </h2>
            <p className="dialogo__texto">{modo === "online" ? "Daqui você leva, traz e arruma suas notas." : "Suas notas são arquivos comuns. Daqui você leva, traz e arruma."}</p>
          </div>
          <button className="botao-icone" aria-label="Fechar" onClick={aoFechar} autoFocus>
            <Icone.Fechar />
          </button>
        </div>

        {modo === "online" ? (
          <PainelOnline onde={pasta} />
        ) : (
          <section className="dialogo__secao">
            <h3 className="rotulo">Onde ficam</h3>
            <code className="caminho-pasta">{pasta}</code>
            <div className="dialogo__acoes">
              <button className="botao botao--contorno" onClick={() => void copiar(pasta)}>
                Copiar caminho
              </button>
            </div>
            <p className="dialogo__texto">
              Backup: copie essa pasta inteira (ou deixe dentro do iCloud Drive, Dropbox ou Google Drive). A subpasta oculta
              .ipd-notes guarda só a lixeira.
            </p>
          </section>
        )}

        <section className="dialogo__secao">
          <h3 className="rotulo">Exportar</h3>
          <p className="dialogo__texto">Baixa tudo num .zip de arquivos Markdown comuns, com as imagens, nas mesmas pastas que você vê aqui.</p>
          <div className="dialogo__acoes">
            <a className="botao" href="/api/exportar" download>
              <Icone.Exportar /> Baixar .zip
            </a>
          </div>
        </section>

        <section className="dialogo__secao">
          <h3 className="rotulo">Importar</h3>
          <p className="dialogo__texto">
            Traga o que você já tem: a exportação do <strong>Notion</strong> (.zip em “Markdown &amp; CSV”), do <strong>Craft</strong> (Markdown ou
            TextBundle), um cofre do Obsidian ou qualquer pasta com arquivos .md. Os nomes são limpos, os links viram [[ligações]] e nada é
            sobrescrito: tudo entra em importadas/.
          </p>
          <div className="dialogo__acoes">
            <button className="botao" disabled={!!ocupado} onClick={() => entradaZip.current?.click()}>
              <Icone.Importar /> {ocupado === "importar" ? andamento || "Importando…" : "Escolher .zip"}
            </button>
            {suportaPasta && (
              <button className="botao botao--contorno" disabled={!!ocupado} onClick={() => entrada.current?.click()}>
                <Icone.Pasta /> Escolher pasta
              </button>
            )}
            {appDeMesa?.procurarNotas && (
              <button className="botao botao--contorno" disabled={!!ocupado} onClick={() => appDeMesa.procurarNotas?.()}>
                <Icone.Computador /> Procurar no computador
              </button>
            )}
            <input
              ref={entradaZip}
              type="file"
              hidden
              multiple
              accept=".zip,.textpack,.md,.markdown"
              onChange={(e) => {
                void importar(e.target.files);
                e.target.value = "";
              }}
            />
            <input
              ref={entrada}
              type="file"
              hidden
              multiple
              {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              onChange={(e) => {
                void importar(e.target.files);
                e.target.value = "";
              }}
            />
          </div>
          {!appDeMesa?.procurarNotas && (
            <p className="estado__nota">
              No app de Mac, “Procurar no computador” acha todos os arquivos .md espalhados e sugere quais viram notas.
            </p>
          )}
          {aoOrganizar && (
            <div className="dialogo__acoes">
              <button className="botao botao--contorno" disabled={!!ocupado} onClick={aoOrganizar}>
                <Icone.Organizar /> Organizar com IA
              </button>
            </div>
          )}
        </section>

        <section className="dialogo__secao">
          <h3 className="rotulo">Índice de busca</h3>
          <p className="dialogo__texto">
            O índice é só uma cópia para a busca ser instantânea. Se a busca parecer desatualizada, refaça. Nenhuma nota é
            alterada.
          </p>
          {arquivoDoIndice && <code className="caminho-pasta">{arquivoDoIndice}</code>}
          <div className="dialogo__acoes">
            <button className="botao botao--contorno" disabled={!!ocupado} onClick={() => void reconstruir()}>
              <Icone.Indice /> {ocupado === "indice" ? "Refazendo…" : "Refazer índice"}
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}

// ───────────── Modo online: conta, chaves e lixeira ─────────────

type Chave = Awaited<ReturnType<typeof api.chaves>>[number];

function PainelOnline({ onde }: { onde: string }) {
  const { avisar } = useAvisos();
  const [chaves, setChaves] = useState<Chave[] | null>(null);
  const [lixeira, setLixeira] = useState<Array<{ id: string; caminho: string; quando: number }> | null>(null);
  const [nova, setNova] = useState<string | null>(null);
  const [nome, setNome] = useState("");
  const [validade, setValidade] = useState("");
  const [erro, setErro] = useState<string | null>(null);
  const [saindo, setSaindo] = useState(false);
  const [semEnviar, setSemEnviar] = useState(0);

  const carregar = () => {
    api.chaves().then(setChaves).catch((e) => setErro(e instanceof Error ? e.message : "Não deu para ler as chaves."));
    api.lixeiraOnline().then(setLixeira).catch(() => setLixeira([]));
  };
  useEffect(carregar, []);

  async function criar() {
    setErro(null);
    try {
      setNova(await api.criarChave(nome.trim() || "Agente e backup", validade ? Number(validade) : null));
      setNome("");
      carregar();
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para criar a chave.");
    }
  }

  /** Sai e apaga deste aparelho as notas guardadas. Antes, tenta subir o que foi escrito sem internet. */
  async function sair(mesmoAssim = false) {
    setSaindo(true);
    try {
      if (!mesmoAssim) {
        let faltam = await pendenciasDaConta();
        if (faltam > 0 && navigator.onLine) {
          await enviarPendencias();
          faltam = await pendenciasDaConta();
        }
        if (faltam > 0) {
          setSemEnviar(faltam);
          return;
        }
      }
      trancarCofre();
      await sairDaConta();
      window.location.href = "/entrar";
    } finally {
      setSaindo(false);
    }
  }

  return (
    <>
      <section className="dialogo__secao">
        <h3 className="rotulo">Onde ficam</h3>
        <p className="dialogo__texto">
          Online, no {onde}. Você abre de qualquer aparelho entrando com a sua conta. O app de Mac guarda uma cópia em Markdown no
          computador. Ao sair, a cópia que este navegador guardou para abrir sem internet é apagada.
        </p>
        {semEnviar > 0 ? (
          <>
            <div className="aviso-modo" role="alert">
              <span>
                {semEnviar === 1
                  ? "Uma nota tem alteração feita sem internet que ainda não foi salva na nuvem."
                  : `${semEnviar} notas têm alterações feitas sem internet que ainda não foram salvas na nuvem.`}{" "}
                Ao sair, a cópia deste navegador é apagada e o que não subiu se perde. Conecte à internet e tente enviar, ou saia mesmo
                assim.
              </span>
            </div>
            <div className="dialogo__acoes">
              <button className="botao" disabled={saindo} onClick={() => void sair()}>
                {saindo ? "Enviando…" : "Tentar enviar"}
              </button>
              <button className="botao botao--perigo" disabled={saindo} onClick={() => void sair(true)}>
                Sair mesmo assim
              </button>
            </div>
          </>
        ) : (
          <div className="dialogo__acoes">
            <button className="botao botao--contorno" disabled={saindo} onClick={() => void sair()}>
              {saindo ? "Saindo…" : "Sair desta conta"}
            </button>
          </div>
        )}
      </section>

      <section className="dialogo__secao">
        <h3 className="rotulo">Chaves de acesso (agente e backup)</h3>
        <p className="dialogo__texto">
          Uma chave deixa o agente de IA (MCP) e o backup diário lerem e escreverem suas notas sem a sua senha. Guarde no .env do
          computador, nunca em chat. Dá para revogar a qualquer momento. A chave para de valer quando vence ou quando o seu e-mail sai
          da lista de acesso.
        </p>
        {nova && (
          <div className="aviso-modo" role="status">
            <span>
              Copie agora, ela não aparece de novo:
              <code className="caminho-pasta">{nova}</code>
            </span>
          </div>
        )}
        {erro && (
          <p className="erro-campo" role="alert">
            {erro}
          </p>
        )}
        <div className="dialogo__acoes">
          <input className="chip-campo chip-campo--largo" placeholder="nome da chave (ex.: OpenBot)" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} />
          <select className="chip-campo" aria-label="Validade da chave" value={validade} onChange={(e) => setValidade(e.target.value)}>
            <option value="">sem validade</option>
            <option value="7">vale 7 dias</option>
            <option value="30">vale 30 dias</option>
            <option value="90">vale 90 dias</option>
            <option value="365">vale 1 ano</option>
          </select>
          <button className="botao" onClick={() => void criar()}>
            Criar chave
          </button>
        </div>
        {chaves && chaves.length > 0 && (
          <div className="linhas linhas--espaco">
            {chaves.map((c) => (
              <div key={c.id} className="linha linha--estatica">
                <span className="linha__titulo">
                  {c.nome} <span className="linha__pasta">{c.prefixo}…</span>
                </span>
                {c.revogada_em ? (
                  <span className="linha__quando">revogada</span>
                ) : c.expira_em && Date.parse(c.expira_em) <= Date.now() ? (
                  <span className="linha__quando">vencida</span>
                ) : (
                  <button
                    className="link-seta"
                    onClick={async () => {
                      if (!window.confirm(`Revogar a chave “${c.nome}”? O que usa essa chave para de funcionar.`)) return;
                      await api.revogarChave(c.id).catch(() => avisar({ tom: "erro", titulo: "Não deu para revogar" }));
                      carregar();
                    }}
                  >
                    Revogar
                  </button>
                )}
                <span className="linha__resumo">
                  {c.usada_em ? `Usada ${quando(Date.parse(c.usada_em))}` : "Nunca usada"}
                  {c.expira_em && !c.revogada_em ? ` · vale até ${new Date(c.expira_em).toLocaleDateString("pt-BR")}` : ""}
                </span>
              </div>
            ))}
          </div>
        )}
      </section>

      <section className="dialogo__secao">
        <h3 className="rotulo">Lixeira</h3>
        {!lixeira ? (
          <p className="dialogo__texto">Carregando…</p>
        ) : lixeira.length === 0 ? (
          <p className="dialogo__texto">Vazia.</p>
        ) : (
          <div className="linhas">
            {lixeira.map((l) => (
              <div key={l.id} className="linha linha--estatica">
                <span className="linha__titulo">{l.caminho.replace(/\.md$/, "")}</span>
                <button
                  className="link-seta"
                  onClick={async () => {
                    try {
                      const n = await api.restaurar(l.id);
                      avisar({ tom: "ok", titulo: "Nota restaurada", texto: n.caminho });
                      carregar();
                    } catch (e) {
                      avisar({ tom: "erro", titulo: "Não deu para restaurar", texto: e instanceof Error ? e.message : undefined });
                    }
                  }}
                >
                  Restaurar
                </button>
                <span className="linha__resumo">Apagada {quando(l.quando)}</span>
              </div>
            ))}
          </div>
        )}
      </section>
    </>
  );
}

// ───────────── Atalhos ─────────────

export function Atalhos({ aoFechar }: { aoFechar: () => void }) {
  const c = teclaCmd();
  const a = teclaAlt();
  const lista: Array<[string, string[]]> = [
    ["Buscar, abrir ou criar (paleta)", [c, "K"]],
    ["Nova nota", [a, "N"]],
    ["Nota de hoje", [a, "D"]],
    ["Ligar a outra nota", [a, "L"]],
    ["Renomear a nota", [a, "R"]],
    ["Mover para outra pasta", [a, "M"]],
    ["Fixar ou desafixar", [a, "P"]],
    ["Modo texto (Markdown) ou visual", [a, "E"]],
    ["Mostrar ou esconder a barra lateral", [a, "B"]],
    ["Perguntar às notas", [a, "J"]],
    ["Salvar agora", [c, "S"]],
    ["Ligar a nota escrevendo", ["[", "["]],
    ["Abrir o link selecionado", ["↵"]],
    ["Voltar / avançar", [c, "[", "/", "]"]],
    ["Esta lista", [a, "/"]],
  ];
  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && aoFechar()} onKeyDown={(e) => e.key === "Escape" && aoFechar()}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="atalhos-titulo">
        <div className="dialogo__cabeca">
          <h2 className="dialogo__titulo" id="atalhos-titulo">
            Atalhos de teclado
          </h2>
          <button className="botao-icone" aria-label="Fechar" onClick={aoFechar} autoFocus>
            <Icone.Fechar />
          </button>
        </div>
        <dl className="atalhos">
          {lista.map(([rotulo, teclas]) => (
            <div key={rotulo} style={{ display: "contents" }}>
              <dt>{rotulo}</dt>
              <dd>
                {teclas.map((t, i) => (
                  <span key={i} className="tecla">
                    {t}
                  </span>
                ))}
              </dd>
            </div>
          ))}
        </dl>
        <p className="dialogo__texto">
          No editor também valem os atalhos do Markdown: “# ” vira título, “- ” vira lista, “[ ] ” vira tarefa, “&gt; ” vira
          citação e ``` vira bloco de código.
        </p>
      </div>
    </div>
  );
}
