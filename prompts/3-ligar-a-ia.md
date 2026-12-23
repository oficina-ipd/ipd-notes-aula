# 3. Ligar a IA

Escrever, ligar e buscar funcionam sem IA. Ligue só o que for usar.

| O que você quer | Chave | Onde criar |
|---|---|---|
| Transcrever reunião e nota falada | `ASSEMBLYAI_API_KEY` | [assemblyai.com](https://www.assemblyai.com) |
| Resumir, organizar, ligar notas e responder | `ANTHROPIC_API_KEY` | [platform.claude.com](https://platform.claude.com) |

**Prefere o OpenRouter?** No lugar da chave da Anthropic, cadastre estas quatro:

| Nome | Valor |
|---|---|
| `RESUMO_PROVEDOR` | `openai` |
| `RESUMO_API_URL` | `https://openrouter.ai/api/v1` |
| `RESUMO_API_CHAVE` | a sua chave do OpenRouter |
| `RESUMO_MODELO` | o nome do modelo, por exemplo `anthropic/claude-sonnet-5.5` |

As chaves cobram por uso, na sua conta. Coloque um limite de gasto no painel de cada serviço, quando ele oferecer.

```text
Quero ligar a IA no meu IPD Notes. Me guie passo a passo, um passo por mensagem, e espere eu dizer "feito".

O meu IPD Notes está: <online na Vercel / só no meu computador>
Vou usar: <AssemblyAI / Anthropic / OpenRouter>

Se estiver online: me mostre onde clicar na Vercel para criar cada variável no ambiente Production, marcada como sensível, e depois publicar de novo.
Se estiver só no computador: me mostre como EU abro o arquivo .env da pasta do projeto (se não existir, copie o .env.example com o nome .env) e em que linha eu escrevo cada chave. Depois me diga como fechar e abrir o app.

Quem digita a chave sou eu. Não me peça para colar a chave aqui, não abra o .env depois de preenchido e não mostre o valor de nenhuma variável.
No fim, me ajude a testar com uma pergunta às notas.
```

**O que sai do seu ambiente:** o áudio vai para a AssemblyAI. Texto de nota vai para a IA escolhida só quando você usa o recurso.
