"use client";
// Corta o trecho do recorte no navegador do dono, sem serviço de fora.
//
// Toca a gravação escondida, sem som, só do início ao fim do trecho, e guarda
// o que sai dela em mono. Assim cabe gravação de qualquer tamanho (não precisa
// abrir o arquivo inteiro na memória) e qualquer formato que o navegador toque.
// Vídeo vira só áudio. O resultado é um WAV mono pequeno (16 kHz).
import { misturarEmMono, montarWav } from "@/reunioes/wav";

const TAXA_DO_TRECHO = 16000;

type JanelaComAudio = Window & { webkitAudioContext?: typeof AudioContext };

export type Corte = {
  /** Toca de `inicio` a `fim` (segundos) e devolve o WAV do trecho. */
  cortar: (inicio: number, fim: number, aoProgresso?: (segundos: number) => void) => Promise<Uint8Array>;
  fechar: () => void;
};

const erro = (texto: string) => new Error(texto);

function esperar(el: HTMLMediaElement, evento: string, ms: number): Promise<void> {
  return new Promise((resolve, reject) => {
    const fim = () => {
      clearTimeout(relogio);
      el.removeEventListener(evento, ok);
      el.removeEventListener("error", falha);
    };
    const ok = () => {
      fim();
      resolve();
    };
    const falha = () => {
      fim();
      reject(erro("Não consegui abrir o áudio da reunião para recortar."));
    };
    const relogio = setTimeout(() => {
      fim();
      reject(erro("O áudio da reunião demorou demais para carregar. Tente de novo."));
    }, ms);
    el.addEventListener(evento, ok);
    el.addEventListener("error", falha);
  });
}

async function reamostrar(amostras: Float32Array, de: number): Promise<{ amostras: Float32Array; taxa: number }> {
  if (de === TAXA_DO_TRECHO || typeof OfflineAudioContext === "undefined") return { amostras, taxa: de };
  try {
    const off = new OfflineAudioContext(1, Math.max(1, Math.ceil((amostras.length * TAXA_DO_TRECHO) / de)), TAXA_DO_TRECHO);
    const buf = off.createBuffer(1, amostras.length, de);
    buf.getChannelData(0).set(amostras);
    const fonte = off.createBufferSource();
    fonte.buffer = buf;
    fonte.connect(off.destination);
    fonte.start();
    const pronto = await off.startRendering();
    return { amostras: pronto.getChannelData(0), taxa: TAXA_DO_TRECHO };
  } catch {
    return { amostras, taxa: de };
  }
}

/**
 * Prepara o corte. Chame dentro do clique: é o clique que libera o navegador
 * para tocar o áudio (mesmo sem som).
 */
export function prepararCorte(src: string): Corte {
  const Contexto = typeof window !== "undefined" ? (window.AudioContext ?? (window as JanelaComAudio).webkitAudioContext) : undefined;
  if (!Contexto) throw erro("Este navegador não consegue recortar áudio. Tente no Chrome, no Safari ou no Firefox.");
  const ctx = new Contexto();
  const el = new Audio();
  el.crossOrigin = "anonymous"; // sem isso o navegador entrega silêncio
  el.preload = "auto";
  el.src = src;
  const fonte = ctx.createMediaElementSource(el);
  const coletor = ctx.createScriptProcessor(4096, 2, 1);
  const mudo = ctx.createGain();
  mudo.gain.value = 0; // nada sai na caixa de som
  fonte.connect(coletor);
  coletor.connect(mudo);
  mudo.connect(ctx.destination);
  void ctx.resume().catch(() => {});
  // libera o play ainda no clique (o Safari exige) e pausa logo em seguida
  const liberado = el.play().then(
    () => el.pause(),
    () => {},
  );

  let fechado = false;
  function fechar() {
    if (fechado) return;
    fechado = true;
    coletor.onaudioprocess = null;
    try {
      el.pause();
      el.removeAttribute("src");
      el.load();
      fonte.disconnect();
      coletor.disconnect();
      mudo.disconnect();
    } catch {
      /* já desligado */
    }
    void ctx.close().catch(() => {});
  }

  async function cortar(inicio: number, fim: number, aoProgresso?: (segundos: number) => void): Promise<Uint8Array> {
    const duracao = fim - inicio;
    if (!(duracao > 0)) throw erro("Trecho vazio.");
    await liberado;
    if (el.readyState < 1) await esperar(el, "loadedmetadata", 30_000);
    el.currentTime = inicio;
    if (el.seeking) await esperar(el, "seeked", 30_000);
    await ctx.resume().catch(() => {});

    const taxa = ctx.sampleRate;
    const alvo = Math.round(duracao * taxa);
    const partes: Float32Array[] = [];
    let total = 0;

    await new Promise<void>((resolve, reject) => {
      let gravando = false;
      const terminar = (falha?: Error) => {
        clearTimeout(relogio);
        coletor.onaudioprocess = null;
        el.removeEventListener("ended", acabou);
        el.removeEventListener("error", deuErro);
        el.pause();
        if (falha) reject(falha);
        else resolve();
      };
      const acabou = () => terminar();
      const deuErro = () => terminar(erro("Não consegui ler o áudio da reunião para recortar."));
      const relogio = setTimeout(() => terminar(erro("O recorte demorou demais. Confira a internet e tente de novo.")), duracao * 3000 + 30_000);
      coletor.onaudioprocess = (e) => {
        // só guarda o que está tocando de verdade (pula as pausas para carregar)
        if (!gravando || el.paused || el.seeking || el.readyState < 3) return;
        const entrada = e.inputBuffer;
        const canais = Array.from({ length: entrada.numberOfChannels }, (_, i) => entrada.getChannelData(i));
        const mono = misturarEmMono(canais);
        partes.push(mono);
        total += mono.length;
        aoProgresso?.(Math.min(duracao, total / taxa));
        if (total >= alvo || el.currentTime >= fim) terminar();
      };
      el.addEventListener("ended", acabou);
      el.addEventListener("error", deuErro);
      el.play().then(
        () => {
          gravando = true;
        },
        () => terminar(erro("O navegador não deixou tocar o áudio. Clique em Criar recorte de novo.")),
      );
    });

    const amostras = new Float32Array(Math.min(total, alvo));
    let pos = 0;
    for (const p of partes) {
      if (pos >= amostras.length) break;
      const pedaco = p.subarray(0, amostras.length - pos);
      amostras.set(pedaco, pos);
      pos += pedaco.length;
    }
    if (amostras.length < taxa / 2) throw erro("Não consegui recortar o áudio. Tente de novo.");
    let pico = 0;
    for (let i = 0; i < amostras.length; i++) pico = Math.max(pico, Math.abs(amostras[i]));
    if (pico < 1e-5) throw erro("O navegador não deixou ler o som desta gravação. Tente em outro navegador.");
    const final = await reamostrar(amostras, taxa);
    return montarWav(final.amostras, final.taxa);
  }

  return { cortar, fechar };
}

/** Manda o WAV do trecho para o link de envio que o servidor assinou. */
export async function enviarTrecho(url: string, wav: Uint8Array): Promise<void> {
  let resposta: Response;
  try {
    resposta = await fetch(url, {
      method: "PUT",
      headers: { "content-type": "audio/wav", "x-upsert": "false" },
      body: new Blob([wav as BlobPart], { type: "audio/wav" }),
    });
  } catch {
    throw erro("A conexão caiu ao enviar o áudio do trecho.");
  }
  if (!resposta.ok) throw erro(`O envio do áudio do trecho falhou (${resposta.status}).`);
}
