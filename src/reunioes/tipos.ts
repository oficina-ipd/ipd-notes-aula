// Tipos do módulo de reuniões. Só tipos: pode ser importado pela tela (import type).

/** Uma fala da transcrição, com tempo em segundos. */
export type Fala = { inicio: number; fim: number; falante: string | null; texto: string };

export type ItemDeLista = { texto: string; momento: string | null };
export type ItemDeTarefa = { tarefa: string; responsavel: string | null; prazo: string | null; momento: string | null; feita: boolean };
export type ValorDaSecao = string | ItemDeLista[] | ItemDeTarefa[];

/** O resumo como fica guardado em `reunioes.resumo` (JSON). */
export type ResumoGuardado = {
  titulo: string | null;
  secoes: Record<string, ValorDaSecao>;
  /** Nomes que a IA percebeu na conversa: { "Pessoa 1": "Marina" }. */
  falantes_sugeridos?: Record<string, string>;
};

export type StatusDaReuniao = "aguardando_envio" | "entrando" | "gravando" | "transcrevendo" | "aguardando_identificacao" | "resumindo" | "pronta" | "erro";

/** Rótulo da transcrição e escolha explícita da pessoa que revisou. */
export type Identificacao = { falante: string; nome?: string; papel?: string; nota?: string };
export type IdentidadeFalante = { falante: string; nome: string; papel: string; nota: string | null; nota_id?: string; criar: boolean };
export type PessoaNaTela = { titulo: string; caminho: string };
export type AmostraDeFalante = Pick<Fala, "inicio" | "fim" | "texto">;

export type OrigemDaReuniao = "arquivo" | "meet";

/** Uma linha da tabela `reunioes`. */
export type Reuniao = {
  id: string;
  dono: string;
  slug: string;
  titulo: string;
  titulo_fixo: boolean;
  data: string;
  modelo: string;
  duracao_seg: number | null;
  status: StatusDaReuniao;
  erro: string | null;
  arquivo_original: string | null;
  audio_path: string | null;
  audio_mime: string | null;
  audio_bytes: number | null;
  audio_apagado_em: string | null;
  transcricao_provedor: string | null;
  transcricao_ref: string | null;
  idioma: string;
  participantes: string[];
  revisar_falantes?: boolean;
  identidades?: IdentidadeFalante[] | null;
  nomes_sugeridos?: Record<string, string> | null;
  falas: Fala[];
  resumo: ResumoGuardado | null;
  resumo_por: string | null;
  resumo_erro: string | null;
  tags: string[];
  /** Caminho da nota gerada no ipd-notes ("Reuniões/2026-11-18 Título.md"). */
  nota_caminho: string | null;
  /** Hash da nota como o app gerou. Se a nota tem outro hash, a pessoa editou. */
  nota_hash: string | null;
  /** "arquivo" = gravador ou upload. "meet" = anotador entrou na chamada. */
  origem?: OrigemDaReuniao;
  meet_url?: string | null;
  /** Código estável para não mandar dois anotadores à mesma sala. */
  meet_codigo?: string | null;
  /** Id do anotador no serviço de entrada (Recall). */
  captura_ref?: string | null;
  captura_inicio?: string | null;
  captura_erro?: string | null;
  /** Id do evento na agenda Google, quando o envio saiu de lá. */
  agenda_evento?: string | null;
  agenda_inicio?: string | null;
  agenda_contas?: string[];
  criado_em: string;
  atualizado_em: string;
};

// ───────── o que as rotas devolvem para a tela ─────────

export type ReuniaoNaLista = {
  id: string;
  titulo: string;
  data: string;
  modelo: string;
  /** "00:42:10" ou "" se ainda não se sabe. */
  duracao: string;
  status: StatusDaReuniao;
  /** Erro da transcrição (status "erro") ou da criação da nota. */
  erro: string | null;
  /** A transcrição saiu, mas o resumo não. */
  resumo_pendente: boolean;
  resumo_erro: string | null;
  /** Primeira frase do resumo, para a lista. */
  destaque: string;
  participantes: string[];
  /** Nomes sugeridos pela IA que ainda não foram aplicados. */
  falantes_sugeridos: Record<string, string>;
  revisar_falantes?: boolean;
  nota_caminho: string | null;
  /** false quando a nota ainda não foi criada ou foi apagada. */
  nota_ok: boolean;
  tem_audio: boolean;
  origem: OrigemDaReuniao;
  meet_codigo: string | null;
  /** Quando a gravação na chamada começou, para "Gravando desde 14h07". */
  captura_inicio: string | null;
  agenda_evento: string | null;
  agenda_inicio: string | null;
};

export type ModeloNaTela = { id: string; nome: string; descricao: string };

export type ListaDeReunioes = {
  reunioes: ReuniaoNaLista[];
  modelos: ModeloNaTela[];
  /** O que está configurado no servidor (sem mostrar nenhuma chave). */
  servicos: {
    transcricao: boolean;
    resumo: boolean;
    /** Dá para mandar o anotador entrar numa chamada. */
    anotador: boolean;
    /** Dá para conectar a agenda Google. */
    google: boolean;
    contas: ContaGoogleNaTela[];
  };
};

export type ContaGoogleNaTela = { id: string; email: string; erro: string | null };

/** Um compromisso das agendas conectadas, já sem repetir o que está nas duas. */
export type CompromissoNaTela = {
  evento: string;
  inicio: string;
  fim: string;
  titulo: string;
  url: string;
  codigo: string;
  contas: string[];
};

export type AgendaDaTela = {
  compromissos: CompromissoNaTela[];
  erros: { email: string; erro: string }[];
  google: boolean;
};

export type AnotadorEnviado = { reuniao: { id: string; titulo: string; status: StatusDaReuniao }; jaEstava: boolean };

export type EnvioAssinado = { url: string; token: string; path: string };

export type ReuniaoCriada = { reuniao: { id: string; titulo: string; modelo: string }; envio: EnvioAssinado };

export type DetalheDaReuniao = {
  reuniao: ReuniaoNaLista & { audio_mime: string | null; duracao_seg: number | null; audio_apagado: boolean };
  /** Link assinado e temporário do áudio; null se o áudio não está mais guardado. */
  audio: string | null;
  /** Só vem quando o pedido inclui ?falas=1. */
  falas?: Fala[];
  revisao?: {
    pessoas: PessoaNaTela[];
    falantes: { rotulo: string; sugestao: string | null; amostra: AmostraDeFalante | null }[];
  };
};

/** Um link de recorte do dono. `com_audio` = o áudio do trecho já foi enviado e conferido. */
export type RecorteDoDono = { token: string; link: string; inicio: number; fim: number; expira_em: string; com_audio: boolean };

/** Recorte recém-criado: o navegador do dono ainda precisa mandar o áudio do trecho para `envio`. */
export type RecorteCriado = RecorteDoDono & { envio: EnvioAssinado };

/**
 * O que a página pública /c/<token> recebe: só o trecho, nada mais da reunião.
 * `audio` é o link do arquivo do trecho (nunca o da gravação inteira); null quando o
 * recorte é antigo e não tem esse arquivo.
 */
export type RecortePublico = {
  titulo: string;
  data: string;
  inicio: number;
  fim: number;
  momento: number;
  texto: string | null;
  audio: string | null;
  expira_em: string;
};
