"use client";
// Colar o link ou escolher a reunião na agenda e mandar o Anotador IPD entrar.
import { useEffect, useState } from "react";
import type { AgendaDaTela, CompromissoNaTela, ListaDeReunioes, ReuniaoNaLista } from "@/reunioes/tipos";
import { useAvisos } from "../Avisos";
import { ErroDeReunioes, apiReunioes, mensagemDoErro } from "./api";

const AVISOS: Record<string, { tom: "ok" | "erro"; titulo: string; texto?: string }> = {
  ok: { tom: "ok", titulo: "Conta Google conectada" },
  recusada: { tom: "erro", titulo: "Conexão cancelada", texto: "Nada foi guardado." },
  estado: { tom: "erro", titulo: "A conexão expirou", texto: "Tente conectar de novo." },
  limite: { tom: "erro", titulo: "Já há duas contas", texto: "Desconecte uma para trocar." },
  falhou: { tom: "erro", titulo: "Não conectei o Google", texto: "Tente de novo." },
  "sem-configuracao": { tom: "erro", titulo: "O Google ainda não está configurado neste servidor." },
};

function mesmoInstante(a: string | null, b: string): boolean {
  if (!a) return false;
  const da = new Date(a).getTime();
  const db = new Date(b).getTime();
  return !Number.isNaN(da) && da === db;
}

function ligada(reunioes: ReuniaoNaLista[], c: CompromissoNaTela): ReuniaoNaLista | undefined {
  const pelaAgenda = reunioes.find((r) => r.agenda_evento === c.evento && mesmoInstante(r.agenda_inicio, c.inicio));
  if (pelaAgenda) return pelaAgenda;
  return reunioes.find((r) => r.meet_codigo === c.codigo && (r.status === "entrando" || r.status === "gravando" || r.status === "transcrevendo" || r.status === "resumindo"));
}

function quando(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString("pt-BR", { timeZone: "America/Sao_Paulo", weekday: "short", day: "numeric", month: "short", hour: "2-digit", minute: "2-digit" });
}

export function Anotador({
  modelo,
  servicos,
  reunioes,
  aoMudar,
  abrirNota,
}: {
  modelo: string;
  servicos: ListaDeReunioes["servicos"];
  reunioes: ReuniaoNaLista[];
  aoMudar: () => void;
  abrirNota: (caminho: string) => void;
}) {
  const { avisar } = useAvisos();
  const [link, setLink] = useState("");
  const [enviando, setEnviando] = useState(false);
  const [erro, setErro] = useState("");
  const [agenda, setAgenda] = useState<AgendaDaTela | null>(null);
  const [ocupado, setOcupado] = useState<string | null>(null);

  useEffect(() => {
    const p = new URLSearchParams(window.location.search);
    const codigo = p.get("google");
    const aviso = codigo ? AVISOS[codigo] : undefined;
    if (!aviso) return;
    avisar(aviso);
    p.delete("google");
    const q = p.toString();
    window.history.replaceState(null, "", q ? `/?${q}` : "/");
  }, [avisar]);

  useEffect(() => {
    if (!servicos.google || servicos.contas.length === 0) return;
    let vivo = true;
    apiReunioes
      .agenda()
      .then((d) => {
        if (vivo) setAgenda(d);
      })
      .catch((e) => {
        if (vivo) setAgenda({ compromissos: [], erros: [{ email: "Agenda", erro: mensagemDoErro(e, "Não consegui ler a agenda.") }], google: true });
      });
    return () => {
      vivo = false;
    };
  }, [servicos.google, servicos.contas.length]);

  async function enviar(entrada: { url: string; titulo?: string; inicio?: string; evento?: string; contas?: string[] }, chave: string) {
    if (!servicos.anotador) {
      setErro("Falta a chave da Recall no servidor. Sem ela o anotador não entra na chamada.");
      return;
    }
    setErro("");
    setEnviando(true);
    setOcupado(chave);
    try {
      const r = await apiReunioes.enviarAnotador({ ...entrada, modelo });
      avisar({
        tom: "ok",
        titulo: r.jaEstava ? "O anotador já está nessa reunião" : "Anotador a caminho",
        texto: r.jaEstava ? undefined : "Quem organiza a chamada precisa deixar o Anotador IPD entrar.",
      });
      setLink("");
      aoMudar();
    } catch (e) {
      setErro(e instanceof ErroDeReunioes ? e.message : mensagemDoErro(e, "Não consegui enviar o anotador."));
    } finally {
      setEnviando(false);
      setOcupado(null);
    }
  }

  async function desconectar(id: string, email: string) {
    if (!window.confirm(`Desconectar ${email}? A agenda dessa conta sai daqui. As reuniões já feitas continuam nas suas notas.`)) return;
    setOcupado(id);
    try {
      await apiReunioes.desconectarGoogle(id);
      aoMudar();
      setAgenda(null);
    } catch (e) {
      setErro(mensagemDoErro(e, "Não consegui desconectar."));
    } finally {
      setOcupado(null);
    }
  }

  const contas = servicos.contas;
  const podeConectar = servicos.google && contas.length < 2;

  return (
    <section className="reu-entrar" aria-labelledby="reu-anotador-titulo">
      <div className="reu-entrar__topo">
        <h2 className="reu-rotulo" id="reu-anotador-titulo">
          Anotador na chamada
        </h2>
        <p className="reu-nota">Ele entra como participante, avisa a sala e, no fim, a reunião vira uma nota com decisões, tarefas e a fala de cada pessoa.</p>
      </div>

      {contas.length > 0 && (
        <ul className="reu-contas">
          {contas.map((c) => (
            <li key={c.id} className="reu-conta">
              <span>{c.email}</span>
              {c.erro && <span className="reu-status--erro">{c.erro}</span>}
              <button className="link-seta" type="button" disabled={ocupado === c.id} onClick={() => void desconectar(c.id, c.email)}>
                Desconectar
              </button>
            </li>
          ))}
        </ul>
      )}

      {podeConectar && (
        <a className="botao botao--contorno reu-entrar__google" href="/api/reunioes/google/iniciar">
          {contas.length === 0 ? "Conectar conta Google" : "Conectar a segunda conta"}
        </a>
      )}
      {!servicos.google && <p className="reu-nota">A agenda Google ainda não está configurada neste servidor. Dá para colar o link mesmo assim.</p>}
      {servicos.google && contas.length === 0 && <p className="reu-nota">Conecte até duas contas. O mesmo convite nas duas aparece uma vez.</p>}

      {agenda && agenda.erros.length > 0 && (
        <div className="faixa faixa--aviso reu-faixa" role="status">
          {agenda.erros.map((e) => (
            <span key={e.email}>
              {e.email}: {e.erro}
            </span>
          ))}
        </div>
      )}

      {agenda && agenda.compromissos.length > 0 && (
        <ul className="reu-agenda">
          {agenda.compromissos.map((c) => {
            const ja = ligada(reunioes, c);
            const rotulo = ja?.status === "pronta" && ja.nota_ok ? "Abrir nota" : ja ? "Anotador já enviado" : "Enviar anotador";
            return (
              <li key={`${c.evento}-${c.inicio}`} className="reu-compromisso">
                <div>
                  <span className="reu-compromisso__titulo">{c.titulo}</span>
                  <span className="reu-nota">
                    {quando(c.inicio)}
                    {c.contas.length > 1 ? " · nas duas agendas" : ` · ${c.contas[0]}`}
                  </span>
                </div>
                <button
                  className={ja?.status === "pronta" ? "botao botao--contorno" : "botao"}
                  type="button"
                  disabled={enviando || Boolean(ja && ja.status !== "pronta")}
                  onClick={() => {
                    if (ja?.nota_ok && ja.nota_caminho) return abrirNota(ja.nota_caminho);
                    if (ja) return;
                    void enviar({ url: c.url, titulo: c.titulo, inicio: c.inicio, evento: c.evento, contas: c.contas }, c.evento);
                  }}
                >
                  {ocupado === c.evento ? "Enviando…" : rotulo}
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {agenda && agenda.compromissos.length === 0 && agenda.erros.length === 0 && contas.length > 0 && (
        <p className="reu-nota">Nenhuma reunião com link nos próximos 7 dias.</p>
      )}

      <form
        className="reu-entrar__form"
        onSubmit={(e) => {
          e.preventDefault();
          if (!link.trim() || enviando) return;
          void enviar({ url: link.trim() }, "link");
        }}
      >
        <label className="campo reu-entrar__campo" htmlFor="reu-link">
          <span className="rotulo">Link da reunião</span>
          <input
            id="reu-link"
            className="reu-link"
            value={link}
            placeholder="https://meet.google.com/abc-defg-hij"
            inputMode="url"
            autoCapitalize="off"
            autoCorrect="off"
            spellCheck={false}
            maxLength={500}
            onChange={(e) => setLink(e.target.value)}
          />
        </label>
        <button className="botao" type="submit" disabled={enviando || !link.trim()}>
          {ocupado === "link" ? "Enviando…" : "Enviar anotador"}
        </button>
      </form>
      {!servicos.anotador && (
        <div className="faixa faixa--aviso reu-faixa" role="status">
          Falta a chave da Recall no servidor. O botão avisa de novo se você clicar. Enquanto isso, dá para gravar ou enviar o arquivo.
        </div>
      )}
      {erro && (
        <div className="faixa faixa--erro reu-faixa" role="alert">
          {erro}
        </div>
      )}
    </section>
  );
}
