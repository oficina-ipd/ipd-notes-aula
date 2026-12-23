"use client";
// Tela de Reuniões: gravar ou enviar uma gravação, acompanhar o processamento
// e abrir a nota que cada reunião virou. A reunião pronta É uma nota comum.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import type { Identificacao, ListaDeReunioes, ModeloNaTela, ReuniaoNaLista } from "@/reunioes/tipos";
import { horaSP } from "@/reunioes/util";
import { useAvisos } from "../Avisos";
import { Icone } from "../icones";
import { ErroDeReunioes, apiReunioes, mensagemDoErro } from "./api";
import { assinarEnvios, dispensarEnvio, enviarGravacao, fotoDosEnvios, fotoDosEnviosNoServidor, tentarEnvioDeNovo, type Envio } from "./envios";
import { Anotador } from "./Anotador";
import { Gravador, suporteDeGravacao } from "./Gravador";
import { IconeReu } from "./icones";
import { QuemEQuem } from "./QuemEQuem";
import "./reunioes.css";

const EM_ANDAMENTO = new Set(["entrando", "gravando", "transcrevendo", "resumindo"]);
const INTERVALO_MS = 6000;

/** "2026-11-18" → "18 de nov." (com o ano se não for o atual). */
function dataCurta(data: string): string {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(data);
  if (!m) return data;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return d.toLocaleDateString("pt-BR", { day: "numeric", month: "short", ...(d.getFullYear() === new Date().getFullYear() ? {} : { year: "numeric" }) });
}

/** O nome que aparece na lista: o da nota (a pessoa pode ter renomeado), sem a data da frente. */
function tituloDaLinha(r: ReuniaoNaLista): string {
  if (r.nota_ok && r.nota_caminho) {
    const nome = (r.nota_caminho.split("/").pop() ?? "").replace(/\.md$/i, "").replace(/^\d{4}-\d{2}-\d{2}\s+/, "");
    if (nome) return nome;
  }
  return r.titulo;
}

function frase(sugestoes: Record<string, string>): string {
  const partes = Object.entries(sugestoes).map(([de, para]) => `${de} é ${para}`);
  return partes.length > 1 ? `${partes.slice(0, -1).join(", ")} e ${partes.at(-1)}` : (partes[0] ?? "");
}

export function TelaDeReunioes({ abrirNota, foco }: { abrirNota: (caminho: string) => void; foco?: string }) {
  const { avisar } = useAvisos();
  const [dados, setDados] = useState<ListaDeReunioes | null>(null);
  const [erro, setErro] = useState<ErroDeReunioes | null>(null);
  const [modelo, setModelo] = useState("padrao");
  const [gravando, setGravando] = useState(false);
  const [suporte, setSuporte] = useState<ReturnType<typeof suporteDeGravacao> | null>(null);
  const [aberta, setAberta] = useState<string | null>(null);
  const [ocupadas, setOcupadas] = useState<Record<string, string>>({});
  const [erros, setErros] = useState<Record<string, string>>({});
  const [soltando, setSoltando] = useState(false);
  const envios = useSyncExternalStore(assinarEnvios, fotoDosEnvios, fotoDosEnviosNoServidor);
  const entrada = useRef<HTMLInputElement>(null);
  const entradaPresencial = useRef<HTMLInputElement>(null);
  const abriuFoco = useRef<string | null>(null);
  const statusAnterior = useRef(new Map<string, string>());
  const abrirNotaRef = useRef(abrirNota);
  abrirNotaRef.current = abrirNota;

  const carregar = useCallback(async () => {
    try {
      const d = await apiReunioes.listar();
      setDados(d);
      setErro(null);
    } catch (e) {
      setErro(e instanceof ErroDeReunioes ? e : new ErroDeReunioes("Não deu para ler as reuniões.", 500, "erro"));
    }
  }, []);

  useEffect(() => {
    setSuporte(suporteDeGravacao());
    void carregar();
  }, [carregar]);

  const statusDoFoco = dados?.reunioes.find((r) => r.id === foco)?.status;
  useEffect(() => {
    if (!foco || !statusDoFoco) return;
    if (statusDoFoco === "aguardando_identificacao" && abriuFoco.current !== foco) {
      abriuFoco.current = foco;
      setAberta(foco);
    }
    document.getElementById(`reu-${foco}`)?.scrollIntoView({ block: "center" });
  }, [foco, statusDoFoco]);

  // um envio terminou: a reunião nova entra na lista
  useEffect(() => {
    if (envios.concluidos > 0) void carregar();
  }, [envios.concluidos, carregar]);

  // se o modelo escolhido não existe na lista do servidor, volta para o primeiro
  useEffect(() => {
    if (dados?.modelos.length && !dados.modelos.some((m) => m.id === modelo)) setModelo(dados.modelos[0].id);
  }, [dados, modelo]);

  // avisa quando uma reunião que estava processando fica pronta
  useEffect(() => {
    if (!dados) return;
    const antes = statusAnterior.current;
    for (const r of dados.reunioes) {
      const anterior = antes.get(r.id);
      if (anterior && EM_ANDAMENTO.has(anterior) && r.status === "pronta" && r.nota_ok && r.nota_caminho) {
        const caminho = r.nota_caminho;
        avisar({
          tom: "ok",
          titulo: r.resumo_pendente ? "Transcrição pronta (sem resumo)" : "Reunião pronta",
          texto: tituloDaLinha(r),
          acao: { rotulo: "Abrir nota", fazer: () => abrirNotaRef.current(caminho) },
        });
      }
    }
    statusAnterior.current = new Map(dados.reunioes.map((r) => [r.id, r.status]));
  }, [dados, avisar]);

  // Enquanto algo processa, a lista se atualiza sozinha. O pedido de detalhe faz o
  // servidor conferir a transcrição (cobre o caso de o aviso da AssemblyAI se perder).
  const andamento = (dados?.reunioes ?? []).filter((r) => EM_ANDAMENTO.has(r.status)).map((r) => r.id).join(",");
  useEffect(() => {
    if (!andamento) return;
    const ids = andamento.split(",");
    const emVoo = new Set<string>();
    let vivo = true;
    const passo = () => {
      if (document.hidden) return;
      for (const id of ids) {
        if (emVoo.has(id)) continue;
        emVoo.add(id);
        apiReunioes
          .detalhe(id)
          .catch(() => {})
          .finally(() => {
            emVoo.delete(id);
            if (vivo) void carregar();
          });
      }
      void carregar();
    };
    passo();
    const t = setInterval(passo, INTERVALO_MS);
    const voltou = () => {
      if (!document.hidden) passo();
    };
    document.addEventListener("visibilitychange", voltou);
    return () => {
      vivo = false;
      clearInterval(t);
      document.removeEventListener("visibilitychange", voltou);
    };
  }, [andamento, carregar]);

  const modelos: ModeloNaTela[] = dados?.modelos ?? [];
  const nomeDoModelo = (id: string) => modelos.find((m) => m.id === id)?.nome ?? id;

  function receber(arquivos: FileList | File[] | null, presencial = false) {
    for (const a of Array.from(arquivos ?? [])) enviarGravacao(a, modelo, presencial);
  }

  const identificar = async (r: ReuniaoNaLista, falantes: Identificacao[]) => {
    await apiReunioes.identificar(r.id, falantes);
    // Atualiza na hora para o navegador não oferecer uma segunda revisão.
    setDados((d) => d ? { ...d, reunioes: d.reunioes.map((x) => x.id === r.id ? { ...x, status: "resumindo", erro: null } : x) } : d);
    void carregar();
  };

  /** Roda uma ação numa reunião mostrando o que está acontecendo na linha dela. */
  async function naLinha(id: string, rotulo: string, acao: () => Promise<void>) {
    setOcupadas((o) => ({ ...o, [id]: rotulo }));
    setErros(({ [id]: _limpo, ...resto }) => resto);
    try {
      await acao();
    } catch (e) {
      setErros((x) => ({ ...x, [id]: mensagemDoErro(e, "Não deu certo. Tente de novo.") }));
    } finally {
      setOcupadas(({ [id]: _fim, ...resto }) => resto);
      void carregar();
    }
  }

  const abrir = (r: ReuniaoNaLista) => {
    if (r.nota_ok && r.nota_caminho) return abrirNota(r.nota_caminho);
    void naLinha(r.id, "Criando a nota…", async () => {
      const d = await apiReunioes.editar(r.id, { recriar_nota: true });
      if (d.reuniao.nota_caminho) abrirNota(d.reuniao.nota_caminho);
    });
  };

  const transcreverDeNovo = (r: ReuniaoNaLista) =>
    naLinha(r.id, "Mandando transcrever…", async () => {
      const p = await apiReunioes.processar(r.id);
      if (p.status === "erro" && p.erro) throw new Error(p.erro);
    });

  const resumir = (r: ReuniaoNaLista, comModelo?: string) =>
    naLinha(r.id, "Resumindo… pode levar um minuto", async () => {
      const p = await apiReunioes.resumir(r.id, comModelo);
      if (p.resumo_erro) throw new Error(`O resumo falhou: ${p.resumo_erro}`);
      if (p.erro) throw new Error(p.erro);
      const caminho = p.nota_caminho;
      if (!caminho) return;
      const outraNota = caminho !== r.nota_caminho && Boolean(r.nota_caminho) && r.nota_ok;
      avisar({
        tom: "ok",
        titulo: outraNota ? "Novo resumo em outra nota" : "Resumo pronto",
        texto: outraNota ? "Você tinha editado a nota, então ela ficou como estava." : undefined,
        acao: { rotulo: "Abrir nota", fazer: () => abrirNotaRef.current(caminho) },
      });
    });

  const darNomes = (r: ReuniaoNaLista, falantes: Record<string, string>) =>
    naLinha(r.id, "Trocando os nomes…", async () => {
      await apiReunioes.editar(r.id, { falantes });
      avisar({ tom: "ok", titulo: "Nomes trocados na reunião e na nota" });
    });

  const apagar = (r: ReuniaoNaLista) => {
    const nome = tituloDaLinha(r);
    const sobraNota = r.nota_ok ? " A nota continua nas suas notas." : "";
    if (!window.confirm(`Apagar a gravação e a transcrição de “${nome}”? Não dá para desfazer.${sobraNota}`)) return;
    void naLinha(r.id, "Apagando…", async () => {
      await apiReunioes.apagar(r.id);
      setAberta(null);
      avisar({ tom: "ok", titulo: "Reunião apagada", texto: r.nota_ok ? "A nota continua nas suas notas." : undefined });
    });
  };

  // ───────── estados de tela cheia ─────────

  if (!dados && erro) {
    const soOnline = erro.status === 400 && /modo online/i.test(erro.message);
    return (
      <div className="estado" role="alert">
        <h1 className="estado__titulo">{soOnline ? "Reuniões funcionam no modo online" : "Não consegui abrir suas reuniões"}</h1>
        <p className="estado__texto">
          {soOnline
            ? "Gravar, transcrever e resumir reuniões precisa do ipd-notes online (com o Supabase), porque o áudio fica guardado lá. No modo local, suas notas continuam funcionando normalmente."
            : erro.message}
        </p>
        {!soOnline && (
          <div className="estado__acoes">
            <button
              className="botao"
              onClick={() => {
                setErro(null);
                void carregar();
              }}
            >
              Tentar de novo
            </button>
          </div>
        )}
      </div>
    );
  }

  const total = dados?.reunioes.length ?? 0;
  const paraRevisar = dados?.reunioes.filter((r) => r.status === "aguardando_identificacao") ?? [];
  const vazio = dados !== null && total === 0 && envios.itens.length === 0;

  return (
    <div
      className={`inicio reu-tela${soltando ? " reu-tela--soltando" : ""}`}
      onDragOver={(e) => {
        if (!e.dataTransfer.types.includes("Files")) return;
        e.preventDefault();
        setSoltando(true);
      }}
      onDragLeave={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget as Node | null)) setSoltando(false);
      }}
      onDrop={(e) => {
        if (!e.dataTransfer.files.length) return;
        e.preventDefault();
        setSoltando(false);
        receber(e.dataTransfer.files);
      }}
    >
      <p className="cabecalho-secao__rotulo">{dados ? (total === 1 ? "1 reunião" : `${total} reuniões`) : "Gravar, transcrever e resumir"}</p>
      <h1 className="cabecalho-secao__titulo">
        Reuniões
        <span className="ponto">.</span>
      </h1>
      <p className="reu-apoio">
        Cole o link ou escolha a reunião na agenda. O Anotador IPD entra na chamada e, ao terminar, abre uma nota com decisões, tarefas e a transcrição.
        Se preferir, grave por aqui ou envie o arquivo.
      </p>

      {dados && <Anotador modelo={modelo} servicos={dados.servicos} reunioes={dados.reunioes} aoMudar={() => void carregar()} abrirNota={abrirNota} />}

      <div className="reu-acoes">
        <button className="botao" onClick={() => setGravando(true)} disabled={!suporte?.microfone}>
          <IconeReu.Microfone /> Gravar reunião
        </button>
        <button className="botao botao--contorno" onClick={() => entrada.current?.click()}>
          <Icone.Importar /> Enviar gravação
        </button>
        <button className="botao botao--contorno" onClick={() => entradaPresencial.current?.click()}>
          <Icone.Importar /> Enviar reunião presencial
        </button>
        <input
          ref={entradaPresencial}
          type="file"
          hidden
          accept="audio/*,video/*,.m4a,.mp3,.mp4,.mov,.wav,.webm,.ogg,.opus,.aac,.flac,.mkv"
          onChange={(e) => {
            receber(e.target.files, true);
            e.target.value = "";
          }}
        />
        <input
          ref={entrada}
          type="file"
          hidden
          multiple
          accept="audio/*,video/*,.m4a,.mp3,.mp4,.mov,.wav,.webm,.ogg,.opus,.aac,.flac,.mkv"
          onChange={(e) => {
            receber(e.target.files);
            e.target.value = "";
          }}
        />
      </div>
      <p className="reu-nota">No iPhone, grave no Gravador. Ao terminar, envie a gravação como presencial para revisar os falantes antes de criar a nota.</p>
      {suporte && !suporte.microfone && (
        <p className="reu-nota" role="note">
          {suporte.bloqueado
            ? "A gravação pelo navegador está bloqueada na configuração deste site (o microfone não foi liberado). Enquanto isso, grave pelo celular ou pelo próprio Zoom/Meet e use “Enviar gravação”."
            : "Este navegador não grava áudio. Grave pelo celular ou pelo próprio Zoom/Meet e use “Enviar gravação”."}
        </p>
      )}

      {modelos.length > 0 && (
        <div className="reu-modelos">
          <span className="reu-rotulo" id="reu-rotulo-modelo">
            Modelo do resumo
          </span>
          <div className="reu-modelos__lista" role="radiogroup" aria-labelledby="reu-rotulo-modelo">
            {modelos.map((m) => (
              <button key={m.id} className="chip reu-chip" role="radio" aria-checked={m.id === modelo} title={m.descricao} onClick={() => setModelo(m.id)}>
                {m.nome}
              </button>
            ))}
          </div>
          <p className="reu-nota">{modelos.find((m) => m.id === modelo)?.descricao}</p>
        </div>
      )}

      {dados && !dados.servicos.transcricao && (
        <div className="faixa faixa--aviso reu-faixa" role="status">
          A transcrição ainda não está configurada no servidor (falta ASSEMBLYAI_API_KEY). Dá para enviar a gravação, mas ela fica parada com erro
          até a chave entrar.
        </div>
      )}
      {dados && dados.servicos.transcricao && !dados.servicos.resumo && (
        <div className="faixa faixa--aviso reu-faixa" role="status">
          A IA do resumo ainda não está configurada no servidor (falta ANTHROPIC_API_KEY). As notas saem só com a transcrição.
        </div>
      )}
      {dados && erro && (
        <div className="faixa faixa--erro reu-faixa" role="alert">
          <span>Não consegui atualizar a lista: {erro.message}</span>
          <button className="botao" onClick={() => void carregar()}>
            Tentar de novo
          </button>
        </div>
      )}

      <section className="bloco" aria-labelledby="reu-titulo-lista" aria-busy={!dados}>
        <div className="bloco__cabeca">
          <h2 className="rotulo" id="reu-titulo-lista">
            {paraRevisar.length ? `${paraRevisar.length} para identificar` : andamento || envios.itens.some((e) => e.fase === "enviando") ? "Processando agora" : "Gravadas"}
          </h2>
        </div>

        {!dados ? (
          <div className="linhas">
            {[72, 56, 64].map((largura) => (
              <div key={largura} className="reu-linha reu-linha--esqueleto">
                <div className="esqueleto" style={{ height: 16, width: `${largura}%` }} />
                <div className="esqueleto" style={{ height: 12, width: `${largura - 24}%` }} />
              </div>
            ))}
            <span className="so-leitor">Abrindo suas reuniões…</span>
          </div>
        ) : vazio ? (
          <div className="reu-vazio">
            <p className="mencoes__vazio">
              Nenhuma reunião ainda. Grave a primeira ou arraste um arquivo de áudio ou vídeo para cá. Avise quem está na conversa que você vai
              gravar.
            </p>
          </div>
        ) : (
          <div className="linhas">
            {envios.itens.map((e) => (
              <LinhaDeEnvio key={e.chave} envio={e} />
            ))}
            {[...paraRevisar, ...dados.reunioes.filter((r) => r.status !== "aguardando_identificacao")].map((r) => (
              <LinhaDeReuniao
                key={r.id}
                r={r}
                modelos={modelos}
                ocupada={ocupadas[r.id]}
                erro={erros[r.id]}
                aberta={aberta === r.id}
                alternar={() => setAberta((a) => (a === r.id ? null : r.id))}
                abrir={() => abrir(r)}
                sair={() => void naLinha(r.id, "Encerrando…", async () => { await apiReunioes.sair(r.id); })}
                transcreverDeNovo={() => void transcreverDeNovo(r)}
                resumir={(m) => void resumir(r, m)}
                darNomes={(f) => void darNomes(r, f)}
                identificar={(f) => identificar(r, f)}
                apagar={() => apagar(r)}
              />
            ))}
          </div>
        )}
      </section>

      {gravando && <Gravador modelo={modelo} nomeDoModelo={nomeDoModelo(modelo)} aoFechar={() => setGravando(false)} />}
    </div>
  );
}

function LinhaDeEnvio({ envio }: { envio: Envio }) {
  const pct = Math.round(envio.progresso * 100);
  const falhou = envio.fase === "erro";
  return (
    <div className="reu-linha">
      <div className="linha linha--estatica reu-linha__principal">
        <span className="linha__titulo">{envio.nome}</span>
        <span className="linha__quando">{falhou ? "não enviada" : `${pct}%`}</span>
        {falhou ? (
          <span className="reu-status reu-status--erro">O envio não terminou.</span>
        ) : (
          <span className="reu-status" role="status">
            <span className="girando reu-girando" aria-hidden="true" />
            {pct >= 100 ? "Arquivo enviado. Mandando transcrever…" : "Enviando… não feche esta aba."}
          </span>
        )}
        {!falhou && (
          <div className="reu-barra" role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={`Envio de ${envio.nome}`}>
            <span style={{ width: `${pct}%` }} />
          </div>
        )}
      </div>
      {falhou && (
        <>
          <div className="reu-linha__lado">
            <button className="botao-icone" aria-label={`Desistir do envio de ${envio.nome}`} title="Desistir deste envio" onClick={() => dispensarEnvio(envio.chave)}>
              <Icone.Fechar />
            </button>
          </div>
          <p className="reu-linha__aviso" role="alert">
            <span className="reu-status--erro">{envio.erro}</span>{" "}
            <button className="link-seta" onClick={() => tentarEnvioDeNovo(envio.chave)}>
              Tentar de novo
            </button>
          </p>
        </>
      )}
    </div>
  );
}

function etapaDaLinha(status: string, ocupada?: string): { pct: number; texto: string } | null {
  if (ocupada) return { pct: /resum/i.test(ocupada) ? 90 : 74, texto: ocupada };
  if (status === "entrando") return { pct: 18, texto: "Entrando na chamada" };
  if (status === "gravando") return { pct: 46, texto: "Gravando" };
  if (status === "transcrevendo") return { pct: 72, texto: "Transcrevendo" };
  if (status === "resumindo") return { pct: 90, texto: "Resumindo" };
  return null;
}

function LinhaDeReuniao({
  r,
  modelos,
  ocupada,
  erro,
  aberta,
  alternar,
  abrir,
  sair,
  transcreverDeNovo,
  resumir,
  darNomes,
  identificar,
  apagar,
}: {
  r: ReuniaoNaLista;
  modelos: ModeloNaTela[];
  ocupada?: string;
  erro?: string;
  aberta: boolean;
  alternar: () => void;
  abrir: () => void;
  sair: () => void;
  transcreverDeNovo: () => void;
  resumir: (modelo?: string) => void;
  darNomes: (falantes: Record<string, string>) => void;
  identificar: (falantes: Identificacao[]) => Promise<void>;
  apagar: () => void;
}) {
  const titulo = tituloDaLinha(r);
  const pronta = r.status === "pronta";
  const esperando = r.status === "aguardando_identificacao";
  const etapa = etapaDaLinha(r.status, ocupada);
  const sugestoes = r.falantes_sugeridos;
  const temSugestao = pronta && Object.keys(sugestoes).length > 0;
  const idPainel = `reu-painel-${r.id}`;

  let status: React.ReactNode;
  if (ocupada) {
    status = (
      <span className="reu-status" role="status">
        <span className="girando reu-girando" aria-hidden="true" />
        {ocupada}
      </span>
    );
  } else if (r.status === "entrando") {
    status = (
      <span className="reu-status" role="status">
        Aguardando admissão. Quem organiza a chamada precisa deixar o Anotador IPD entrar.
      </span>
    );
  } else if (r.status === "gravando") {
    status = (
      <span className="reu-status" role="status">
        <span className="reu-ponto reu-ponto--vivo" aria-hidden="true" />
        Gravando desde {r.captura_inicio ? horaSP(r.captura_inicio) : "agora"}. Pode fechar esta página.
      </span>
    );
  } else if (r.status === "transcrevendo" || r.status === "resumindo") {
    status = (
      <span className="reu-status" role="status">
        <span className="girando reu-girando" aria-hidden="true" />
        {r.status === "transcrevendo" ? "Transcrevendo… leva alguns minutos." : "Resumindo…"} Pode fechar a página que continua sozinho.
      </span>
    );
  } else if (esperando) {
    status = <span className="reu-status">Quem é quem? {r.participantes.length ? `${r.participantes.length} ${r.participantes.length === 1 ? "voz detectada" : "vozes detectadas"}` : "Transcrição sem falantes separados"}.</span>;
  } else if (r.status === "erro") {
    status = <span className="reu-status reu-status--erro">A transcrição não saiu.</span>;
  } else if (!r.nota_ok) {
    status = <span className="reu-status">Sem nota ainda. Clique para criar.</span>;
  } else if (r.resumo_pendente) {
    status = <span className="reu-status">Nota só com a transcrição, sem resumo.</span>;
  } else {
    status = <span className="linha__resumo">{r.destaque || "Nota pronta."}</span>;
  }

  const meta = [dataCurta(r.data), r.duracao].filter(Boolean).join(" · ");

  return (
    <div className="reu-linha" id={`reu-${r.id}`}>
      {pronta || esperando ? (
        <button className="linha reu-linha__principal" onClick={esperando ? alternar : abrir} disabled={Boolean(ocupada)}
          aria-expanded={esperando ? aberta : undefined} title={esperando ? "Revisar falantes" : r.nota_ok ? "Abrir a nota" : "Criar a nota"}>
          <span className="linha__titulo">{titulo}</span>
          <span className="linha__quando">{meta}</span>
          {status}
        </button>
      ) : (
        <div className="linha linha--estatica reu-linha__principal">
          <span className="linha__titulo">{titulo}</span>
          <span className="linha__quando">{meta}</span>
          {status}
        </div>
      )}

      <div className="reu-linha__lado">
        <button
          className="botao-icone"
          aria-label={`Mais opções de ${titulo}`}
          title="Mais opções"
          aria-expanded={aberta}
          aria-controls={idPainel}
          aria-pressed={aberta}
          onClick={alternar}
        >
          <IconeReu.Mais />
        </button>
      </div>

      {etapa && (
        <div
          className="reu-andamento"
          role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={etapa.pct}
          aria-valuetext={etapa.texto}
          aria-label={etapa.texto}
        >
          <span style={{ width: `${etapa.pct}%` }} />
        </div>
      )}

      {erro && (
        <p className="reu-linha__aviso reu-status--erro" role="alert">
          {erro}
        </p>
      )}
      {(r.status === "entrando" || r.status === "gravando") && !ocupada && (
        <p className="reu-linha__aviso">
          <button className="link-seta" onClick={sair}>
            Encerrar captura
          </button>
        </p>
      )}
      {r.status === "erro" && !ocupada && (
        <p className="reu-linha__aviso">
          <span className="reu-status--erro">{r.erro || "A transcrição falhou sem dizer o motivo."}</span>{" "}
          <button className="link-seta" onClick={transcreverDeNovo}>
            Tentar de novo
          </button>
        </p>
      )}
      {pronta && r.resumo_pendente && !ocupada && (
        <p className="reu-linha__aviso">
          <span className="reu-status--erro">{r.resumo_erro ? `O resumo falhou: ${r.resumo_erro}` : "O resumo ainda não foi feito."}</span>{" "}
          <button className="link-seta" onClick={() => resumir()}>
            Tentar de novo
          </button>
        </p>
      )}
      {pronta && !r.nota_ok && r.erro && !erro && <p className="reu-linha__aviso reu-status--erro">{r.erro}</p>}
      {pronta && !r.resumo_pendente && r.resumo_erro && !erro && (
        <p className="reu-linha__aviso">A última tentativa de resumir de novo falhou: {r.resumo_erro} O resumo anterior continua valendo.</p>
      )}
      {temSugestao && !aberta && !ocupada && (
        <p className="reu-linha__aviso">
          Pela conversa, parece que {frase(sugestoes)}.{" "}
          <button className="link-seta" onClick={() => darNomes(sugestoes)}>
            Usar esses nomes
          </button>
        </p>
      )}

      {aberta && esperando && <QuemEQuem id={r.id} erroDoServidor={r.erro} aoConsolidar={identificar} />}
      {aberta && <PainelDaReuniao id={idPainel} r={r} modelos={modelos} ocupada={Boolean(ocupada)} resumir={resumir} darNomes={darNomes} apagar={apagar} />}
    </div>
  );
}

function PainelDaReuniao({
  id,
  r,
  modelos,
  ocupada,
  resumir,
  darNomes,
  apagar,
}: {
  id: string;
  r: ReuniaoNaLista;
  modelos: ModeloNaTela[];
  ocupada: boolean;
  resumir: (modelo?: string) => void;
  darNomes: (falantes: Record<string, string>) => void;
  apagar: () => void;
}) {
  const pronta = r.status === "pronta";
  const [modelo, setModelo] = useState(r.modelo);
  const [nomes, setNomes] = useState<Record<string, string>>(() => ({ ...r.falantes_sugeridos }));
  const mudados = Object.fromEntries(Object.entries(nomes).filter(([de, para]) => para.trim() && para.trim() !== de));

  return (
    <div className="reu-painel" id={id}>
      {pronta && !r.revisar_falantes && r.participantes.length > 0 && (
        <form
          className="reu-painel__secao"
          onSubmit={(e) => {
            e.preventDefault();
            if (Object.keys(mudados).length) darNomes(mudados);
          }}
        >
          <h3 className="reu-rotulo">Quem falou</h3>
          <div className="reu-nomes">
            {r.participantes.map((p) => (
              <label key={p} className="reu-nome">
                <span>{p}</span>
                <input
                  className="chip-campo reu-nome__campo"
                  value={nomes[p] ?? ""}
                  maxLength={60}
                  placeholder="nome da pessoa"
                  aria-label={`Nome de ${p}`}
                  onChange={(e) => setNomes((n) => ({ ...n, [p]: e.target.value }))}
                />
                {r.falantes_sugeridos[p] && <span className="reu-nota">sugerido pela conversa</span>}
              </label>
            ))}
          </div>
          <div className="dialogo__acoes">
            <button className="botao botao--contorno" type="submit" disabled={ocupada || Object.keys(mudados).length === 0}>
              Trocar os nomes
            </button>
          </div>
          <p className="reu-nota">O nome novo entra na transcrição, no resumo e na nota.</p>
        </form>
      )}

      {pronta && (
        <div className="reu-painel__secao">
          <h3 className="reu-rotulo" id={`${id}-resumir`}>
            Resumir de novo
          </h3>
          <div className="reu-modelos__lista" role="radiogroup" aria-labelledby={`${id}-resumir`}>
            {modelos.map((m) => (
              <button key={m.id} className="chip reu-chip" role="radio" aria-checked={m.id === modelo} title={m.descricao} onClick={() => setModelo(m.id)}>
                {m.nome}
              </button>
            ))}
          </div>
          <div className="dialogo__acoes">
            <button className="botao botao--contorno" disabled={ocupada} onClick={() => resumir(modelo)}>
              <IconeReu.Voltar /> Resumir de novo
            </button>
          </div>
          <p className="reu-nota">Se você editou a nota, ela fica como está e o novo resumo sai em outra nota, com “(novo resumo)” no nome.</p>
        </div>
      )}

      <div className="reu-painel__secao">
        <h3 className="reu-rotulo">Apagar</h3>
        <div className="dialogo__acoes">
          <button className="botao botao--perigo" disabled={ocupada} onClick={apagar}>
            <Icone.Lixeira /> Apagar gravação e transcrição
          </button>
        </div>
        <p className="reu-nota">
          {r.nota_ok
            ? "A nota continua nas suas notas; só o áudio e a transcrição guardada somem."
            : pronta
              ? "O áudio e a transcrição guardada somem."
              : r.status === "entrando" || r.status === "gravando"
                ? "O anotador sai da chamada e esta captura é apagada."
                : "Para a reunião e apaga o áudio enviado."}
        </p>
      </div>
    </div>
  );
}
