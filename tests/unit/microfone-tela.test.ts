import { describe, expect, it } from "vitest";
import { tituloDaFala } from "@/voz/falar";
import {
  aoVoltarATela,
  audioUtil,
  depoisDaEspera,
  faixaDoTrack,
  gravadorDoEstado,
  pedacoEhNovo,
  segundosVisiveis,
  textoComCorte,
} from "@/voz/microfone-tela";

describe("microfone quando a tela apaga", () => {
  it("corta na hora se o iPhone já encerrou o microfone", () => {
    expect(aoVoltarATela({ faixa: "encerrada", gravador: "gravando" })).toBe("cortar");
    expect(aoVoltarATela({ faixa: "nenhuma", gravador: "parado" })).toBe("cortar");
    expect(aoVoltarATela({ faixa: "viva", gravador: "parado" })).toBe("cortar");
  });

  it("não confia numa faixa que ainda diz estar viva", () => {
    expect(aoVoltarATela({ faixa: "viva", gravador: "gravando" })).toBe("esperar");
    expect(aoVoltarATela({ faixa: "muda", gravador: "gravando" })).toBe("esperar");
  });

  it("corta se nenhum áudio novo chegou depois que a tela voltou", () => {
    expect(depoisDaEspera({ faixa: "viva", gravador: "gravando", chegouAudioNovo: false, exigePedaco: true })).toBe("cortar");
    expect(depoisDaEspera({ faixa: "muda", gravador: "gravando", chegouAudioNovo: false, exigePedaco: true })).toBe("cortar");
  });

  it("segue se o microfone voltou a entregar som", () => {
    expect(depoisDaEspera({ faixa: "viva", gravador: "gravando", chegouAudioNovo: true, exigePedaco: true })).toBe("seguir");
    expect(depoisDaEspera({ faixa: "muda", gravador: "gravando", chegouAudioNovo: true, exigePedaco: true })).toBe("seguir");
  });

  it("não exige pedaço quando o gravador só solta o áudio no fim", () => {
    expect(depoisDaEspera({ faixa: "viva", gravador: "gravando", chegouAudioNovo: false, exigePedaco: false })).toBe("seguir");
    expect(depoisDaEspera({ faixa: "encerrada", gravador: "gravando", chegouAudioNovo: false, exigePedaco: false })).toBe("cortar");
  });

  it("lê o estado cru do navegador", () => {
    expect(faixaDoTrack(undefined)).toBe("nenhuma");
    expect(faixaDoTrack({ readyState: "ended", muted: false })).toBe("encerrada");
    expect(faixaDoTrack({ readyState: "live", muted: true })).toBe("muda");
    expect(faixaDoTrack({ readyState: "live", muted: false })).toBe("viva");
    expect(gravadorDoEstado("recording")).toBe("gravando");
    expect(gravadorDoEstado("inactive")).toBe("parado");
    expect(gravadorDoEstado(undefined)).toBe("nenhum");
  });

  it("ignora um arquivo vazio e marca a nota cortada sem roubar o título", () => {
    expect(audioUtil(200)).toBe(false);
    expect(audioUtil(700)).toBe(true);
    const corpo = textoComCorte("Fechei o preço da comunidade.");
    expect(tituloDaFala(corpo)).toBe("Fechei o preço da comunidade");
    expect(corpo).toContain("A tela bloqueou no meio");
  });

  it("não confunde o resto do áudio velho com microfone vivo", () => {
    const marco = 10_000;
    expect(pedacoEhNovo(marco + 200, marco)).toBe(false);
    expect(pedacoEhNovo(undefined, marco)).toBe(false);
    expect(pedacoEhNovo(marco + 1000, marco)).toBe(true);
  });

  it("não soma os minutos em que a tela ficou apagada", () => {
    expect(segundosVisiveis(1_000, 125_000, 120_000)).toBe(4);
    expect(segundosVisiveis(1_000, 5_000, 0)).toBe(4);
  });
});
