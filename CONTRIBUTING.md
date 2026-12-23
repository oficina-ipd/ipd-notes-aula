# Contribuindo / Contributing

[Português](#português) · [English](#english)

---

## Português

Obrigado por querer ajudar. Aqui o padrão é simples: **clareza para leigo** e **cuidado com os dados**.

### Como ajudar (sem ser programador)

1. Use o ipd-notes no dia a dia.
2. Abra um **issue** com o template de feedback.
3. Conte o que quebrou, o que ficou confuso ou o que faltou.
4. Não cole o conteúdo de notas pessoais nem dados de clientes.

### Como ajudar com código

1. Abra um issue antes, descrevendo o problema ou a ideia.
2. Fork → branch curta (`fix/…`, `docs/…`, `feat/…`).
3. Mudança pequena e focada. Rode `npm run typecheck`, `npm test` e `npm run test:e2e`.
4. Pull request apontando o issue. O modelo do pull request traz a lista do que conferir.

### Regras do projeto

- **Os arquivos `.md` são a verdade.** Nada de guardar dado de nota só no SQLite: ele tem que poder ser apagado e refeito.
- **Nunca sobrescrever sem conferir a versão.** Toda gravação passa pelo hash da versão aberta.
- **Sem telemetria.** Serviço externo só os que o produto já usa, com a chave no servidor: Supabase (modo online, no projeto de cada pessoa), Anthropic, AssemblyAI, Recall.ai e Google Calendar.
- **Vale nos dois modos.** Toda regra nova entra no modo local (arquivos `.md`) e no online (Supabase), atrás da interface `Armazem`.
- **Ficam de fora:** cobrança, servidor central da oficina, edição simultânea, loja de plugins e sites públicos.
- **Falha de segurança não vai em issue.** Veja o [SECURITY.md](./SECURITY.md).
- **Tela em português do Brasil**, linguagem de dono de negócio, no Padrão Sinal (verde é ação; laranja só como ponto ou fio).
- README, `CHANGELOG` e tag de versão a cada mudança visível.

Dúvida? Abra um issue.

---

## English

Thanks for helping. The bar: **clear for non-programmers** and **careful with data**.

- Open an issue first, then a small focused PR from a short branch. Run `npm run typecheck`, `npm test`, and `npm run test:e2e`.
- `.md` files are the source of truth; the SQLite index must stay disposable.
- Never overwrite without checking the version hash.
- No telemetry. External services only those the product already uses, keys on the server: Supabase (online mode, each person's own project), Anthropic, AssemblyAI, Recall.ai and Google Calendar.
- Every rule applies to both modes (local `.md` files and online Supabase) behind `Armazem`.
- Out of scope: billing, a central hosted server, real-time collaboration, plugin marketplace, public sites.
- Security problems: see [SECURITY.md](./SECURITY.md), never a public issue.
