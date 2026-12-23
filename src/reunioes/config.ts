// Configuração do módulo de reuniões (variáveis de ambiente do servidor).
// Nada daqui vai para o navegador. O Supabase vem de @/online/config.

export const cfg = {
  /** Bucket privado das gravações. Caminho de cada arquivo: <dono>/<id da reunião>/<arquivo>. */
  balde: "gravacoes",

  // Os segredos dos webhooks e do MCP ficam em @/servidor/segredos (um por porta).

  /** Segredo da tarefa agendada da Vercel (Authorization: Bearer). */
  get segredoCron(): string {
    return process.env.CRON_SECRET?.trim() ?? "";
  },

  /** Endereço público do app, para o webhook da transcrição e para os links de recorte. */
  get urlPublica(): string {
    const u = process.env.APP_URL?.trim() || (process.env.VERCEL_PROJECT_PRODUCTION_URL ? `https://${process.env.VERCEL_PROJECT_PRODUCTION_URL.trim()}` : "");
    return u.replace(/\/+$/, "");
  },

  transcricao: {
    get chave(): string {
      return process.env.ASSEMBLYAI_API_KEY?.trim() ?? "";
    },
    get modelo(): string {
      return process.env.ASSEMBLYAI_MODELO?.trim() || "assemblyai-stt-3-7";
    },
  },

  resumo: {
    /** anthropic (padrão quando há ANTHROPIC_API_KEY), openai (qualquer API compatível) ou nenhum. */
    get provedor(): string {
      const p = (process.env.RESUMO_PROVEDOR || "auto").trim().toLowerCase();
      if (p !== "auto") return p;
      if (process.env.ANTHROPIC_API_KEY) return "anthropic";
      if (process.env.RESUMO_API_CHAVE && process.env.RESUMO_MODELO) return "openai";
      return "nenhum";
    },
    /** Vazio = o padrão do provedor (claude-sonnet-5-5 na Anthropic). */
    get modelo(): string {
      return process.env.RESUMO_MODELO?.trim() ?? "";
    },
    get anthropicChave(): string {
      return process.env.ANTHROPIC_API_KEY?.trim() ?? "";
    },
    get openaiUrl(): string {
      return process.env.RESUMO_API_URL?.trim() || "https://api.openai.com/v1";
    },
    get openaiChave(): string {
      return process.env.RESUMO_API_CHAVE?.trim() ?? "";
    },
  },

  /** Segundos antes e depois do momento escolhido num recorte (15 + 15 = 30 s). */
  recorteSegundos: 15,

  /** Depois de quantos dias o áudio de uma reunião pronta é apagado. 0 = nunca apaga. */
  get apagarAudioDias(): number {
    const n = Number(process.env.APAGAR_AUDIO_DIAS || 0);
    return Number.isFinite(n) && n > 0 ? n : 0;
  },

  /** Anotador que entra na chamada (Recall.ai). A chave não sai do servidor. */
  anotador: {
    get chave(): string {
      return process.env.RECALL_API_KEY?.trim() ?? "";
    },
    get regiao(): string {
      const r = process.env.RECALL_REGIAO?.trim() || "us-east-1";
      return ["us-east-1", "us-west-2", "eu-central-1", "ap-northeast-1"].includes(r) ? r : "us-east-1";
    },
    get idioma(): string {
      return process.env.RECALL_IDIOMA?.trim() || "pt";
    },
  },

  /** Agenda Google. O segredo do cliente OAuth não sai do servidor. */
  google: {
    get cliente(): string {
      return process.env.GOOGLE_CLIENT_ID?.trim() ?? "";
    },
    get segredo(): string {
      return process.env.GOOGLE_CLIENT_SECRET?.trim() ?? "";
    },
  },

  /**
   * Cifra o refresh token do Google. Se não houver uma chave só para isso,
   * usa a chave secreta do Supabase, que já está no servidor.
   */
  get cofre(): string {
    return process.env.IPD_NOTES_COFRE_CHAVE?.trim() || process.env.SUPABASE_SECRET_KEY?.trim() || "";
  },
};

export type ConfigDoResumo = typeof cfg.resumo;
