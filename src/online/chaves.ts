import crypto from "node:crypto";
import { clienteDeServico } from "./clientes";
import { emailPermitido } from "./config";

/** Chave pessoal: "ipdn_" + 32 bytes aleatórios. Só o hash vai para o banco. */
export function novaChave(): { chave: string; hash: string; prefixo: string } {
  const chave = `ipdn_${crypto.randomBytes(32).toString("base64url")}`;
  return { chave, hash: hashDaChave(chave), prefixo: chave.slice(0, 9) };
}

export function hashDaChave(chave: string): string {
  return crypto.createHash("sha256").update(chave).digest("hex");
}

/** Validades que a tela oferece. Sem validade, a chave vale até ser revogada. */
export const VALIDADES_EM_DIAS = [7, 30, 90, 365] as const;

export function expiraEm(dias: number | null | undefined, agora = Date.now()): string | null {
  if (!dias) return null;
  return new Date(agora + dias * 24 * 60 * 60 * 1000).toISOString();
}

type LinhaDaChave = { id: string; dono: string; revogada_em: string | null; expira_em: string | null };

export type DepsDaChave = {
  buscar: (hash: string) => Promise<LinhaDaChave | null>;
  emailDoDono: (dono: string) => Promise<string | null>;
  marcarUso: (id: string) => void;
  permitido: (email: string | null | undefined) => boolean;
  agora: () => number;
};

// O e-mail do dono quase nunca muda; guardar por pouco tempo evita uma consulta por pedido.
// A lista IPD_NOTES_EMAILS é conferida de novo a cada uso, então tirar alguém da lista vale na hora.
const EMAIL_VALE_MS = 5 * 60 * 1000;
const emails = new Map<string, { email: string | null; ate: number }>();

async function emailDoDonoComCache(dono: string): Promise<string | null> {
  const guardado = emails.get(dono);
  if (guardado && guardado.ate > Date.now()) return guardado.email;
  const { data, error } = await clienteDeServico().auth.admin.getUserById(dono);
  if (error) return null;
  const email = data.user?.email?.toLowerCase() ?? null;
  emails.set(dono, { email, ate: Date.now() + EMAIL_VALE_MS });
  return email;
}

const depsPadrao = (): DepsDaChave => ({
  buscar: async (hash) => {
    const consulta = (colunas: string) =>
      clienteDeServico().from("ipd_notes_chaves").select(colunas).eq("hash", hash).is("revogada_em", null).maybeSingle();
    let { data, error } = await consulta("id,dono,revogada_em,expira_em");
    // Banco ainda sem a migration da validade: segue sem a coluna, para o agente e o backup não pararem.
    if (error && /expira_em/.test(error.message)) ({ data, error } = await consulta("id,dono,revogada_em"));
    if (error || !data) return null;
    return { expira_em: null, ...(data as unknown as Omit<LinhaDaChave, "expira_em">) } as LinhaDaChave;
  },
  emailDoDono: emailDoDonoComCache,
  marcarUso: (id) => {
    void clienteDeServico().from("ipd_notes_chaves").update({ usada_em: new Date().toISOString() }).eq("id", id).then(() => {});
  },
  permitido: emailPermitido,
  agora: Date.now,
});

/**
 * Devolve o dono de uma chave que ainda vale, ou null.
 * Vale quando: não foi revogada, não passou da validade e o e-mail do dono ainda está em IPD_NOTES_EMAILS.
 */
export async function donoDaChave(chave: string, deps: DepsDaChave = depsPadrao()): Promise<string | null> {
  if (!/^ipdn_[A-Za-z0-9_-]{40,}$/.test(chave)) return null;
  const linha = await deps.buscar(hashDaChave(chave));
  if (!linha || linha.revogada_em) return null;
  if (linha.expira_em && !(Date.parse(linha.expira_em) > deps.agora())) return null; // data ilegível também recusa
  if (!deps.permitido(await deps.emailDoDono(linha.dono))) return null;
  deps.marcarUso(linha.id);
  return linha.dono;
}
