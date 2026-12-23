"use client";
// Barra com o áudio da reunião, mostrada na nota que tem `reuniao: <id>` no
// cabeçalho. Clicar num horário `hh:mm:ss` do texto pula o áudio para lá.
// Se o áudio não existe mais, sobra uma linha discreta e a nota segue normal.
import { useCallback, useEffect, useRef, useState } from "react";
import type { DetalheDaReuniao, RecorteCriado, RecorteDoDono } from "@/reunioes/tipos";
import { hms } from "@/reunioes/util";
import { ErroDeReunioes, apiReunioes, mensagemDoErro } from "./api";
import { enviarTrecho, prepararCorte, type Corte } from "./cortarTrecho";
import { IconeReu } from "./icones";
import "./reunioes.css";

const VELOCIDADES = [1, 1.25, 1.5, 2];
const HORARIO = /^\d{2}:\d{2}:\d{2}$/;
const RENOVACOES_MAXIMAS = 3;

type Estado =
  | { fase: "carregando" }
  | { fase: "pronto"; detalhe: DetalheDaReuniao; audio: string }
  | { fase: "sem"; motivo: string; podeTentar: boolean };

type Recorte =
  | { fase: "criando"; texto: string }
  | { fase: "pronto"; link: string; token: string; copiado: boolean; segundos: number }
  | { fase: "cancelado" }
  | { fase: "erro"; texto: string };

const diaDe = (iso: string) => (iso ? new Date(iso).toLocaleDateString("pt-BR") : "");

export function PlayerDaReuniao({ reuniaoId }: { reuniaoId: string }) {
  const [estado, setEstado] = useState<Estado>({ fase: "carregando" });
  const [tocando, setTocando] = useState(false);
  const [tempo, setTempo] = useState(0);
  const [duracao, setDuracao] = useState(0);
  const [velocidade, setVelocidade] = useState(1);
  const [recorte, setRecorte] = useState<Recorte | null>(null);
  /** Links de recorte desta reunião; null = lista fechada. */
  const [links, setLinks] = useState<RecorteDoDono[] | null>(null);
  const [linksErro, setLinksErro] = useState("");
  const [cancelando, setCancelando] = useState<string | null>(null);
  const audio = useRef<HTMLAudioElement>(null);
  /** Onde continuar depois de trocar o link do áudio (links assinados vencem). */
  const retomar = useRef<{ tempo: number; tocar: boolean } | null>(null);
  const renovacoes = useRef(0);
  const velocidadeRef = useRef(1);
  velocidadeRef.current = velocidade;

  const carregar = useCallback(
    async (vivo: () => boolean = () => true) => {
      try {
        const d = await apiReunioes.detalhe(reuniaoId);
        if (!vivo()) return;
        if (d.audio) setEstado({ fase: "pronto", detalhe: d, audio: d.audio });
        else {
          setEstado({
            fase: "sem",
            motivo: d.reuniao.audio_apagado
              ? "O áudio desta reunião já foi apagado. A transcrição continua aqui na nota."
              : "O áudio desta reunião não está disponível.",
            podeTentar: false,
          });
        }
      } catch (e) {
        if (!vivo()) return;
        const status = e instanceof ErroDeReunioes ? e.status : 0;
        if (status === 404) setEstado({ fase: "sem", motivo: "A gravação desta reunião não existe mais. A nota continua aqui.", podeTentar: false });
        else if (status === 400) setEstado({ fase: "sem", motivo: "O áudio das reuniões só toca no modo online.", podeTentar: false });
        else setEstado({ fase: "sem", motivo: "Não consegui carregar o áudio desta reunião.", podeTentar: true });
      }
    },
    [reuniaoId],
  );

  useEffect(() => {
    let vivo = true;
    setEstado({ fase: "carregando" });
    setTempo(0);
    setDuracao(0);
    setTocando(false);
    setRecorte(null);
    setLinks(null);
    setLinksErro("");
    retomar.current = null;
    renovacoes.current = 0;
    void carregar(() => vivo);
    return () => {
      vivo = false;
    };
  }, [carregar]);

  const duracaoGuardada = estado.fase === "pronto" ? (estado.detalhe.reuniao.duracao_seg ?? 0) : 0;
  // gravação feita no navegador (webm) costuma vir sem duração no arquivo: vale a da transcrição
  const total = duracao || duracaoGuardada;

  const pular = useCallback((segundos: number, tocar: boolean) => {
    const a = audio.current;
    if (!a) return;
    const alvo = Math.max(0, segundos);
    try {
      a.currentTime = alvo;
    } catch {
      /* o navegador ainda não deixa posicionar: tenta ao tocar */
    }
    setTempo(alvo);
    if (tocar) void a.play().catch(() => {});
  }, []);

  // Clique num horário `hh:mm:ss` dentro do texto da nota: pula o áudio para lá.
  const pronto = estado.fase === "pronto";
  useEffect(() => {
    if (!pronto) return;
    const clique = (e: MouseEvent) => {
      const codigo = e.target instanceof Element ? e.target.closest("code") : null;
      if (!codigo || !codigo.closest(".conteudo")) return;
      const texto = (codigo.textContent ?? "").trim();
      if (!HORARIO.test(texto)) return;
      const [h, m, s] = texto.split(":").map(Number);
      pular(h * 3600 + m * 60 + s, true);
    };
    document.addEventListener("click", clique);
    document.documentElement.classList.add("reu-com-audio");
    return () => {
      document.removeEventListener("click", clique);
      document.documentElement.classList.remove("reu-com-audio");
    };
  }, [pronto, pular]);

  function aoCarregarAudio() {
    const a = audio.current;
    if (!a) return;
    if (Number.isFinite(a.duration) && a.duration > 0) setDuracao(a.duration);
    a.playbackRate = velocidadeRef.current;
    const r = retomar.current;
    if (r) {
      retomar.current = null;
      pular(r.tempo, r.tocar);
    }
  }

  /** O link assinado venceu (ou a rede caiu): pede outro e continua de onde estava. */
  function aoFalharAudio() {
    const a = audio.current;
    if (renovacoes.current >= RENOVACOES_MAXIMAS) {
      setEstado({ fase: "sem", motivo: "Não consegui tocar o áudio desta reunião.", podeTentar: true });
      return;
    }
    renovacoes.current++;
    retomar.current = { tempo: a?.currentTime ?? tempo, tocar: tocando };
    void carregar();
  }

  function alternarTocar() {
    const a = audio.current;
    if (!a) return;
    if (a.paused) void a.play().catch(() => {});
    else a.pause();
  }

  function trocarVelocidade() {
    const proxima = VELOCIDADES[(VELOCIDADES.indexOf(velocidade) + 1) % VELOCIDADES.length];
    setVelocidade(proxima);
    if (audio.current) audio.current.playbackRate = proxima;
  }

  /**
   * Cria o recorte: o servidor reserva o link, este navegador corta só o trecho
   * (toca escondido, sem som), envia o áudio pequeno e o servidor confere. A página
   * pública nunca recebe a gravação inteira.
   */
  async function criarRecorte() {
    if (estado.fase !== "pronto") return;
    const momento = Math.floor(audio.current?.currentTime ?? tempo);
    let corte: Corte;
    try {
      corte = prepararCorte(estado.audio); // ainda dentro do clique
    } catch (e) {
      setRecorte({ fase: "erro", texto: mensagemDoErro(e, "Não deu para criar o recorte.") });
      return;
    }
    setRecorte({ fase: "criando", texto: "Preparando o recorte…" });
    const criado: { atual: RecorteCriado | null } = { atual: null };
    const feito = (async () => {
      const c = await apiReunioes.recortar(reuniaoId, momento);
      criado.atual = c;
      const segundos = Math.round(c.fim - c.inicio);
      const andamento = (s: number) => setRecorte({ fase: "criando", texto: `Recortando o áudio: ${Math.floor(s)} de ${segundos} s` });
      andamento(0);
      const wav = await corte.cortar(c.inicio, c.fim, andamento);
      setRecorte({ fase: "criando", texto: "Guardando o trecho…" });
      await enviarTrecho(c.envio.url, wav);
      return apiReunioes.confirmarRecorte(reuniaoId, c.token);
    })();
    let copiado = false;
    try {
      // O Safari só deixa copiar dentro do clique: recebe a promessa do texto, não o texto.
      if (typeof ClipboardItem !== "undefined" && navigator.clipboard?.write) {
        await navigator.clipboard.write([new ClipboardItem({ "text/plain": feito.then((r) => new Blob([r.link], { type: "text/plain" })) })]);
        copiado = true;
      }
    } catch {
      /* tenta do jeito simples logo abaixo */
    }
    try {
      const pronto = await feito;
      if (!copiado) {
        try {
          await navigator.clipboard.writeText(pronto.link);
          copiado = true;
        } catch {
          /* sem área de transferência: o link aparece na barra para copiar à mão */
        }
      }
      setRecorte({ fase: "pronto", link: pronto.link, token: pronto.token, copiado, segundos: Math.round(pronto.fim - pronto.inicio) });
      if (links) void carregarLinks();
    } catch (e) {
      // não deixa link sem áudio para trás
      if (criado.atual) void apiReunioes.cancelarRecorte(reuniaoId, criado.atual.token).catch(() => {});
      setRecorte({ fase: "erro", texto: mensagemDoErro(e, "Não deu para criar o recorte.") });
    } finally {
      corte.fechar();
    }
  }

  async function carregarLinks() {
    setLinksErro("");
    try {
      setLinks((await apiReunioes.recortes(reuniaoId)).recortes);
    } catch (e) {
      setLinks([]);
      setLinksErro(mensagemDoErro(e, "Não consegui listar os links."));
    }
  }

  function alternarLinks() {
    if (links) setLinks(null);
    else void carregarLinks();
  }

  async function cancelarLink(token: string) {
    setCancelando(token);
    try {
      await apiReunioes.cancelarRecorte(reuniaoId, token);
      setLinks((atual) => (atual ? atual.filter((l) => l.token !== token) : atual));
      setRecorte((atual) => (atual?.fase === "pronto" && atual.token === token ? { fase: "cancelado" } : atual));
    } catch (e) {
      setLinksErro(mensagemDoErro(e, "Não deu para cancelar o link."));
      setRecorte((atual) => (atual?.fase === "pronto" && atual.token === token ? { fase: "erro", texto: mensagemDoErro(e, "Não deu para cancelar o link.") } : atual));
    } finally {
      setCancelando(null);
    }
  }

  if (estado.fase === "carregando") {
    return (
      <p className="reu-player reu-player--discreto" aria-busy="true">
        Carregando o áudio da reunião…
      </p>
    );
  }

  if (estado.fase === "sem") {
    return (
      <p className="reu-player reu-player--discreto" role="note">
        {estado.motivo}
        {estado.podeTentar && (
          <button
            className="link-seta"
            onClick={() => {
              renovacoes.current = 0;
              setEstado({ fase: "carregando" });
              void carregar();
            }}
          >
            Tentar de novo
          </button>
        )}
      </p>
    );
  }

  const maximo = Math.max(1, Math.floor(total));
  return (
    <div className="reu-player" role="region" aria-label="Áudio da reunião">
      <audio
        ref={audio}
        src={estado.audio}
        preload="metadata"
        onLoadedMetadata={aoCarregarAudio}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuracao(d);
        }}
        onTimeUpdate={(e) => setTempo(e.currentTarget.currentTime)}
        onPlay={() => setTocando(true)}
        onPause={() => setTocando(false)}
        onEnded={() => setTocando(false)}
        onError={aoFalharAudio}
      />
      <button className="botao-icone reu-player__tocar" aria-label={tocando ? "Pausar o áudio" : "Tocar o áudio"} title={tocando ? "Pausar" : "Tocar"} onClick={alternarTocar}>
        {tocando ? <IconeReu.Pausar tamanho={18} /> : <IconeReu.Tocar tamanho={18} />}
      </button>
      <span className="reu-player__tempo">
        {hms(tempo)}
        {total > 0 && ` / ${hms(total)}`}
      </span>
      <input
        className="reu-player__trilho"
        type="range"
        min={0}
        max={maximo}
        step={1}
        value={Math.min(Math.floor(tempo), maximo)}
        disabled={total <= 0}
        aria-label="Posição no áudio"
        aria-valuetext={hms(tempo)}
        title="Clique num horário da nota para ouvir daquele ponto"
        onChange={(e) => pular(Number(e.target.value), false)}
      />
      <button
        className="chip reu-player__velocidade"
        onClick={trocarVelocidade}
        aria-label={`Velocidade ${String(velocidade).replace(".", ",")} vez${velocidade === 1 ? "" : "es"}. Clique para mudar.`}
        title="Velocidade"
      >
        {String(velocidade).replace(".", ",")}×
      </button>
      <button
        className="botao botao--contorno reu-player__recorte"
        onClick={() => void criarRecorte()}
        disabled={recorte?.fase === "criando"}
        title="Cria um link público que toca só os 30 segundos em volta deste momento. O link vale 30 dias."
      >
        <IconeReu.Tesoura /> {recorte?.fase === "criando" ? "Criando…" : "Criar recorte"}
      </button>
      <button className="chip reu-player__links-botao" onClick={alternarLinks} aria-expanded={links !== null} title="Ver e cancelar os links de recorte desta reunião">
        Links
      </button>
      {recorte?.fase === "criando" && (
        <span className="reu-player__aviso" role="status">
          {recorte.texto}
        </span>
      )}
      {recorte?.fase === "pronto" && (
        <span className="reu-player__aviso" role="status">
          {recorte.copiado ? `Link de ${recorte.segundos} s copiado. Vale 30 dias. ` : `Copie o link de ${recorte.segundos} s (vale 30 dias): `}
          <a href={recorte.link} target="_blank" rel="noreferrer">
            {recorte.copiado ? "Abrir" : recorte.link}
          </a>{" "}
          <button className="link-seta" onClick={() => void cancelarLink(recorte.token)} disabled={cancelando === recorte.token}>
            {cancelando === recorte.token ? "Cancelando…" : "Cancelar link"}
          </button>
        </span>
      )}
      {recorte?.fase === "cancelado" && (
        <span className="reu-player__aviso" role="status">
          Link cancelado. Quem abrir não ouve mais o trecho.
        </span>
      )}
      {recorte?.fase === "erro" && (
        <span className="reu-player__aviso reu-status--erro" role="alert">
          {recorte.texto}
        </span>
      )}
      {links !== null && (
        <div className="reu-player__links" role="region" aria-label="Links de recorte desta reunião">
          {linksErro && (
            <p className="reu-player__aviso reu-status--erro" role="alert">
              {linksErro}
            </p>
          )}
          {!linksErro && links.length === 0 && <p className="reu-player__aviso">Nenhum link de recorte valendo nesta reunião.</p>}
          {links.length > 0 && (
            <ul className="reu-player__lista">
              {links.map((l) => (
                <li key={l.token} className="reu-player__link">
                  <span className="reu-player__tempo">
                    {hms(l.inicio)} a {hms(l.fim)}
                  </span>
                  <span className="reu-player__aviso">
                    {l.com_audio ? `Vale até ${diaDe(l.expira_em)}` : `Sem áudio, só o texto · vale até ${diaDe(l.expira_em)}`}
                  </span>
                  <a href={l.link} target="_blank" rel="noreferrer">
                    Abrir
                  </a>
                  <button className="botao botao--perigo reu-player__cancelar" onClick={() => void cancelarLink(l.token)} disabled={cancelando === l.token}>
                    {cancelando === l.token ? "Cancelando…" : "Cancelar link"}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
