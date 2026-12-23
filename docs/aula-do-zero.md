# IPD Notes do zero

O roteiro da aula. Faça na ordem e pare quando já resolver o seu caso.

## O que você vai ter

Um caderno em que cada nota liga em outra com `[[Nome da nota]]`. Essas ligações viram uma rede: cliente, projeto, reunião e decisão ficam conectados. Cada pessoa tem a própria cópia. Ninguém entra na sua.

## Escolha o caminho

| | No seu computador | Online |
|---|---|---|
| Abre no celular | — | ✓ |
| Reunião vira nota | — | ✓ |
| Funciona sem internet | ✓ | só leitura da última cópia |
| Precisa de conta | — | Supabase e Vercel |
| Uso na empresa sem mensalidade | ✓ | — |

Os dois não sincronizam entre si. Para mudar, exporte de um e importe no outro.

## Quanto custa

Preços e regras vistos nos sites oficiais em 23/12/2026. Podem mudar.

| Peça | Custo | Atenção |
|---|---|---|
| IPD Notes | US$ 0 | Código aberto, licença MIT |
| [Supabase Free](https://supabase.com/pricing) | US$ 0 | Pausa após 1 semana sem uso, 500 MB de banco, 1 GB de arquivos, sem backup automático |
| [Vercel Hobby](https://vercel.com/legal/terms) | US$ 0 | Só uso pessoal ou não comercial |
| Vercel Pro | US$ 20 por pessoa ao mês | Para usar na empresa |
| [AssemblyAI](https://www.assemblyai.com/pricing) | cerca de US$ 0,23 por hora de áudio | Conta nova ganha US$ 50 de crédito |
| Anthropic ou OpenRouter | por uso | Só quando você usa a IA |

## Passo a passo

1. **Separe:** Node.js LTS ([nodejs.org](https://nodejs.org)), Git e um agente de código.
2. **Instale no computador** com o [prompt 1](../prompts/1-instalar-no-computador.md).
3. **Veja a rede pronta:** em **Biblioteca**, na parte Importar, clique em **Escolher pasta** e escolha [`exemplos/notas`](../exemplos/notas). Depois abra **Rede**.
4. **Crie 5 notas suas** e ligue uma na outra com `[[`.
5. **Conecte seu agente** com o [prompt 5](../prompts/5-conectar-seu-agente.md) e monte a rede da empresa com o [prompt 4](../prompts/4-montar-a-primeira-rede.md).
6. **Coloque online**, se precisar do celular ou das reuniões, com o [prompt 2](../prompts/2-colocar-online.md). Hoje, no Mac.
7. **Ligue a IA**, se quiser, com o [prompt 3](../prompts/3-ligar-a-ia.md).

Travou? Use o [prompt 6](../prompts/6-deu-erro.md).

## Três regras

- **Chave é senha.** Não vai para chat, print nem grupo.
- **Dado sensível fica fora da nota comum.** Use um cofre de senhas.
- **Backup toda semana.** Em **Biblioteca → Baixar .zip**. O Supabase gratuito não faz sozinho.

## A primeira semana

- **Todo dia:** uma nota curta com o que você decidiu e quem está envolvido.
- **Toda reunião:** uma nota ligada ao cliente, ao projeto e ao próximo passo.
- **Na sexta:** abra a rede. Ponto solto? Ligue ou jogue fora.
