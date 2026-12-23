export type FaseEntrada = "entrar" | "criar" | "esqueci" | "nova";

export type TelaDeEntrada = {
  fase: FaseEntrada;
  ocupado: boolean;
  linkPedido: boolean;
  conferido: boolean;
  erro: string | null;
  aviso: string | null;
  tipoLink: string | null;
};

export const AVISO_DO_LINK =
  "Se este e-mail for o da conta Supabase, ou se o projeto tiver envio próprio, o link chega na caixa de entrada. Abra o link para criar a senha. Se vier um código, cole abaixo.";

export const AVISO_DE_ESQUECI =
  "Se este e-mail for o da conta Supabase, ou se o projeto tiver envio próprio de e-mail, o link chega na caixa de entrada. Sem isso, o Supabase não entrega.";

export function telaInicial(): TelaDeEntrada {
  return { fase: "entrar", ocupado: false, linkPedido: false, conferido: false, erro: null, aviso: null, tipoLink: null };
}

export type EventoDeEntrada =
  | { tipo: "fase"; fase: FaseEntrada }
  | { tipo: "ocupou" }
  | { tipo: "link-enviado"; aviso: string; pedirCodigo: boolean }
  | { tipo: "falhou"; mensagem: string }
  | { tipo: "codigo-aceito" }
  | { tipo: "abriu-link"; tipoLink: string };

/** A tela muda só com estas respostas. Nenhuma delas fala com um serviço. */
export function reduzirEntrada(tela: TelaDeEntrada, evento: EventoDeEntrada): TelaDeEntrada {
  switch (evento.tipo) {
    case "fase":
      return { ...telaInicial(), fase: evento.fase };
    case "ocupou":
      return { ...tela, ocupado: true, erro: null, aviso: null };
    case "link-enviado":
      return {
        ...tela,
        ocupado: false,
        erro: null,
        aviso: evento.aviso,
        linkPedido: evento.pedirCodigo ? true : tela.linkPedido,
      };
    case "falhou":
      return { ...tela, ocupado: false, erro: evento.mensagem, aviso: null };
    case "codigo-aceito":
      return { ...tela, ocupado: false, erro: null, aviso: null, conferido: true };
    case "abriu-link":
      return { ...tela, fase: "nova", tipoLink: evento.tipoLink, ocupado: false, erro: null };
    default:
      return tela;
  }
}

export function rotuloDoBotao(tela: TelaDeEntrada): string {
  if (tela.ocupado) return "Enviando…";
  if (tela.fase === "criar" && !tela.linkPedido) return "Enviar link";
  if (tela.fase === "criar") return "Criar acesso";
  if (tela.fase === "esqueci") return "Enviar link";
  if (tela.fase === "nova") return "Guardar senha";
  return "Entrar";
}

export function criandoSenha(tela: TelaDeEntrada): boolean {
  return tela.fase === "nova" && tela.tipoLink !== "recovery";
}

export function mostrarCodigo(tela: TelaDeEntrada): boolean {
  return tela.fase === "criar" && tela.linkPedido;
}

export function mostrarSenha(tela: TelaDeEntrada): boolean {
  return tela.fase !== "esqueci" && !(tela.fase === "criar" && !tela.linkPedido);
}

export function podeReenviar(tela: TelaDeEntrada): boolean {
  return tela.fase === "criar" && tela.linkPedido && !tela.ocupado;
}
