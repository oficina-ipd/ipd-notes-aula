"use client";
// Grava no navegador: só o microfone, ou a chamada (aba do Meet/Teams/Zoom web
// compartilhada COM áudio) + o seu microfone, misturados num arquivo só.
// Nada de robô entrando na reunião.
import { useCallback, useEffect, useRef, useState } from "react";
import { hms, hojeSP } from "@/reunioes/util";
import { Icone } from "../icones";
import { enviarGravacao } from "./envios";
import "./reunioes.css";

type Fonte = "chamada" | "mic";
type Fase = "preparar" | "gravando" | "pronto";

type Recursos = {
  ctx?: AudioContext;
  fluxos?: MediaStream[];
  gravador?: MediaRecorder;
  pedacos?: Blob[];
  timer?: ReturnType<typeof setInterval>;
  tipo?: string;
};

function tipoSuportado(): string {
  if (typeof MediaRecorder === "undefined") return "";
  for (const t of ["audio/webm;codecs=opus", "audio/webm", "audio/mp4", "audio/ogg;codecs=opus"]) {
    if (MediaRecorder.isTypeSupported(t)) return t;
  }
  return "";
}

/** O que este navegador consegue gravar. */
export function suporteDeGravacao(): { microfone: boolean; chamada: boolean; bloqueado: boolean } {
  if (typeof window === "undefined" || typeof navigator === "undefined") return { microfone: false, chamada: false, bloqueado: false };
  const midia = navigator.mediaDevices;
  const microfone = typeof MediaRecorder !== "undefined" && typeof midia?.getUserMedia === "function" && typeof AudioContext !== "undefined";
  // O site pode proibir o microfone pelo cabeçalho Permissions-Policy; alguns navegadores deixam conferir.
  type ComPolitica = Document & { featurePolicy?: { allowsFeature?: (nome: string) => boolean } };
  const politica = (document as ComPolitica).featurePolicy;
  const bloqueado = microfone && typeof politica?.allowsFeature === "function" && politica.allowsFeature("microphone") === false;
  return { microfone: microfone && !bloqueado, chamada: microfone && !bloqueado && typeof midia?.getDisplayMedia === "function", bloqueado };
}

function mensagemDoErro(e: unknown): string {
  const nome = e instanceof Error ? e.name : "";
  if (nome === "NotAllowedError" || nome === "SecurityError") {
    return "Permissão negada. Libere o microfone (e o compartilhamento da aba) no navegador e tente de novo.";
  }
  if (nome === "NotFoundError") return "Não achei nenhum microfone neste aparelho.";
  if (nome === "NotReadableError") return "O microfone está em uso por outro programa. Feche-o e tente de novo.";
  return e instanceof Error && e.message ? e.message : "Não deu para começar a gravar.";
}

export function Gravador({ modelo, nomeDoModelo, aoFechar }: { modelo: string; nomeDoModelo: string; aoFechar: () => void }) {
  const [suporte] = useState(suporteDeGravacao);
  const [fonte, setFonte] = useState<Fonte>(suporte.chamada ? "chamada" : "mic");
  const [nome, setNome] = useState("");
  const [fase, setFase] = useState<Fase>("preparar");
  const [segundos, setSegundos] = useState(0);
  const [nivel, setNivel] = useState(0);
  const [erro, setErro] = useState("");
  const [aviso, setAviso] = useState("");
  const [abrindo, setAbrindo] = useState(false);
  const recursos = useRef<Recursos>({});
  // o que vale na hora de sair da tela (o efeito de limpeza não enxerga o estado mais novo)
  const agora = useRef<{ fase: Fase; nome: string; modelo: string; fonte: Fonte }>({ fase: "preparar", nome: "", modelo, fonte });
  agora.current = { fase, nome, modelo, fonte };
  /** true depois de "Enviar" ou "Descartar": a gravação já teve destino. */
  const resolvida = useRef(false);

  const arquivoFinal = useCallback((): File | null => {
    const r = recursos.current;
    if (!r.pedacos?.length) return null;
    const tipo = r.tipo || "audio/webm";
    const ext = tipo.includes("mp4") ? "m4a" : tipo.includes("ogg") ? "ogg" : "webm";
    const base = `${agora.current.nome.trim() || "reunião"} ${hojeSP()}`.replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ");
    return new File(r.pedacos, `${base}.${ext}`, { type: tipo.split(";")[0] });
  }, []);

  /** Solta microfone, aba e contador. */
  const soltar = useCallback(() => {
    const r = recursos.current;
    if (r.timer) clearInterval(r.timer);
    r.fluxos?.forEach((f) => f.getTracks().forEach((t) => t.stop()));
    void r.ctx?.close().catch(() => {});
    window.onbeforeunload = null;
  }, []);

  /** Para de gravar. `depois` roda quando o último pedaço do áudio já chegou. */
  const parar = useCallback(
    (depois: () => void) => {
      const g = recursos.current.gravador;
      if (g && g.state !== "inactive") {
        g.onstop = () => {
          soltar();
          depois();
        };
        g.stop();
      } else {
        soltar();
        depois();
      }
    },
    [soltar],
  );

  // Saiu da tela com gravação na mão (trocou de nota, atalho de teclado…): em vez
  // de perder a reunião, termina e envia. Só o botão "Descartar" joga fora.
  useEffect(
    () => () => {
      const { fase: f, modelo: m } = agora.current;
      if (f === "preparar" || resolvida.current) return soltar();
      parar(() => {
        const arquivo = arquivoFinal();
        recursos.current = {};
        if (arquivo) enviarGravacao(arquivo, m, agora.current.fonte === "mic");
      });
    },
    [parar, soltar, arquivoFinal],
  );

  async function comecar() {
    setErro("");
    setAviso("");
    setAbrindo(true);
    const fluxos: MediaStream[] = [];
    let ctx: AudioContext | undefined;
    try {
      ctx = new AudioContext(); // criado ainda dentro do clique, para o navegador deixar o som passar
      const chamada = fonte === "chamada";
      const mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: chamada, noiseSuppression: chamada } });
      fluxos.push(mic);
      if (ctx.state === "suspended") await ctx.resume().catch(() => {});
      const destino = ctx.createMediaStreamDestination();
      const analisador = ctx.createAnalyser();
      analisador.fftSize = 512;
      ctx.createMediaStreamSource(mic).connect(destino);
      ctx.createMediaStreamSource(mic).connect(analisador);
      if (fonte === "chamada") {
        // systemAudio e selfBrowserSurface ainda não estão nos tipos do TypeScript
        const opcoes = { video: true, audio: true, systemAudio: "include", selfBrowserSurface: "exclude" } as DisplayMediaStreamOptions;
        const tela = await navigator.mediaDevices.getDisplayMedia(opcoes);
        fluxos.push(tela);
        tela.getVideoTracks().forEach((t) => t.stop()); // só queremos o som
        const trilhas = tela.getAudioTracks();
        if (!trilhas.length) {
          setAviso("O compartilhamento veio sem áudio: ao escolher a aba, marque “Compartilhar áudio da guia”. Gravando só o microfone.");
        } else {
          const som = new MediaStream(trilhas);
          ctx.createMediaStreamSource(som).connect(destino);
          ctx.createMediaStreamSource(som).connect(analisador);
          trilhas[0].addEventListener("ended", () => terminar());
        }
      }
      const tipo = tipoSuportado();
      const gravador = new MediaRecorder(destino.stream, tipo ? { mimeType: tipo, audioBitsPerSecond: 48000 } : undefined);
      const pedacos: Blob[] = [];
      gravador.ondataavailable = (e) => {
        if (e.data.size) pedacos.push(e.data);
      };
      gravador.start(5000);
      const inicio = Date.now();
      const dados = new Uint8Array(analisador.frequencyBinCount);
      const timer = setInterval(() => {
        setSegundos(Math.floor((Date.now() - inicio) / 1000));
        analisador.getByteTimeDomainData(dados);
        let pico = 0;
        for (const v of dados) pico = Math.max(pico, Math.abs(v - 128));
        setNivel(Math.min(1, pico / 64));
      }, 120);
      recursos.current = { ctx, fluxos, gravador, pedacos, timer, tipo: tipo || gravador.mimeType };
      setSegundos(0);
      setFase("gravando");
      window.onbeforeunload = () => "A gravação ainda não foi enviada.";
    } catch (e) {
      fluxos.forEach((f) => f.getTracks().forEach((t) => t.stop()));
      void ctx?.close().catch(() => {});
      setErro(mensagemDoErro(e));
    } finally {
      setAbrindo(false);
    }
  }

  function terminar() {
    if (agora.current.fase !== "gravando") return;
    parar(() => {
      setNivel(0);
      setFase("pronto");
      // a gravação ainda está só nesta aba
      window.onbeforeunload = () => "A gravação ainda não foi enviada.";
    });
  }

  function enviar() {
    const arquivo = arquivoFinal();
    resolvida.current = true;
    recursos.current = {};
    window.onbeforeunload = null;
    if (arquivo) enviarGravacao(arquivo, modelo, fonte === "mic");
    aoFechar();
  }

  function descartar() {
    if (segundos >= 60 && !window.confirm("Descartar esta gravação? Ela não foi enviada e não dá para recuperar.")) return;
    resolvida.current = true;
    recursos.current = {};
    window.onbeforeunload = null;
    aoFechar();
  }

  function baixar() {
    const arquivo = arquivoFinal();
    if (!arquivo) return;
    const url = URL.createObjectURL(arquivo);
    const a = Object.assign(document.createElement("a"), { href: url, download: arquivo.name });
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 5000);
  }

  const fecharSeLivre = () => {
    if (fase === "preparar" && !abrindo) aoFechar();
  };

  return (
    <div className="veu" onMouseDown={(e) => e.target === e.currentTarget && fecharSeLivre()} onKeyDown={(e) => e.key === "Escape" && fecharSeLivre()}>
      <div className="dialogo" role="dialog" aria-modal="true" aria-labelledby="reu-gravador-titulo">
        <div className="dialogo__cabeca">
          <div>
            <h2 className="dialogo__titulo" id="reu-gravador-titulo">
              Gravar reunião
            </h2>
            {fase === "preparar" && <p className="dialogo__texto">Avise quem está na conversa que você vai gravar. A gravação fica só na sua conta.</p>}
          </div>
          {fase === "preparar" && (
            <button className="botao-icone" aria-label="Fechar" onClick={aoFechar} disabled={abrindo}>
              <Icone.Fechar />
            </button>
          )}
        </div>

        {fase === "preparar" && (
          <>
            <div className="reu-opcoes" role="radiogroup" aria-label="O que gravar">
              <button
                className="reu-opcao"
                role="radio"
                aria-checked={fonte === "chamada"}
                disabled={!suporte.chamada}
                onClick={() => setFonte("chamada")}
                autoFocus={suporte.chamada}
              >
                <span className="reu-opcao__titulo">Chamada no navegador + meu microfone</span>
                <span className="reu-opcao__texto">
                  {suporte.chamada
                    ? "Para Meet, Teams ou Zoom abertos no navegador. Escolha a aba da chamada e marque “Compartilhar áudio da guia”. Funciona no Chrome e no Edge."
                    : "Este navegador não compartilha o som de uma aba. Use o Chrome ou o Edge no computador."}
                </span>
              </button>
              <button className="reu-opcao" role="radio" aria-checked={fonte === "mic"} onClick={() => setFonte("mic")} autoFocus={!suporte.chamada}>
                <span className="reu-opcao__titulo">Só o microfone</span>
                <span className="reu-opcao__texto">Reunião presencial, ou chamada no viva-voz.</span>
              </button>
            </div>
            <label className="campo reu-campo">
              <span className="rotulo">Com quem ou sobre o quê</span>
              <input placeholder="ex.: padaria do Carlos" value={nome} maxLength={80} onChange={(e) => setNome(e.target.value)} />
            </label>
            <p className="reu-nota">Resumo no modelo {nomeDoModelo}. O título definitivo sai do resumo.</p>
            {erro && (
              <p className="reu-erro" role="alert">
                {erro}
              </p>
            )}
            <div className="dialogo__acoes">
              <button className="botao" onClick={() => void comecar()} disabled={abrindo}>
                <span className="reu-ponto" aria-hidden="true" /> {abrindo ? "Pedindo permissão…" : "Começar a gravar"}
              </button>
              <button className="botao botao--contorno" onClick={aoFechar} disabled={abrindo}>
                Cancelar
              </button>
            </div>
          </>
        )}

        {fase === "gravando" && (
          <>
            <p className="reu-cronometro" role="timer" aria-label={`Gravando há ${hms(segundos)}`}>
              <span className="reu-ponto reu-ponto--vivo" aria-hidden="true" /> {hms(segundos)}
            </p>
            <div className="reu-nivel" role="img" aria-label="Nível do som">
              <span style={{ width: `${Math.round(nivel * 100)}%` }} />
            </div>
            <p className="dialogo__texto">Pode trocar de aba e minimizar a janela, mas não feche esta aba: a gravação está aqui até você enviar.</p>
            {aviso && (
              <p className="reu-erro" role="status">
                {aviso}
              </p>
            )}
            <div className="dialogo__acoes">
              <button className="botao" onClick={terminar} autoFocus>
                Terminar
              </button>
            </div>
          </>
        )}

        {fase === "pronto" && (
          <>
            <p className="reu-cronometro">{hms(segundos)}</p>
            <p className="dialogo__texto">Gravado. Envie para virar nota: a transcrição e o resumo saem sozinhos em alguns minutos.</p>
            <div className="dialogo__acoes">
              <button className="botao" onClick={enviar} autoFocus>
                Enviar
              </button>
              <button className="botao botao--contorno" onClick={baixar}>
                Baixar cópia
              </button>
              <button className="botao botao--contorno" onClick={descartar}>
                Descartar
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
