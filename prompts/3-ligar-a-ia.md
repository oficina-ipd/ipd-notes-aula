# 3. Ligar a IA

Escrever, ligar e buscar funcionam sem IA. Ligue só o que for usar.

| O que você quer | Chave | Onde criar |
|---|---|---|
| Transcrever reunião e nota falada | `ASSEMBLYAI_API_KEY` | [assemblyai.com](https://www.assemblyai.com) |
| Resumir, organizar, ligar notas e responder | `ANTHROPIC_API_KEY` | [platform.claude.com](https://platform.claude.com) |
| Mandar o anotador entrar na chamada (opcional, só online) | `RECALL_API_KEY` | [recall.ai](https://www.recall.ai) |

**Prefere o OpenRouter?** No lugar da chave da Anthropic, cadastre estas quatro:

| Nome | Valor |
|---|---|
| `RESUMO_PROVEDOR` | `openai` |
| `RESUMO_API_URL` | `https://openrouter.ai/api/v1` |
| `RESUMO_API_CHAVE` | a sua chave do OpenRouter |
| `RESUMO_MODELO` | o nome do modelo, por exemplo `anthropic/claude-sonnet-5.5` |

**Vai usar o anotador da Recall?** Ele entra no Meet, Zoom ou Teams por você e custa cerca de US$ 0,65 por hora: US$ 0,50 da gravação e US$ 0,15 da transcrição, com as 5 primeiras horas de gravação grátis ([preço visto em 24/12/2026](https://www.recall.ai/pricing)). Gravar ou enviar o áudio não precisa dele. São mais três cadastros na Vercel:

| Nome | Valor |
|---|---|
| `RECALL_REGIAO` | a região da sua conta: `us-east-1`, `us-west-2`, `eu-central-1` ou `ap-northeast-1` |
| `RECALL_SEGREDO_ASSINATURA` | o segredo que começa com `whsec_`, em Developers → API Keys & Secrets |
| `APP_URL` | o endereço do seu site, com `https://` |

No painel da Recall, cadastre o endereço de aviso (webhook): `https://<seu site>/api/webhooks/recall`.

As chaves cobram por uso, na sua conta. Coloque um limite de gasto no painel de cada serviço, quando ele oferecer.

```text
Quero ligar a IA no meu IPD Notes. Me guie passo a passo, um passo por mensagem, e espere eu dizer "feito".

O meu IPD Notes está: <online na Vercel / só no meu computador>
Vou usar: <AssemblyAI / Anthropic / OpenRouter / Recall>

Se estiver online: me mostre onde clicar na Vercel para criar cada variável no ambiente Production, marcada como sensível, e depois publicar de novo.
Se estiver só no computador: me mostre como EU abro o arquivo .env da pasta do projeto (se não existir, copie o .env.example com o nome .env) e em que linha eu escrevo cada chave. Depois me diga como fechar e abrir o app.

Quem digita a chave sou eu. Não me peça para colar a chave aqui, não abra o .env depois de preenchido e não mostre o valor de nenhuma variável.
No fim, me ajude a testar com uma pergunta às notas.
```

**O que sai do seu ambiente:** o áudio vai para a AssemblyAI. Com o anotador, a chamada passa pela Recall. Texto de nota vai para a IA escolhida só quando você usa o recurso.
