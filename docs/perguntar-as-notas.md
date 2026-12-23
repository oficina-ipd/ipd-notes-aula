# Perguntar às notas

Faça uma pergunta e o IPD Notes responde **só com o que está escrito nas suas notas**, mostrando de onde tirou cada frase. A memória dele são as notas: nada fica guardado em outro lugar.

## Como usar

1. Abra o painel com `⌥J` (`Alt+J`), pelo botão **Perguntar às notas** no topo, pela barra lateral ou pelo `⌘K`.
2. Escolha onde procurar:
   - **Esta nota**: só a nota aberta.
   - **Esta pasta**: a pasta da nota aberta, com as subpastas.
   - **Minhas notas**: todas.
3. Escreva a pergunta. Aparecem primeiro os **trechos** encontrados, com nota, data e horário (quando a nota é de reunião). Essa parte não usa IA.
4. Se o servidor tiver IA ligada, o botão **Responder com IA** escreve uma resposta curta. Cada frase leva a sua fonte (`F1`, `F2`…). Clique na fonte para abrir a nota e ver o trecho marcado.
5. **Onde paramos?** junta as decisões, as tarefas em aberto (`☐`) e o que foi dito por último no escopo escolhido.

## O que vai para a IA

- Só os trechos que você acabou de ver na tela (no máximo 6 notas e 12 trechos), o título de cada nota e a pergunta.
- **Campos seguros nunca saem**: nem o valor cifrado, nem o rótulo.
- O caminho dos arquivos não vai. As fontes viram `F1`, `F2`…
- Antes da primeira resposta, o painel pede o seu OK e explica isso.
- A IA é a mesma do resto do app, com a chave no servidor:
  - **Anthropic** (padrão), com `ANTHROPIC_API_KEY`.
  - **OpenRouter** ou outro serviço no formato da OpenAI: `RESUMO_PROVEDOR=openai`, `RESUMO_API_URL=https://openrouter.ai/api/v1`, `RESUMO_API_CHAVE` e o modelo em `IPD_NOTES_MODELO_IA` (ou `RESUMO_MODELO`), por exemplo `anthropic/claude-haiku-5.5`. O OpenRouter repassa o texto ao dono do modelo escolhido.
- A tela de consentimento diz o nome do serviço que vai receber o texto.
- Sem chave, o painel mostra só os trechos.

## Como ele evita inventar

- Uma frase que cita fonte que não existe é cortada.
- Uma frase com número, data ou nome que não está no trecho citado é cortada.
- Se a nota mudou entre a busca e a resposta, ele pede para buscar de novo em vez de responder com texto velho.
- Quando não acha, diz que não achou.

## Segurança

- Funciona só dentro do app, com a sua sessão. Chave pessoal (`Authorization: Bearer`) é recusada, para um agente de fora não usar a IA em seu nome.
- Nada é guardado: nem a pergunta, nem a resposta.
- Para desligar no servidor, use `IPD_NOTES_PERGUNTAR=desligado`.
- Funciona igual no modo local e no modo online.
