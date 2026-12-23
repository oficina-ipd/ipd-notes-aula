"use client";

import { useEffect, useRef, useState } from "react";
import { api, ErroApi } from "./api";
import { Icone } from "./icones";
import {
  ESPERA_VOLTA_MS,
  aoVoltarATela,
  audioUtil,
  depoisDaEspera,
  faixaDoTrack,
  gravadorDoEstado,
  pedacoEhNovo,
  segundosVisiveis,
  textoComCorte,
} from "@/voz/microfone-tela";

type Fase = "pronto" | "gravando" | "guardando";

export type FalaSalva = (caminho: string, pasta: string, reconhecida: boolean, cortada?: boolean) => void;

type Bolsa = {
  fluxo?: MediaStream;
  gravador?: MediaRecorder;
  pedacos?: Blob[];
  timer?: ReturnType<typeof setInterval>;
  ctx?: AudioContext;
  wake?: WakeLockSentinel;
  inicio?: number;
  ultimoTick?: number;
  escondidoMs?: number;
  estaEscondido?: boolean;
  telaSumiu?: boolean;
  flush?: boolean;
  comFatias?: boolean;
  ultimoVisivel?: number;
  espera?: number;
  resolverParada?: () => void;
};

const AVISO_VAZIO = "A tela bloqueou e o microfone parou antes de eu ouvir. Toque para gravar de novo.";

function tipoSuportado(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/mp4", "audio/webm", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

function esperar(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function relogio(segundos: number) {
  const m = Math.floor(segundos / 60);
  const s = segundos % 60;
  return `${m}:${String(s).padStart(2, "0")}`;
}

/** Pede a tela acesa no mesmo toque do microfone. Se o sistema soltar, o ouvinte tenta de novo. */
function pedirTelaAcesa(bolsa: Bolsa, aoSoltar: () => void): Promise<boolean> {
  if (bolsa.wake && !bolsa.wake.released) return Promise.resolve(true);
  if (!("wakeLock" in navigator) || !navigator.wakeLock) return Promise.resolve(false);
  return navigator.wakeLock
    .request("screen")
    .then((sentinel) => {
      bolsa.wake = sentinel;
      sentinel.addEventListener("release", () => {
        if (bolsa.wake !== sentinel) return;
        bolsa.wake = undefined;
        aoSoltar();
      });
      return true;
    })
    .catch(() => false);
}

async function soltarTela(bolsa: Bolsa) {
  const wake = bolsa.wake;
  bolsa.wake = undefined;
  try {
    await wake?.release();
  } catch {
    /* já tinha soltado */
  }
}

/** O pedido de flush também dispara um pedaço. Esse pedaço é áudio velho, não prova que o microfone voltou. */
function pedirUltimoPedaco(bolsa: Bolsa) {
  bolsa.flush = true;
  try {
    bolsa.gravador?.requestData();
  } catch {
    bolsa.flush = false;
    return;
  }
  window.setTimeout(() => {
    bolsa.flush = false;
  }, 400);
}

function pararTrilha(bolsa: Bolsa) {
  if (bolsa.timer) clearInterval(bolsa.timer);
  bolsa.timer = undefined;
  bolsa.fluxo?.getTracks().forEach((t) => t.stop());
  bolsa.fluxo = undefined;
  void bolsa.ctx?.close().catch(() => {});
  bolsa.ctx = undefined;
  void soltarTela(bolsa);
}

export function Microfone({
  aoSalvar,
  aoTexto,
  grande = false,
}: {
  aoSalvar?: FalaSalva;
  /** Dentro de uma nota: o texto falado entra nela, em vez de abrir uma nota nova. */
  aoTexto?: (texto: string, cortada: boolean) => void | Promise<void>;
  grande?: boolean;
}) {
  const [fase, setFase] = useState<Fase>("pronto");
  const [segundos, setSegundos] = useState(0);
  const [nivel, setNivel] = useState(0);
  const [erro, setErro] = useState("");
  const [telaAcordada, setTelaAcordada] = useState(false);
  const [checando, setChecando] = useState(false);
  const [pode] = useState(() => typeof window === "undefined" || (typeof MediaRecorder !== "undefined" && !!navigator.mediaDevices?.getUserMedia));
  const bolsa = useRef<Bolsa>({});
  const ocupado = useRef(false);
  const faseRef = useRef<Fase>("pronto");
  const concluirRef = useRef<(cortada: boolean) => Promise<void>>(async () => {});
  const conferirRef = useRef<() => void>(() => {});
  const aoSoltarRef = useRef<() => void>(() => {});
  const cartao = useRef<HTMLDivElement | null>(null);
  // Na nota: quando o cartão sobe e sai da tela, fica só um botão pequeno no topo.
  const [encolhido, setEncolhido] = useState(false);

  useEffect(() => {
    const el = cartao.current;
    const rolagem = el?.closest(".rolagem");
    if (!el || !rolagem || !aoTexto || typeof IntersectionObserver === "undefined") return;
    const olho = new IntersectionObserver(
      ([e]) => {
        const topo = e.rootBounds?.top ?? 0;
        setEncolhido(!e.isIntersecting && e.boundingClientRect.bottom <= topo + 1);
      },
      { root: rolagem },
    );
    olho.observe(el);
    return () => olho.disconnect();
  }, [pode, !!aoTexto]);

  function mudarFase(proxima: Fase) {
    faseRef.current = proxima;
    setFase(proxima);
  }

  aoSoltarRef.current = () => {
    if (faseRef.current === "gravando" && document.visibilityState === "visible") {
      void pedirTelaAcesa(bolsa.current, () => aoSoltarRef.current()).then(setTelaAcordada);
    }
  };

  conferirRef.current = () => {
    const marco = Date.now();
    const token = (bolsa.current.espera = (bolsa.current.espera ?? 0) + 1);
    setChecando(true);
    window.setTimeout(() => {
      if (bolsa.current.espera !== token || faseRef.current !== "gravando") return;
      setChecando(false);
      const decisao = depoisDaEspera({
        faixa: faixaDoTrack(bolsa.current.fluxo?.getAudioTracks()[0]),
        gravador: gravadorDoEstado(bolsa.current.gravador?.state),
        chegouAudioNovo: pedacoEhNovo(bolsa.current.ultimoVisivel, marco),
        exigePedaco: bolsa.current.comFatias === true,
      });
      if (decisao === "cortar") void concluirRef.current(true);
    }, ESPERA_VOLTA_MS);
  };

  async function concluir(cortada: boolean) {
    if (ocupado.current || faseRef.current !== "gravando") return;
    ocupado.current = true;
    setChecando(false);
    mudarFase("guardando");
    setErro("");
    const g = bolsa.current.gravador;
    const pedacos = bolsa.current.pedacos ?? [];
    const arquivo = await new Promise<Blob>((resolve) => {
      const pronto = () => resolve(new Blob(pedacos, { type: g?.mimeType || "audio/webm" }));
      if (g && g.state !== "inactive") {
        bolsa.current.resolverParada = pronto;
        try {
          g.stop();
        } catch {
          bolsa.current.resolverParada = undefined;
          pronto();
        }
        window.setTimeout(() => {
          if (bolsa.current.resolverParada) {
            bolsa.current.resolverParada = undefined;
            pronto();
          }
        }, 2500);
      } else pronto();
    });
    pararTrilha(bolsa.current);
    bolsa.current.gravador = undefined;
    bolsa.current.pedacos = undefined;
    try {
      if (cortada && !audioUtil(arquivo.size)) {
        setErro(AVISO_VAZIO);
        return;
      }
      const { id } = await api.comecarFala(arquivo);
      let texto = "";
      for (let i = 0; i < 40; i++) {
        const olhar = await api.olharFala(id);
        if (olhar.estado === "pronta" && olhar.texto) {
          texto = olhar.texto;
          break;
        }
        if (olhar.estado === "erro") throw new ErroApi(olhar.erro || "A transcrição falhou.", 400, "voz");
        await esperar(1500);
      }
      if (!texto) throw new ErroApi("Demorou demais para entender. Tente um áudio mais curto.", 408, "voz");
      if (aoTexto) {
        await aoTexto(texto, cortada);
      } else {
        const salva = await api.guardarFala(cortada ? textoComCorte(texto) : texto);
        aoSalvar?.(salva.nota.caminho, salva.pasta, salva.reconhecida, cortada);
      }
    } catch (e) {
      setErro(e instanceof Error ? e.message : "Não deu para guardar a nota.");
    } finally {
      ocupado.current = false;
      mudarFase("pronto");
      setNivel(0);
      setTelaAcordada(false);
    }
  }

  concluirRef.current = concluir;

  useEffect(() => {
    const esconder = () => {
      if (faseRef.current !== "gravando" || bolsa.current.estaEscondido) return;
      bolsa.current.estaEscondido = true;
      bolsa.current.telaSumiu = true;
      pedirUltimoPedaco(bolsa.current);
    };
    const mostrar = () => {
      if (faseRef.current !== "gravando" || !bolsa.current.estaEscondido) return;
      bolsa.current.estaEscondido = false;
      void pedirTelaAcesa(bolsa.current, () => aoSoltarRef.current()).then(setTelaAcordada);
      const decisao = aoVoltarATela({
        faixa: faixaDoTrack(bolsa.current.fluxo?.getAudioTracks()[0]),
        gravador: gravadorDoEstado(bolsa.current.gravador?.state),
      });
      if (decisao === "cortar") {
        void concluirRef.current(true);
        return;
      }
      conferirRef.current();
    };
    const aoVisibilidade = () => {
      if (document.visibilityState === "hidden") esconder();
      else mostrar();
    };
    document.addEventListener("visibilitychange", aoVisibilidade);
    window.addEventListener("pagehide", esconder);
    window.addEventListener("pageshow", mostrar);
    return () => {
      document.removeEventListener("visibilitychange", aoVisibilidade);
      window.removeEventListener("pagehide", esconder);
      window.removeEventListener("pageshow", mostrar);
      faseRef.current = "pronto";
      bolsa.current.resolverParada = () => {};
      pararTrilha(bolsa.current);
    };
  }, []);

  async function comecar() {
    if (ocupado.current || faseRef.current !== "pronto") return;
    setErro("");
    const tela = pedirTelaAcesa(bolsa.current, () => aoSoltarRef.current());
    const pedacos: Blob[] = [];
    let ctx: AudioContext | undefined;
    let fluxo: MediaStream | undefined;
    try {
      ctx = new AudioContext();
      fluxo = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      const tipo = tipoSuportado();
      const analisador = ctx.createAnalyser();
      analisador.fftSize = 256;
      ctx.createMediaStreamSource(fluxo).connect(analisador);
      // No iPhone o gravador precisa do microfone direto. O áudio que passa pelo mixer do navegador sai mudo.
      let gravador: MediaRecorder;
      try {
        gravador = new MediaRecorder(fluxo, tipo ? { mimeType: tipo, audioBitsPerSecond: 32_000 } : undefined);
      } catch {
        gravador = new MediaRecorder(fluxo);
      }
      gravador.ondataavailable = (e) => {
        if (!e.data.size) return;
        pedacos.push(e.data);
        if (bolsa.current.flush) {
          bolsa.current.flush = false;
          return;
        }
        if (document.visibilityState === "visible") {
          bolsa.current.ultimoVisivel = Date.now();
          bolsa.current.telaSumiu = false;
        }
      };
      gravador.onstop = () => {
        const resolver = bolsa.current.resolverParada;
        if (resolver) {
          bolsa.current.resolverParada = undefined;
          resolver();
          return;
        }
        if (faseRef.current === "gravando") void concluirRef.current(true);
      };
      fluxo.getAudioTracks()[0]?.addEventListener("ended", () => {
        if (faseRef.current === "gravando") void concluirRef.current(true);
      });
      let comFatias = true;
      try {
        gravador.start(1000);
      } catch {
        comFatias = false;
        gravador.start();
      }
      const inicio = Date.now();
      const dados = new Uint8Array(analisador.frequencyBinCount);
      const atual = bolsa.current;
      atual.fluxo = fluxo;
      atual.gravador = gravador;
      atual.pedacos = pedacos;
      atual.ctx = ctx;
      atual.inicio = inicio;
      atual.ultimoTick = inicio;
      atual.escondidoMs = 0;
      atual.estaEscondido = false;
      atual.telaSumiu = false;
      atual.comFatias = comFatias;
      atual.ultimoVisivel = undefined;
      const timer = setInterval(() => {
        if (faseRef.current !== "gravando") return;
        const agora = Date.now();
        const pulo = agora - (atual.ultimoTick ?? agora);
        atual.ultimoTick = agora;
        // Com a tela apagada o relógio congela e, ao voltar, pula os minutos. Esse pulo não é áudio.
        if (pulo > 2500) {
          atual.escondidoMs = (atual.escondidoMs ?? 0) + pulo;
          if (!atual.telaSumiu) {
            atual.telaSumiu = true;
            pedirUltimoPedaco(atual);
            conferirRef.current();
          }
        }
        const s = segundosVisiveis(inicio, agora, atual.escondidoMs ?? 0);
        setSegundos(s);
        analisador.getByteTimeDomainData(dados);
        let pico = 0;
        for (const v of dados) pico = Math.max(pico, Math.abs(v - 128));
        setNivel(Math.min(1, pico / 48));
        if (s >= 8 * 60) void concluirRef.current(false);
      }, 150);
      atual.timer = timer;
      setSegundos(0);
      setChecando(false);
      mudarFase("gravando");
      void tela.then((ok) => {
        if (faseRef.current !== "gravando") return;
        const segue = ok && !!bolsa.current.wake && !bolsa.current.wake.released;
        if (segue) {
          setTelaAcordada(true);
          return;
        }
        void pedirTelaAcesa(bolsa.current, () => aoSoltarRef.current()).then((deNovo) => {
          if (faseRef.current === "gravando") setTelaAcordada(deNovo);
        });
      });
    } catch (e) {
      fluxo?.getTracks().forEach((t) => t.stop());
      void ctx?.close().catch(() => {});
      void soltarTela(bolsa.current);
      const nome = e instanceof Error ? e.name : "";
      setErro(nome === "NotAllowedError" || nome === "SecurityError" ? "Libere o microfone neste aparelho e toque de novo." : "Não consegui abrir o microfone.");
    }
  }

  if (!pode) return null;

  const gravando = fase === "gravando";
  const guardando = fase === "guardando";
  const titulo = guardando ? "Entendendo e guardando…" : checando ? "A tela bloqueou" : gravando ? "Pode falar" : aoTexto ? "Comece a gravar" : "Falar uma nota";
  const apoio = erro
    ? erro
    : guardando
      ? "O áudio não fica salvo. Só entra o texto."
      : checando
        ? "Se o microfone tiver parado, eu guardo só o que deu até ali."
        : gravando
          ? `${relogio(segundos)} · toque para guardar. ${telaAcordada ? "A tela fica acesa." : "Não deixe a tela apagar."}`
          : aoTexto
            ? "Toque e fale. Eu organizo as suas ideias e escrevo aqui na nota."
            : "Toque, fale do projeto e toque de novo. A nota cai na pasta.";

  const tocar = () => (gravando ? void concluir(bolsa.current.telaSumiu === true) : void comecar());
  const rotuloBotao = gravando ? "Parar e guardar a nota" : "Gravar uma nota pelo microfone";
  const mini = guardando ? "Guardando…" : gravando ? `${relogio(segundos)} · parar` : erro ? "Microfone" : "Gravar";

  return (
    <>
      {aoTexto && (
        <div className="falar-mini">
          {encolhido && (
            <button
              type="button"
              className={`falar-mini__botao${gravando ? " falar-mini__botao--gravando" : ""}`}
              onClick={tocar}
              disabled={guardando}
              aria-label={rotuloBotao}
              title={erro || undefined}
            >
              <span className="falar-mini__icone">{gravando ? <span className="falar__parar" /> : <Icone.Microfone tamanho={16} />}</span>
              <span>{mini}</span>
              {gravando && !checando && <span className="falar__ponto" />}
            </button>
          )}
        </div>
      )}
      <div ref={cartao} className={`falar${gravando ? " falar--gravando" : ""}${grande ? " falar--grande" : ""}`}>
        <button
          type="button"
          className="falar__botao"
          onClick={tocar}
          disabled={guardando}
          aria-label={rotuloBotao}
        >
          {gravando ? <span className="falar__parar" /> : <Icone.Microfone tamanho={26} />}
        </button>
        <div className="falar__texto">
          <span className="falar__titulo">
            {titulo}
            {gravando && !checando && <span className="falar__ponto" />}
          </span>
          <span className={`falar__apoio${erro ? " falar__apoio--erro" : ""}`} aria-live="polite">
            {apoio}
          </span>
          {gravando && !checando && (
            <span className="falar__nivel" aria-hidden="true">
              <span style={{ width: `${Math.max(8, Math.round(nivel * 100))}%` }} />
            </span>
          )}
        </div>
      </div>
    </>
  );
}
