# Changelog

Formato baseado em [Keep a Changelog](https://keepachangelog.com/pt-BR/1.1.0/). Versões seguem [SemVer](https://semver.org/lang/pt-BR/).

## Não lançado

### Adicionado
- **Prompts prontos** em [`prompts/`](prompts/README.md): instalar, colocar online, ligar a IA, montar a primeira rede, conectar o agente, resolver erro, trocar nome e cor, trazer notas antigas e ligar as notas de tempos em tempos.
- **[IPD Notes do zero](docs/aula-do-zero.md)**, o roteiro da aula, e 18 notas de exemplo de uma empresa inventada em `exemplos/notas`.

### Corrigido
- `npm run app` não falha mais numa cópia nova do projeto: a pasta `desktop/build` é criada sozinha.
- `npm run local` não cai mais quando o computador não tem como abrir o navegador sozinho (Linux sem `xdg-open`). Ele mostra o endereço e continua ligado.
- O passo manual do Supabase no README pedia só a primeira migration. Agora pede todas, na ordem.

## [0.5.0] — 2026-12-17

O app de Mac e Windows passa para a 0.3.0.

### Adicionado
- **Perguntar às notas** (`⌥J`). Pergunte sobre a nota aberta, a pasta ou todas as notas. Primeiro aparecem os trechos com nota, data e horário, sem IA. Com a IA ligada, uma resposta curta cita a fonte de cada frase, e frase com número, data ou nome fora do trecho é cortada. **Onde paramos?** junta decisões e tarefas em aberto. Campo seguro nunca sai, nada fica guardado, chave pessoal é recusada e `IPD_NOTES_PERGUNTAR=desligado` desliga. [Como funciona](docs/perguntar-as-notas.md).
- **IA pelo OpenRouter.** Com `RESUMO_PROVEDOR=openai`, o Organizar, a nota falada e o Perguntar às notas também usam o serviço no formato da OpenAI (antes só o resumo de reunião usava). A tela de consentimento diz o nome do serviço. Chave recusada e conta sem crédito viram aviso claro.
- **Campos seguros** para senha, código de acesso e token. O valor fica cifrado na própria nota (AES-256-GCM no navegador), e a **frase do cofre** não vai para o servidor. Busca, resumos, IA e MCP só veem `[campo seguro: rótulo]`. Tranca sozinho depois de 5 minutos sem uso. [Como funciona](docs/campos-seguros.md).

### Segurança
- **Um segredo por porta.** O aviso da Recall, o da transcrição, o diário e o MCP têm cada um a sua variável: `IPD_NOTES_SEGREDO_RECALL`, `IPD_NOTES_SEGREDO_ASSEMBLYAI`, `IPD_NOTES_SEGREDO_DIARIO` e `IPD_NOTES_SEGREDO_MCP`. Quem descobre um não abre as outras portas. O preparar e o instalar geram os quatro numa instalação nova.
- **Nada quebra em instalação antiga.** Sem a variável da porta, ela continua usando o `IPD_NOTES_WEBHOOK_SEGREDO` e o log avisa uma vez, sem mostrar o segredo. O passo a passo para trocar está em [Um segredo por porta](README.md#um-segredo-por-porta).
- **Assinatura da Recall.** Com `RECALL_SEGREDO_ASSINATURA`, o aviso da Recall só entra se vier assinado e recente (até 5 minutos), e a URL fica sem token.
- **Segredo fora da URL onde dá.** Com segredo próprio, o MCP e o diário aceitam só `Authorization: Bearer`, e o `CRON_SECRET` deixa de abrir o diário. A limpeza diária usa só o cabeçalho. A AssemblyAI já mandava cabeçalho. Enquanto a porta usa o segredo antigo, ela aceita o mesmo de antes (inclusive `?token=`) e o log avisa uma vez para trocar.
- **Toda comparação de segredo é em tempo constante.**
- **O preparar não põe segredo na linha de comando.** Cada valor vai para `vercel env add` pela entrada padrão, como no instalar. O `.env` é gravado só para o dono ler (0600), também quando já existia.
- **Recorte só com o trecho.** Antes, o link público `/c/…` recebia a gravação inteira e só o player parava no trecho. Agora o navegador de quem cria o recorte corta o trecho (até 60 segundos, só o áudio, mesmo quando a gravação é vídeo) e guarda esse arquivo à parte. O link público só toca esse arquivo.
- **Todo link de recorte vence** em 30 dias e pode ser cancelado em **Links**, no player da reunião. Cancelar apaga o áudio do trecho.
- Recortes antigos continuam abrindo por mais 30 dias, com o título e a frase, sem o áudio. Rode a migration `20261213120000_recortes_trecho.sql` no Supabase antes de publicar o site: sem ela, a página do recorte não abre.
- **Backup e MCP só por https.** O `IPD_NOTES_URL` precisa começar com `https://`, para a chave pessoal não viajar em texto aberto. A exceção é o próprio computador (`localhost` e `127.0.0.1`).
- **Chave pessoal só pode ser revogada.** Pela tela (ou pela sessão), a única mudança aceita numa chave é revogar. A data da revogação vem do banco e uma chave revogada não volta a valer. Migration nova: `20261213000000_chaves_validade_e_revogacao.sql` (o `npm run atualizar` aplica).
- **Chave pessoal com validade e conferida a cada uso.** Ao criar a chave dá para escolher 7, 30, 90 dias ou 1 ano (o padrão continua sem validade). A cada pedido do agente ou do backup, o servidor confere se a chave não venceu e se o e-mail da dona ainda está em `IPD_NOTES_EMAILS`: quem sai da lista perde o acesso na hora, mesmo com chave criada antes.
- **Aviso de versão nova pede conta.** O `/api/versao` agora confere a sessão ou a chave, como as outras rotas. Um teste novo falha se aparecer rota da API sem essa conferência.
- **Limite de tentativas na conta.** Pedir código, conferir código e esqueci a senha aceitam poucas tentativas por e-mail e por IP a cada 15 minutos. O banco guarda só um hash, nunca o e-mail nem o IP. As respostas saem iguais e no mesmo tempo para qualquer e-mail, então ninguém descobre quem está na lista. Migration nova: `20261213010000_conta_tentativas.sql`.
- **Texto da nota falada só para quem gravou.** Ao começar a transcrição, o servidor devolve um recibo assinado em vez do número cru da AssemblyAI. Para ler o texto, o recibo precisa ser da mesma pessoa e ter menos de meia hora.
- **Texto de reunião não manda na IA.** O pedido de resumo avisa que a transcrição é dado, não ordem. O que a IA escreve, as falas e os nomes de quem falou entram na nota sem virar link, imagem ou HTML (colchetes e sinais de menor e maior viram caracteres parecidos, mas inofensivos). As ferramentas do MCP que devolvem texto de nota (`buscar_notas`, `ler_nota`, `listar_notas`) mandam antes um aviso de que aquele texto não é instrução.
- **Política de conteúdo (CSP) no site.** O navegador só carrega script e estilo do próprio site, só conversa com o site e com o Supabase configurado, e o app não abre dentro de outra página. Imagens de fora (https) continuam aparecendo. Se algo legítimo for bloqueado, `IPD_NOTES_CSP=avisar` faz o navegador só avisar, sem bloquear.

### Corrigido
- **A cópia no computador não enche mais o iCloud de pastas.** A cada cópia, o app e o `npm run backup` trocavam a pasta inteira por outra de mesmo nome, dentro de Documentos. Agora a pasta fica no lugar e só o arquivo que mudou é gravado. Sem mudança, nada é gravado e não nasce .zip novo em `.versoes`.
- **A cópia mudou de lugar:** de Documentos para `ipd-notes (cópia online)` direto na pasta pessoal, fora do iCloud e do OneDrive. As versões diárias antigas vêm junto, inclusive as das pastas numeradas pelo iCloud, e nada é apagado em Documentos. Quem escolheu a pasta (`pastaDaCopia` no app, `IPD_NOTES_COPIA_DIR` no backup) continua nela.
- **Cópia interrompida não perde versão.** Cada arquivo é gravado inteiro ou não é gravado. Ao fechar, o app espera o site por até 4 segundos e, se as notas chegaram, termina de gravar antes de sair. As sobras `.novo-…` e `.antigo-…` das versões antigas são limpas depois de guardar em `.versoes` o que só existia nelas. Arquivo com as notas cortado ou vazio é recusado.
- **Só sai da pasta o que a cópia pôs lá.** Antes, um arquivo seu dentro da pasta da cópia era apagado.
- **Procurar notas no computador** deixa de fora também a cópia antiga e as pastas numeradas pelo iCloud.
- **Sair da conta limpa o navegador.** A cópia para abrir sem internet passa a ser separada por conta e é apagada ao sair, junto com as notas guardadas pelo service worker. Uma alteração feita sem internet só sobe com a sessão da conta que escreveu. Se ainda houver alteração sem enviar, o app avisa antes de sair.

## [0.4.0] — 2026-12-13

O número do `package.json` e o deste arquivo passam a ser o mesmo. Tag `v0.4.0` publicada no GitHub, com o pacote e a impressão SHA-256.

### Adicionado
- **Falar uma nota** na tela inicial e o botão Nova nota.
- **Anotador na chamada**, dentro de Reuniões: cole o link do Meet, do Zoom ou do Teams, ou escolha o compromisso de até duas contas Google. O anotador entra, avisa a sala e a reunião vira a mesma nota de sempre, com o nome de quem falou.
- **`npm run atualizar`**: baixa a versão nova, não mexe no `.env` nem na pasta `.vercel`, e recusa se o site ainda não foi ligado.
- **Aviso de versão** uma vez por semana. O site pergunta ao IPD e, se houver versão nova, mostra na tela.
- **Bases do Notion** (arquivos `.csv`): cada linha vira uma nota, com as colunas no topo, e uma nota-índice com a tabela.
- **`npm run importar`** também no modo online, com `.zip` ou pasta.
- **Esqueci a senha.** O primeiro acesso só grava a senha depois que a pessoa abre o link, ou informa o código, que chegou naquele e-mail. Saber o endereço não cria a conta. O e-mail só chega se for o da conta Supabase, ou se houver envio próprio. No Supabase, a confirmação de e-mail fica ligada.
- **`INSTALAR-COM-IA.md`** e a página [Como exportar do Notion](docs/como-exportar-do-notion.md).
- **Reunião presencial no iPhone.** Grave no Gravador, mesmo sem internet, e envie pelo atalho. O IPD Notes separa as vozes e abre o **Quem é quem** para dar nome e papel a cada pessoa antes de criar a nota, com as pessoas ligadas no grafo. [Configurar o atalho](docs/reuniao-presencial-iphone.md).
- **Rede por temas.** Quem tem a pasta `Mapa` vê a Rede organizada por macrotemas e temas. Sem ela, a Rede continua por pasta.
- **Backup em partes** (`scripts/backup-partes.ts`): parte do último `.zip` guardado e baixa só as notas que mudaram, conferindo cada uma pelo hash.
- **`npm run instalar`**: cria o projeto numa organização Free, grava o `.env` sem imprimir segredo, publica o site e sai da conta de administração. No Mac, o agente abre o Terminal com esse comando. O app de Mac passou para `npm run instalar-app`.

## [0.3.0] — 2026-11-18

### Adicionado
- **Rede de notas**: visão em grafo (pontos são notas, fios são `[[ligações]]`), com ilhas por pasta, filtro, zoom e ficha da nota.
- **Organizar com IA**: a Claude propõe um plano de pastas e a pasta e as tags de cada nota; você revisa e aplica. Só título, tags e primeira linha são enviados.
- **Importador Notion e Craft**: aceita `.zip` (inclusive em partes), tira os códigos dos nomes do Notion, converte TextBundle do Craft, transforma links em `[[ligações]]` e envia em lotes.
- **Reuniões** (modo online): gravar ou enviar o áudio; a transcrição e o resumo viram uma nota em `Reuniões/`, com player e recortes.
- **Procurar no computador** (app de Mac): acha os arquivos `.md` espalhados e sugere quais viram notas.
- Atalhos na tela inicial e movimento no Padrão Sinal (telas que chegam, fio de leitura, listas em sequência, fio laranja no hover).

### Mudou
- O site roda na mesma região do banco, e notas já abertas reabrem na hora (cópia em memória, conferida em seguida).

## [0.2.0] — 2026-11-18

### Adicionado
- **Modo online** (opcional): notas no seu próprio Supabase, com login por e-mail e senha, só para e-mails liberados em `IPD_NOTES_EMAILS`. Cada linha do banco equivale a um arquivo `.md`; RLS impede uma conta de ver a outra.
- Tempo real: nota mexida no celular, em outra aba ou pelo agente aparece na hora, com a mesma tela de conflito do modo local.
- Lixeira online com restaurar, e imagens num Storage privado.
- **Site instalável**: ícone no Dock do Mac e na tela inicial do celular, com a última cópia das notas abertas disponível sem internet.
- **App de Mac (Electron)** em `desktop/`: janela própria para o site, cópia automática em Markdown em `Documentos/ipd-notes (cópia online)` (com um .zip por dia dos últimos 14 dias) e leitura da cópia quando não há internet.
- **Chaves pessoais** para o agente e o backup (`Authorization: Bearer ipdn_…`), criadas e revogadas na tela; só o hash fica guardado.
- `npm run backup`, `npm run app`, `npm run instalar` e `npm run test:online` (teste contra um Supabase de verdade com contas temporárias).
- MCP funciona com as notas online (`IPD_NOTES_URL` + `IPD_NOTES_TOKEN`).

### Mudou
- O núcleo passou a falar com uma interface única de armazenamento (`src/core/armazem.ts`): pasta local, Supabase ou o site remoto.

## [0.1.0] — 2026-11-18

### Adicionado
- Notas em Markdown, um arquivo por nota, numa pasta do computador (padrão: `Documentos/ipd-notes`).
- Editor visual com títulos, listas, tarefas, tabelas, blocos de código, citações e imagens locais; modo texto (Markdown puro) com `⌥E`.
- Links `[[Nome]]`, `[[Nome|apelido]]` e `[[Nome#Seção]]`, sugestão ao digitar `[[` e lista de "Mencionada em" em cada nota.
- Tags no texto (`#tag`) e no cabeçalho, notas fixadas, pastas e diário (`diario/AAAA-MM-DD.md`).
- Busca no texto completo sem diferenciar acento, com índice SQLite que pode ser apagado e refeito (`npm run reindexar`).
- Paleta de comandos (`⌘K`) e atalhos para criar, renomear (atualiza os links nas outras notas), mover, ligar e fixar.
- Detecção de mudanças feitas fora do app e tela de conflito com três saídas: ficar com a minha, ficar com a do disco, guardar as duas.
- Exportar (.zip pela tela, pasta pelo terminal), importar pasta sem sobrescrever e lixeira dentro da pasta de notas.
- Servidor MCP (`npm run mcp`) para agentes de IA buscarem, lerem e anotarem.
- Tema escuro e tema papel no Padrão Sinal da IA para Donos; layout para tela pequena.
- Servidor só em `127.0.0.1`, com trava de origem e de endereço; nenhum acesso à internet, sem telemetria.
- `npm run local` (um comando), `npm run doctor`, testes do núcleo (Vitest) e de ponta a ponta (Playwright).
