# IPD Notes do zero

O roteiro da aula. Faça na ordem e pare quando já resolver o seu caso.

## O que você vai ter

Um caderno em que cada nota liga em outra com `[[Nome da nota]]`. Essas ligações viram uma rede: cliente, projeto, reunião e decisão ficam conectados. A cópia é sua: ela não passa pela Oficina IPD.

## Escolha o caminho

| | No seu computador | Online |
|---|---|---|
| Abre no celular | — | ✓ |
| Reunião vira nota | — | ✓ |
| Funciona sem internet | ✓ | em parte ([veja](#no-celular-sem-internet)) |
| Precisa de conta | — | Supabase e Vercel |
| Uso na empresa sem mensalidade | ✓ | — |

Os dois não sincronizam entre si. Para mudar, exporte de um e importe no outro.

## Quanto custa

Preços e regras vistos nos sites oficiais em 23 e 24/12/2026. Podem mudar.

| Peça | Custo | Atenção |
|---|---|---|
| IPD Notes | US$ 0 | Código aberto, licença MIT |
| [Supabase Free](https://supabase.com/pricing) | US$ 0 | Pausa após 1 semana sem uso, 500 MB de banco, 1 GB de arquivos, sem backup automático |
| [Vercel Hobby](https://vercel.com/legal/terms) | US$ 0 | Só uso pessoal ou não comercial |
| Vercel Pro | US$ 20 por pessoa ao mês | Para usar na empresa |
| [AssemblyAI](https://www.assemblyai.com/pricing) | cerca de US$ 0,23 por hora de áudio | Conta nova ganha US$ 50 de crédito |
| Anthropic ou OpenRouter | por uso | Só quando você usa a IA |
| [Recall.ai](https://www.recall.ai/pricing) | cerca de US$ 0,65 por hora de chamada | Só se quiser o anotador que entra na chamada: US$ 0,50 da gravação e US$ 0,15 da transcrição. As 5 primeiras horas de gravação são grátis |

## Passo a passo

1. **Separe:** Node.js LTS ([nodejs.org](https://nodejs.org)), Git e um agente de código.
2. **Instale no computador** com o [prompt 1](../prompts/1-instalar-no-computador.md).
3. **Veja a rede pronta:** em **Biblioteca**, na parte Importar, clique em **Escolher pasta** e escolha [`exemplos/notas`](../exemplos/notas). Depois abra **Rede**.
4. **Crie 5 notas suas** e ligue uma na outra com `[[`.
5. **Conecte seu agente** com o [prompt 5](../prompts/5-conectar-seu-agente.md) e monte a rede da empresa com o [prompt 4](../prompts/4-montar-a-primeira-rede.md).
6. **Coloque online**, se precisar do celular ou das reuniões, com o [prompt 2](../prompts/2-colocar-online.md). Hoje, no Mac.
7. **Ligue a IA**, se quiser, com o [prompt 3](../prompts/3-ligar-a-ia.md).

Depois, quando quiser:

- **Trazer as notas antigas** com o [prompt 8](../prompts/8-trazer-notas-antigas.md).
- **Ligar as notas de tempos em tempos** com o [prompt 9](../prompts/9-ligar-as-notas-sempre.md).
- **Trocar nome e cor** com o [prompt 7](../prompts/7-deixar-com-a-sua-cara.md).

Travou? Use o [prompt 6](../prompts/6-deu-erro.md).

## Três regras

- **Chave é senha.** Não vai para chat, print nem grupo.
- **Senha não vai no texto da nota.** Use o **Campo seguro** (o cadeado na barra do editor) ou um cofre de senhas. O Campo seguro é cifrado com uma frase que só você sabe. Esqueceu a frase, ninguém recupera. [Como funciona](campos-seguros.md).
- **Backup toda semana.** Em **Biblioteca → Baixar .zip**. O Supabase gratuito não faz sozinho.

## Reuniões: três jeitos

| Jeito | O que precisa | Quando usar |
|---|---|---|
| Gravar ou enviar o áudio | Modo online e AssemblyAI | O mais barato. Serve para conversa presencial |
| Anotador entra no Meet, Zoom ou Teams | Modo online e [Recall.ai](https://www.recall.ai/pricing), à parte | Quando você não quer gravar |
| Colar a transcrição numa nota | Nada | Quando a chamada já gera a transcrição |

O resumo usa a Anthropic ou o OpenRouter. Avise e peça autorização antes de gravar.

## No celular, sem internet

- **Ler:** abre a última cópia das notas que já estavam no aparelho.
- **Escrever:** numa nota que já estava aberta, o texto fica no aparelho e sobe quando a internet volta. Espere aparecer "Salvo" antes de sair da conta.
- **Criar nota nova ou gravar pelo microfone do app:** precisa de internet.
- **Áudio sem internet:** grave no Gravador do celular. Depois, com internet, envie em **Reuniões → Enviar reunião presencial**. No iPhone há [um atalho para isso](reuniao-presencial-iphone.md).

## O que a rede faz sozinha

- **Na hora:** `[[Nome da nota]]` cria a ligação, e a nota citada mostra quem fala dela.
- **Quando você pede:** o **Organizar** e o **Ligar com IA** sugerem, e você aprova.
- **De tempos em tempos:** o app não faz isso sozinho. Quem faz é o seu agente, com uma rotina. O texto pronto está no [prompt 9](../prompts/9-ligar-as-notas-sempre.md).

A busca (`⌘K` ou `Ctrl+K`) procura palavras, sem ligar para acento. Para perguntar com as suas palavras, use **Perguntar às notas**.

## Várias pessoas no mesmo IPD Notes

- Cada e-mail liberado tem o próprio caderno e **não vê as notas dos outros**.
- **Ainda não existe** nota compartilhada nem gestor vendo as notas do time.
- Para liberar outra pessoa no modo online, coloque o e-mail em `IPD_NOTES_EMAILS`, na Vercel, e configure um envio de e-mail próprio (SMTP) no Supabase. Sem ele, o código do primeiro acesso só chega ao e-mail da conta Supabase.

## A primeira semana

- **Todo dia:** uma nota curta com o que você decidiu e quem está envolvido.
- **Toda reunião:** uma nota ligada ao cliente, ao projeto e ao próximo passo.
- **Na sexta:** abra a rede. Ponto solto? Ligue ou jogue fora.
