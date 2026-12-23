import { describe, expect, it } from "vitest";
import fs from "node:fs";
import {
  AVISO_DO_LINK,
  criandoSenha,
  mostrarCodigo,
  mostrarSenha,
  podeReenviar,
  reduzirEntrada,
  rotuloDoBotao,
  telaInicial,
  type TelaDeEntrada,
} from "../../src/ui/entrar-fluxo";

const ERRO_ENVIO = "Não deu para enviar o e-mail agora.";
const ERRO_CODIGO = "O código não confere ou já venceu. Peça outro no e-mail.";

function passos(eventos: Parameters<typeof reduzirEntrada>[1][]): TelaDeEntrada {
  return eventos.reduce(reduzirEntrada, telaInicial());
}

describe("tela de primeiro acesso com e-mail simulado", () => {
  it("envio: ocupa, depois mostra o aviso e pede o código", () => {
    const enviando = passos([
      { tipo: "fase", fase: "criar" },
      { tipo: "ocupou" },
    ]);
    expect(enviando.ocupado).toBe(true);
    expect(rotuloDoBotao(enviando)).toBe("Enviando…");
    expect(mostrarCodigo(enviando)).toBe(false);

    const enviado = reduzirEntrada(enviando, { tipo: "link-enviado", aviso: AVISO_DO_LINK, pedirCodigo: true });
    expect(enviado.ocupado).toBe(false);
    expect(enviado.erro).toBeNull();
    expect(enviado.aviso).toBe(AVISO_DO_LINK);
    expect(mostrarCodigo(enviado)).toBe(true);
    expect(mostrarSenha(enviado)).toBe(true);
    expect(rotuloDoBotao(enviado)).toBe("Criar acesso");
  });

  it("confirmação: o código certo libera a entrada, e o link abre a senha", () => {
    const comCodigo = passos([
      { tipo: "fase", fase: "criar" },
      { tipo: "ocupou" },
      { tipo: "link-enviado", aviso: AVISO_DO_LINK, pedirCodigo: true },
      { tipo: "ocupou" },
      { tipo: "codigo-aceito" },
    ]);
    expect(comCodigo.conferido).toBe(true);
    expect(comCodigo.erro).toBeNull();
    expect(comCodigo.ocupado).toBe(false);

    const peloLink = reduzirEntrada(telaInicial(), { tipo: "abriu-link", tipoLink: "invite" });
    expect(peloLink.fase).toBe("nova");
    expect(criandoSenha(peloLink)).toBe(true);
    expect(mostrarSenha(peloLink)).toBe(true);
    expect(rotuloDoBotao(peloLink)).toBe("Guardar senha");
  });

  it("erro de envio não abre o código e o botão serve para tentar de novo", () => {
    const falhou = passos([
      { tipo: "fase", fase: "criar" },
      { tipo: "ocupou" },
      { tipo: "falhou", mensagem: ERRO_ENVIO },
    ]);
    expect(falhou.erro).toBe(ERRO_ENVIO);
    expect(falhou.aviso).toBeNull();
    expect(falhou.ocupado).toBe(false);
    expect(falhou.linkPedido).toBe(false);
    expect(mostrarCodigo(falhou)).toBe(false);
    expect(rotuloDoBotao(falhou)).toBe("Enviar link");

    const deNovo = reduzirEntrada(reduzirEntrada(falhou, { tipo: "ocupou" }), {
      tipo: "link-enviado",
      aviso: AVISO_DO_LINK,
      pedirCodigo: true,
    });
    expect(deNovo.erro).toBeNull();
    expect(deNovo.linkPedido).toBe(true);
    expect(deNovo.aviso).toBe(AVISO_DO_LINK);
  });

  it("erro de código mantém a tela e aceita outra tentativa ou um reenvio", () => {
    const pedido = passos([
      { tipo: "fase", fase: "criar" },
      { tipo: "ocupou" },
      { tipo: "link-enviado", aviso: AVISO_DO_LINK, pedirCodigo: true },
    ]);
    const codigoRuim = reduzirEntrada(reduzirEntrada(pedido, { tipo: "ocupou" }), { tipo: "falhou", mensagem: ERRO_CODIGO });
    expect(codigoRuim.erro).toBe(ERRO_CODIGO);
    expect(codigoRuim.linkPedido).toBe(true);
    expect(codigoRuim.conferido).toBe(false);
    expect(codigoRuim.ocupado).toBe(false);
    expect(podeReenviar(codigoRuim)).toBe(true);
    expect(rotuloDoBotao(codigoRuim)).toBe("Criar acesso");

    const aceito = reduzirEntrada(reduzirEntrada(codigoRuim, { tipo: "ocupou" }), { tipo: "codigo-aceito" });
    expect(aceito.conferido).toBe(true);
    expect(aceito.erro).toBeNull();

    const reenvioRuim = reduzirEntrada(reduzirEntrada(pedido, { tipo: "ocupou" }), { tipo: "falhou", mensagem: ERRO_ENVIO });
    expect(reenvioRuim.linkPedido).toBe(true);
    expect(reenvioRuim.ocupado).toBe(false);
    expect(podeReenviar(reenvioRuim)).toBe(true);

    const reenviado = reduzirEntrada(reduzirEntrada(reenvioRuim, { tipo: "ocupou" }), {
      tipo: "link-enviado",
      aviso: AVISO_DO_LINK,
      pedirCodigo: true,
    });
    expect(reenviado.erro).toBeNull();
    expect(reenviado.aviso).toBe(AVISO_DO_LINK);
    expect(reenviado.linkPedido).toBe(true);
  });

  it("a tela de entrar usa este fluxo e o reenvio", () => {
    const fonte = fs.readFileSync("src/ui/Entrar.tsx", "utf8");
    expect(fonte).toContain("reduzirEntrada");
    expect(fonte).toContain("podeReenviar");
    expect(fonte).not.toContain("fetch(\"https://");
  });
});
