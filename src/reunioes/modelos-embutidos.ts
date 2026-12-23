// Modelos de resumo embutidos no código: na Vercel não dá para ler templates/*.md do disco.
// Cada modelo é um Markdown com cabeçalho YAML (nome, descricao, prefixos, secoes) e, depois, as instruções para a IA.
// Para criar um modelo novo, acrescente uma entrada aqui; a chave é o id do modelo.

export const MODELOS_EMBUTIDOS: Record<string, string> = {
  "padrao": `---
nome: Padrão
descricao: Qualquer reunião. Resumo em 5 tópicos, decisões, próximos passos com dono e perguntas em aberto.
prefixos: []
secoes:
  - chave: resumo
    titulo: Resumo
    tipo: lista
    instrucao: Exatamente 5 tópicos curtos com o que importa da conversa, na ordem em que apareceu.
  - chave: decisoes
    titulo: Decisões
    tipo: lista
    instrucao: Só o que foi decidido de fato, com as palavras de quem decidiu. Ideia solta não é decisão.
  - chave: proximos_passos
    titulo: Próximos passos
    tipo: tarefas
    instrucao: Cada compromisso assumido, com quem ficou responsável e o prazo, se foi dito.
  - chave: perguntas
    titulo: Perguntas em aberto
    tipo: lista
    instrucao: Dúvidas que ficaram sem resposta ou dependem de alguém.
---
Você está resumindo uma reunião para o dono de um negócio reler daqui a um mês e entender em 30 segundos o que aconteceu.

Escreva em português do Brasil, frases curtas, sem jargão. Use o nome das pessoas quando a transcrição disser o nome; senão use o rótulo que aparece (por exemplo "Pessoa 1").
`,
  "vendas": `---
nome: Vendas
descricao: Conversa com cliente ou lead. Além do padrão, puxa dor, objeções, orçamento e o próximo passo comercial.
prefixos: [vendas, venda, comercial, sales]
secoes:
  - chave: resumo
    titulo: Resumo
    tipo: lista
    instrucao: Exatamente 5 tópicos curtos com o que importa da conversa.
  - chave: dor
    titulo: Dor do cliente
    tipo: lista
    instrucao: O problema que o cliente descreveu, com as palavras dele. Números só se ele disse.
  - chave: objecoes
    titulo: Objeções
    tipo: lista
    instrucao: Receios, travas e "mas" que o cliente levantou, e como ficou cada um.
  - chave: orcamento
    titulo: Orçamento e decisão
    tipo: lista
    instrucao: O que foi dito sobre valor, prazo de compra e quem decide. Se nada foi dito, deixe vazio.
  - chave: decisoes
    titulo: Decisões
    tipo: lista
    instrucao: Só o que foi decidido de fato.
  - chave: proximos_passos
    titulo: Próximos passos
    tipo: tarefas
    instrucao: Cada compromisso assumido, de qualquer lado, com responsável e prazo se foi dito.
  - chave: perguntas
    titulo: Perguntas em aberto
    tipo: lista
    instrucao: Dúvidas sem resposta.
---
Você está resumindo uma conversa de vendas para o dono do negócio decidir o próximo passo com esse cliente.

Seja fiel ao que o cliente disse. Não suavize objeção, não aumente interesse e não invente valor, prazo ou temperatura do lead.
`,
  "1a1": `---
nome: 1 a 1
descricao: Conversa individual com alguém do time. Puxa como a pessoa está, bloqueios, combinados e feedback.
prefixos: [1a1, 1on1, one-on-one, individual]
secoes:
  - chave: resumo
    titulo: Resumo
    tipo: lista
    instrucao: Exatamente 5 tópicos curtos com o que importa da conversa.
  - chave: como_esta
    titulo: Como a pessoa está
    tipo: lista
    instrucao: O que a pessoa disse sobre carga, ânimo e momento. Só o que ela disse, sem diagnóstico.
  - chave: bloqueios
    titulo: Bloqueios
    tipo: lista
    instrucao: O que está travando o trabalho e de quem depende destravar.
  - chave: feedback
    titulo: Feedback trocado
    tipo: lista
    instrucao: Feedback dado e recebido, dos dois lados.
  - chave: proximos_passos
    titulo: Combinados
    tipo: tarefas
    instrucao: Cada combinado, com responsável e prazo se foi dito.
  - chave: perguntas
    titulo: Perguntas em aberto
    tipo: lista
    instrucao: O que ficou para a próxima conversa.
---
Você está resumindo uma conversa 1 a 1 entre o dono e alguém do time. Tom respeitoso e neutro. Não faça julgamento sobre a pessoa.
`,
  "mentoria": `---
nome: Mentoria
descricao: Mentoria, consultoria ou aula particular. Puxa conselhos, exemplos citados e lição de casa.
prefixos: [mentoria, consultoria, aula]
secoes:
  - chave: resumo
    titulo: Resumo
    tipo: lista
    instrucao: Exatamente 5 tópicos curtos com o que importa da conversa.
  - chave: conselhos
    titulo: Conselhos e ideias
    tipo: lista
    instrucao: Recomendações práticas que apareceram, de quem veio cada uma.
  - chave: referencias
    titulo: Ferramentas, livros e exemplos citados
    tipo: lista
    instrucao: Nomes de ferramentas, livros, empresas ou casos mencionados, como foram ditos.
  - chave: proximos_passos
    titulo: Lição de casa
    tipo: tarefas
    instrucao: O que cada um ficou de fazer até o próximo encontro.
  - chave: perguntas
    titulo: Perguntas em aberto
    tipo: lista
    instrucao: Dúvidas para levar ao próximo encontro.
---
Você está resumindo uma mentoria para quem recebeu revisar depois e colocar em prática. Priorize o que dá para aplicar na semana.
`,
};
