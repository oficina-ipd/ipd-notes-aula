"use client";
import { ehUuid } from "@/reunioes/util";

import { useEffect, useState } from "react";
import { aberturaPeloLinkDoEmail } from "@/online/link-do-email";
import {
  AVISO_DE_ESQUECI,
  AVISO_DO_LINK,
  criandoSenha,
  mostrarCodigo,
  mostrarSenha,
  podeReenviar,
  reduzirEntrada,
  rotuloDoBotao,
  telaInicial,
  type EventoDeEntrada,
} from "./entrar-fluxo";
import { configPublica, supabaseNoNavegador, type ConfigPublica } from "./supabase-navegador";

/** Tela de entrar do modo online: e-mail e senha, primeiro acesso e senha nova. */
export function Entrar() {
  const [config, setConfig] = useState<ConfigPublica | null>(null);
  const [erroConfig, setErroConfig] = useState(false);
  const [email, setEmail] = useState("");
  const [senha, setSenha] = useState("");
  const [codigo, setCodigo] = useState("");
  const [tela, setTela] = useState(telaInicial);
  const aplicar = (evento: EventoDeEntrada) => setTela((atual) => reduzirEntrada(atual, evento));
  const semAcesso = typeof window !== "undefined" && new URLSearchParams(window.location.search).get("motivo") === "sem-acesso";

  useEffect(() => {
    const tipo = new URLSearchParams(window.location.hash.slice(1)).get("type");
    if (tipo && aberturaPeloLinkDoEmail(window.location.hash)) aplicar({ tipo: "abriu-link", tipoLink: tipo });
    configPublica()
      .then((c) => {
        if (c.modo !== "online") window.location.replace("/");
        else setConfig(c);
      })
      .catch(() => setErroConfig(true));
  }, []);

  async function pedirLink(pedirCodigo: boolean) {
    aplicar({ tipo: "ocupou" });
    try {
      const r = await fetch("/api/conta/codigo", {
        method: "POST",
        headers: { "Content-Type": "application/json", "X-IPD-Notes": "1" },
        body: JSON.stringify({ email }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) {
        aplicar({ tipo: "falhou", mensagem: d.erro ?? "Não deu para enviar o e-mail agora." });
        return;
      }
      aplicar({ tipo: "link-enviado", aviso: AVISO_DO_LINK, pedirCodigo });
    } catch {
      aplicar({ tipo: "falhou", mensagem: "Não deu para enviar o e-mail agora." });
    }
  }

  async function enviar(e: React.FormEvent) {
    e.preventDefault();
    if (!config?.supabaseUrl || !config.chavePublica) return;
    try {
      if (tela.fase === "esqueci") {
        aplicar({ tipo: "ocupou" });
        const r = await fetch("/api/conta/senha", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-IPD-Notes": "1" },
          body: JSON.stringify({ email }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.erro ?? "Não deu para enviar agora. Tente de novo.");
        aplicar({ tipo: "link-enviado", aviso: AVISO_DE_ESQUECI, pedirCodigo: false });
        return;
      }
      if (tela.fase === "criar" && !tela.linkPedido) {
        await pedirLink(true);
        return;
      }
      if (tela.fase === "criar") {
        aplicar({ tipo: "ocupou" });
        const r = await fetch("/api/conta", {
          method: "POST",
          headers: { "Content-Type": "application/json", "X-IPD-Notes": "1" },
          body: JSON.stringify({ email, senha, codigo }),
        });
        const d = await r.json().catch(() => ({}));
        if (!r.ok) throw new Error(d.erro ?? "Não deu para criar a conta.");
        aplicar({ tipo: "codigo-aceito" });
      }
      aplicar({ tipo: "ocupou" });
      const supabase = supabaseNoNavegador(config.supabaseUrl, config.chavePublica);
      if (tela.fase === "nova") {
        await supabase.auth.getSession();
        const { error } = await supabase.auth.updateUser({ password: senha });
        if (error) throw new Error("Não deu para guardar a senha nova. Abra de novo o link do e-mail.");
        window.location.replace("/");
        return;
      }
      const { error } = await supabase.auth.signInWithPassword({ email: email.trim(), password: senha });
      if (error) {
        if (/confirm/i.test(error.message)) throw new Error("Confirme o e-mail antes de entrar. Olhe a caixa de entrada.");
        throw new Error("E-mail ou senha não conferem.");
      }
      const reuniao = new URLSearchParams(window.location.search).get("reuniao");
      window.location.replace(ehUuid(reuniao) ? `/?ver=reunioes&reuniao=${reuniao}` : "/");
    } catch (e) {
      aplicar({ tipo: "falhou", mensagem: e instanceof Error ? e.message : "Não deu certo. Tente de novo." });
    }
  }

  const senhaNova = criandoSenha(tela);
  const titulo = tela.fase === "criar" ? "Primeiro acesso" : tela.fase === "esqueci" ? "Esqueci a senha" : senhaNova ? "Crie a sua senha" : tela.fase === "nova" ? "Senha nova" : "Entrar nas suas notas";
  const apoio =
    tela.fase === "criar"
      ? "A senha só é criada depois que você abre o link enviado a este e-mail. Saber o endereço não basta."
      : tela.fase === "esqueci"
        ? "O link só chega se este e-mail for o da conta Supabase, ou se o projeto tiver envio próprio de e-mail."
        : senhaNova
          ? "Você abriu o link do e-mail. Escolha a senha. Ela precisa ter pelo menos 10 caracteres."
          : tela.fase === "nova"
            ? "Escolha a senha nova. Ela precisa ter pelo menos 10 caracteres."
            : "O caderno abre nesta tela.";

  return (
    <div className="rolagem rolagem--pagina">
      <form className="entrar" onSubmit={enviar}>
        <p className="boas-vindas__marca entrar__marca" aria-hidden="true">
          Notas<span className="ponto-quadrado" />
        </p>
        <h1 className="estado__titulo">{titulo}</h1>
        <p className="entrar__apoio">{apoio}</p>
        {semAcesso && (
          <p className="erro-campo" role="alert">
            Esta conta não tem acesso a este ipd-notes.
          </p>
        )}
        {config?.faltas?.length ? (
          <p className="erro-campo" role="alert">
            Falta configurar no servidor: {config.faltas.join(", ")}.
          </p>
        ) : null}
        {erroConfig && (
          <p className="erro-campo" role="alert">
            Não consegui falar com o servidor. Confira a internet e recarregue.
          </p>
        )}
        {tela.fase !== "nova" && (
          <label className="campo">
            <span className="rotulo">E-mail</span>
            <input type="email" autoComplete="email" required value={email} onChange={(e) => setEmail(e.target.value)} maxLength={200} />
          </label>
        )}
        {mostrarCodigo(tela) && (
          <label className="campo">
            <span className="rotulo">Código do e-mail</span>
            <input
              type="text"
              inputMode="numeric"
              autoComplete="one-time-code"
              required
              minLength={6}
              maxLength={64}
              value={codigo}
              onChange={(e) => setCodigo(e.target.value)}
            />
          </label>
        )}
        {mostrarSenha(tela) && (
          <label className="campo">
            <span className="rotulo">Senha</span>
            <input
              type="password"
              autoComplete={tela.fase === "entrar" ? "current-password" : "new-password"}
              required
              minLength={tela.fase === "entrar" ? 1 : 10}
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              maxLength={200}
            />
          </label>
        )}
        {tela.aviso && (
          <p className="estado__nota" role="status">
            {tela.aviso}
          </p>
        )}
        {tela.erro && (
          <p className="erro-campo" role="alert">
            {tela.erro}
          </p>
        )}
        <button className="botao botao--grande" disabled={tela.ocupado || !config}>
          {rotuloDoBotao(tela)}
        </button>
        {podeReenviar(tela) && (
          <button type="button" className="link-seta" disabled={tela.ocupado} onClick={() => void pedirLink(true)}>
            Enviar de novo
          </button>
        )}
        {tela.fase === "entrar" && (
          <button type="button" className="link-seta" onClick={() => aplicar({ tipo: "fase", fase: "esqueci" })}>
            Esqueci a senha
          </button>
        )}
        <button
          type="button"
          className="link-seta"
          onClick={() => {
            aplicar({ tipo: "fase", fase: tela.fase === "criar" ? "entrar" : "criar" });
            setCodigo("");
          }}
        >
          {tela.fase === "criar" ? "Já tenho conta" : "Primeiro acesso"}
        </button>
        <p className="estado__nota">Só e-mails liberados por quem instalou este ipd-notes conseguem entrar.</p>
      </form>
    </div>
  );
}
