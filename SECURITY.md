# Segurança / Security

[Português](#português) · [English](#english)

## Português

O IPD Notes guarda notas, reuniões e, com os campos seguros, senhas. Um problema de segurança merece cuidado.

### Como avisar uma falha

1. **Não abra issue** e não comente em pull request. Issue fica visível para todo mundo que tem acesso ao repositório.
2. Mande uma **mensagem direta para o João na comunidade IPD**, com:
   - o que você encontrou e onde (arquivo, tela ou rota);
   - como reproduzir, passo a passo;
   - o que alguém conseguiria fazer com isso.
3. **Não mande** chave, senha, token, conteúdo de nota nem dado de cliente. Se precisar mostrar um exemplo, invente.
4. Não teste em cópia que não é sua. Use a sua própria instalação.

Respondemos em até 7 dias. Quando a correção sair, ela entra no `CHANGELOG` e numa versão nova, e o `npm run atualizar` leva a correção para cada cópia.

### Versões que recebem correção

| Versão | Recebe correção |
|---|---|
| A mais nova (`main`) | ✓ |
| Anteriores | — (atualize com `npm run atualizar`) |

### O que já existe

- Cada pessoa vê só as próprias notas: toda consulta filtra por dono, e o banco tem RLS.
- Segredos só no servidor. Chaves pessoais guardadas só como hash.
- Sem telemetria. Serviço externo só os que o produto usa: Supabase, Anthropic, AssemblyAI, Recall.ai e Google Calendar.
- Pacote de instalação com impressão SHA-256 e atestado de origem do GitHub.

## English

Please **do not open a public issue** for security problems. Send a direct message to João in the IPD community with what you found, where, how to reproduce it and the impact. Never include keys, passwords, tokens, note content or customer data; invent examples if needed. Only test against your own installation. We reply within 7 days. Only the latest version receives fixes; update with `npm run atualizar`.
