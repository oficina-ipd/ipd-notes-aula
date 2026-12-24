<p align="center">
  <img src="https://raw.githubusercontent.com/oficina-ipd/.github/main/assets/logo.png" alt="Oficina IPD" width="120" />
</p>

# ipd-notes

**Um caderno de notas bonito que guarda tudo em arquivos seus, no seu computador.**

Escreva, ligue uma nota na outra com `[[Nome da nota]]` e ache qualquer coisa na hora. Cada nota é um arquivo Markdown comum numa pasta sua: dá para abrir em qualquer editor, copiar, fazer backup e levar embora quando quiser. Sem conta, sem mensalidade, sem nada indo para a internet.

Inspirado no jeito de trabalhar de apps como o Craft, mas sem nuvem de ninguém no meio.

Feito pela [Oficina IPD](https://github.com/oficina-ipd), o braço open-source da comunidade [IA para Donos](https://www.iaparadonos.com/comunidade).

## Comece por aqui

| Quero | Vá para |
|---|---|
| Seguir a aula, do zero | [IPD Notes do zero](docs/aula-do-zero.md) |
| Colar um texto pronto no meu agente | [Prompts](prompts/README.md) |
| Ver uma rede montada antes de criar a minha | [18 notas de exemplo](exemplos/notas) |
| Instalar sozinho, só neste computador | [Instalação](#instalação) |

## Sua cópia, de graça

Uma tela de login que já está no ar é a cópia de quem instalou. Não é a sua. Cada pessoa sobe a própria, na conta dela. O banco pode ficar no plano gratuito do [Supabase](https://supabase.com). O site fica na [Vercel](https://vercel.com), no plano que ela aceita para uso comercial. O plano gratuito da Vercel não serve para empresa.

1. Crie a conta no Supabase. Se a organização for paga, crie outra no plano Free: o comando não cria projeto em organização paga. Crie a conta na Vercel, no plano que vale para uso comercial.
2. Baixe o projeto. Pelo GitHub, use `git clone https://github.com/oficina-ipd/ipd-notes-aula.git ipd-notes` e o [prompt 2](prompts/2-colocar-online.md): não há `.zip` para conferir. Pelo kit, baixe o `.zip`. Antes de descompactar, confira o SHA-256 na área do kit do IPD. Se a versão tiver atestado do GitHub, dá para conferir também com `gh attestation verify arquivo.zip --repo oficina-ipd/ipd-notes`. O passo a passo está no [INSTALAR-COM-IA.md](./INSTALAR-COM-IA.md).
3. O agente prepara a pasta (no kit, confere o SHA-256 e descompacta) e abre o Terminal com o comando pronto. Você clica em **Permitir** se o Mac pedir, e em **Autorizar** no Supabase e na Vercel.

O comando cria o projeto, liga a confirmação de e-mail, aplica as tabelas e publica o site. Ele não imprime chave nem senha. No fim, entrega um endereço. Abra, peça o **Primeiro acesso** e crie a senha só depois de confirmar o código do e-mail. Saber o endereço não cria a conta. Sem envio próprio, o código só chega no e-mail da conta Supabase.

Quem já tem o projeto e digitou as chaves no `.env` pode usar `npm run preparar`. O preparar lê a configuração pública e para se a confirmação de e-mail estiver desligada.

Uma vez por semana o seu site pergunta se há versão nova em `https://www.iaparadonos.com/api/ferramentas/ipd-notes/versao`. Essa pergunta leva só a versão instalada no endereço e, se você comprou o kit, a chave `IPD_NOTES_CHAVE_COMPRA` no cabeçalho `x-ipd-notes-chave` (nunca no endereço). O `npm run atualizar` só aplica o pacote se o SHA-256 informado pelo site bater com o do arquivo baixado. Nenhuma nota sai do seu caderno. Se o endereço não responder, o site trata como sem novidade. Dá para trocar o endereço com `IPD_NOTES_VERSAO_URL`. Quando aparecer o aviso, rode `npm run atualizar`.

Escrever, buscar e usar no celular funcionam sem inteligência artificial. A IA é opcional e pode ser um modelo barato. Veja [IA (opcional)](#5-ia-opcional-organizar-e-reunioes).

O passo a passo do agente está no [INSTALAR-COM-IA.md](./INSTALAR-COM-IA.md). Ele não abre o `.env` e não lista valor de chave. O que ele pode fazer está no topo de [AGENTS.md](./AGENTS.md). Ele não publica o repositório.

<p align="center">
  <img src="docs/telas/nota-escuro.png" alt="Uma nota aberta no ipd-notes, tema escuro" width="760" />
</p>

[Português](#o-que-faz) · [English](#english)

---

## O que faz

- **Notas bonitas, sem complicação.** Títulos, listas, tarefas, tabelas, código, citações e imagens. Os atalhos do Markdown funcionam enquanto você digita (`# ` vira título, `- ` vira lista, `[ ] ` vira tarefa).
- **Notas ligadas.** Escreva `[[` e escolha outra nota. No pé de cada nota aparece **quem cita ela**, com o trecho.
- **Busca instantânea.** `⌘K` (ou `Ctrl+K`) acha pelo título e pelo texto, sem se importar com acento: "reuniao" acha "Reunião".
- **Diário.** Uma nota por dia, num clique ou com `⌥D`.
- **Modelos de nota.** Nova nota já com Reunião, Projeto, Ideia ou Planejamento da semana. Toda nota na pasta `Modelos` vira um modelo seu; `{{data}}` e `{{titulo}}` são trocados na hora.
- **Sumário.** Nota com dois títulos ou mais ganha uma lista dos trechos para pular direto, fixa à direita na tela larga e num botão no celular.
- **Falar uma nota.** No início, o microfone grava. O texto entra na pasta do projeto que você citou. O áudio não fica salvo.
- **Fixadas, pastas e tags** (`#compras`, `#loja/estoque`).
- **Teclado primeiro.** Criar, renomear, mover, ligar e fixar sem tirar a mão do teclado. Renomear atualiza os links nas outras notas sozinho.
- **Mudou por fora? Ele percebe.** Se o arquivo mudar em outro editor, no iCloud ou pelo agente, a tela atualiza. Se você estava escrevendo, aparece uma tela para escolher a versão, sem perder nada.
- **Leva e traz.** Exporta tudo num `.zip` de arquivos Markdown e importa pastas do Craft, Obsidian, Notion exportado, etc.
- **Rede de notas.** Uma visão em grafo, no estilo do Obsidian: cada ponto é uma nota, cada fio é uma ligação, e as pastas viram ilhas.
- **Organizar com IA.** A Claude lê os assuntos, propõe as pastas e as tags, e você aprova antes de qualquer mudança. Usa a sua chave.
- **Importa do Notion e do Craft.** Solte o `.zip` da exportação: os códigos dos nomes somem e os links viram `[[ligações]]`.
- **Reuniões viram notas** (modo online). Mande o anotador entrar na chamada, grave ou envie o áudio; sai uma nota com resumo, próximos passos e a transcrição com horários.
- **Reunião presencial no iPhone.** Grave no Gravador mesmo sem internet. Ao enviar, o IPD Notes separa as vozes e pede nome e papel antes de criar a nota com ligações no grafo. [Configurar o atalho](docs/reuniao-presencial-iphone.md).
- **Perguntar às notas.** `⌥J` abre um painel: pergunte sobre uma nota, uma pasta ou tudo. Ele mostra os trechos com data e horário e, com a IA ligada, responde citando a fonte de cada frase. Campo seguro nunca sai. [Como funciona](docs/perguntar-as-notas.md).
- **Seu agente de IA pode usar as notas.** Um servidor MCP deixa o OpenBot (ou o Claude, ou outro agente) buscar, ler e anotar.

<p align="center">
  <img src="docs/telas/busca.png" alt="Busca com ⌘K achando notas pelo título e pelo texto" width="380" />
  <img src="docs/telas/inicio-papel.png" alt="Tela inicial no tema papel, com a nota de hoje e as fixadas" width="380" />
</p>

**Dois jeitos de usar:**
- **Local** (padrão): as notas são arquivos numa pasta do seu computador. Sem conta e sem internet.
- **Online** (opcional): as notas ficam no **seu** Supabase e você abre de qualquer lugar, inclusive pelo celular, com login. Tem app de Mac que guarda uma cópia em Markdown no computador. Veja [Modo online](#modo-online).

**Não faz (de propósito):** cobrança, rastreamento, servidor de sincronização de terceiros, edição ao mesmo tempo com outra pessoa, loja de plugins, publicar notas como site.

## Instalação

Você precisa do **Node.js 22.13 ou mais novo** ([nodejs.org](https://nodejs.org), versão LTS). Para conferir, rode `node -v` no terminal.

```bash
git clone https://github.com/oficina-ipd/ipd-notes-aula.git ipd-notes
cd ipd-notes
npm run local
```

Na primeira vez ele instala o que precisa e prepara o app (leva 1 ou 2 minutos). Depois abre sozinho em **http://127.0.0.1:3210**. Esse jeito é só neste computador, sem conta. Para abrir no celular, com a sua tela de login, use [Sua cópia, de graça](#sua-cópia-de-graça).

Para fechar: `Ctrl+C` no terminal. Para abrir de novo: `npm run local` na mesma pasta.

Se algo não funcionar, rode `npm run doctor`: ele confere a máquina e diz o que falta, em português.

## Onde ficam as suas notas

| O quê | Onde | Pode apagar? |
|---|---|---|
| **Suas notas** (`.md`) | `Documentos/ipd-notes` | Não: são os seus dados |
| Imagens coladas | `Documentos/ipd-notes/anexos` | Não |
| Notas do diário | `Documentos/ipd-notes/diario/2026-11-18.md` | Não |
| Lixeira | `Documentos/ipd-notes/.ipd-notes/lixeira` (pasta oculta) | Sim, quando quiser esvaziar |
| Índice de busca | macOS: `~/Library/Caches/ipd-notes` · Windows: `%LOCALAPPDATA%\ipd-notes` · Linux: `~/.cache/ipd-notes` | Sim, a qualquer hora |

O índice de busca é só uma cópia organizada para a busca ser instantânea. Se você apagar, o app refaz sozinho a partir dos arquivos. Ele fica fora da pasta de notas de propósito: assim o iCloud, o Dropbox ou o Google Drive não copiam um banco de dados no meio de uma gravação.

Para mudar a pasta, copie `.env.example` para `.env` e preencha:

```bash
IPD_NOTES_DIR=~/Library/Mobile Documents/com~apple~CloudDocs/Notas
```

### Como fica uma nota no disco

```markdown
---
tags: [ fornecedores ]
fixada: true
---
# Café Grão Bom

Contato da Ana, entrega às terças. Ver [[Plano da loja]]. #compras

- [ ] Pedir orçamento de 10 kg
```

O cabeçalho entre `---` só aparece se a nota tiver tag ou estiver fixada. Qualquer outra informação que você puser nele é mantida.

## Backup

As notas são arquivos comuns, então qualquer backup serve. Escolha um:

1. **Pasta na nuvem:** aponte `IPD_NOTES_DIR` para uma pasta do iCloud Drive, Dropbox ou Google Drive. Se o arquivo mudar em outro computador, o app percebe.
2. **Cópia de tempos em tempos:** `npm run exportar` copia tudo para `Downloads/ipd-notes-AAAA-MM-DD`. Ou pela tela: **Biblioteca → Baixar .zip**.
3. **Time Machine / backup do Windows:** já pega a pasta `Documentos`.

Para restaurar: copie os arquivos de volta para a pasta de notas (ou use **Biblioteca → Importar**). O índice se refaz sozinho.

## Atalhos

| Ação | Mac | Windows / Linux |
|---|---|---|
| Buscar, abrir ou criar | `⌘K` | `Ctrl+K` |
| Nova nota | `⌥N` | `Alt+N` |
| Nota de hoje | `⌥D` | `Alt+D` |
| Ligar a outra nota | `⌥L` ou `[[` | `Alt+L` ou `[[` |
| Renomear | `⌥R` | `Alt+R` |
| Mover de pasta | `⌥M` | `Alt+M` |
| Fixar | `⌥P` | `Alt+P` |
| Modo texto (Markdown puro) | `⌥E` | `Alt+E` |
| Barra lateral | `⌥B` | `Alt+B` |
| Perguntar às notas | `⌥J` | `Alt+J` |
| Salvar agora (salva sozinho de qualquer jeito) | `⌘S` | `Ctrl+S` |
| Todos os atalhos | `⌥/` | `Alt+/` |

## Comandos

| Comando | O que faz |
|---|---|
| `npm run local` | Liga o app (instala e prepara na primeira vez) |
| `npm run doctor` | Confere se a máquina está pronta |
| `npm run reindexar` | Apaga e refaz o índice de busca. Nenhuma nota muda |
| `npm run exportar -- [destino]` | Copia a biblioteca para uma pasta nova |
| `npm run importar -- <pasta ou .zip>` | Traz Notion, Craft ou Markdown para `importadas/`. No modo online, grava no seu Supabase |
| `npm run mcp` | Servidor MCP para agentes de IA (veja abaixo) |
| `npm run backup` | Modo online: cópia em Markdown das notas no computador |
| `npm run preparar` | Modo online: cria as tabelas e publica o site a partir das chaves do `.env` |
| `npm run atualizar` | Baixa a versão nova do site que já é seu. Não mexe no `.env` nem na pasta `.vercel` |
| `npm run instalar` | Cria o projeto Free, as tabelas e o site. A pessoa só autoriza no navegador |
| `npm run app` / `npm run instalar-app` | Monta o app de Mac e copia para Aplicativos |
| `npm run test:online` | Testa o modo online contra um Supabase de verdade (contas temporárias) |
| `npm test` | Testes do núcleo |
| `npm run test:e2e` | Teste de ponta a ponta no navegador |

## Modo online

Para usar de qualquer lugar. As notas ficam no **seu** projeto Supabase; o site fica na **sua** conta da Vercel. Ninguém mais tem acesso. O caminho curto é [Sua cópia, de graça](#sua-cópia-de-graça). Os passos abaixo são para quem prefere criar o projeto e colar as chaves na mão.

### 1. Banco (Supabase)

1. Crie um projeto no [Supabase](https://supabase.com) (ou use um que você já tenha; as tabelas têm prefixo `ipd_notes_` e não mexem nas outras).
2. No **SQL Editor** do painel, rode **todos** os arquivos de [`supabase/migrations`](supabase/migrations), um por vez, na ordem do nome (ou `supabase db push`). Só o primeiro não basta: reuniões, chaves e recortes dependem dos outros.
3. Em **Project Settings → API Keys**, copie a URL do projeto, a chave **publishable** e a chave **secret**.

### 2. Site (Vercel)

```bash
npx vercel deploy --prod
```

Na Vercel, em **Settings → Environment Variables**, cadastre:

| Variável | Valor |
|---|---|
| `IPD_NOTES_MODO` | `online` |
| `NEXT_PUBLIC_SUPABASE_URL` | URL do projeto |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | chave publishable |
| `SUPABASE_SECRET_KEY` | chave secret (só fica no servidor) |
| `IPD_NOTES_EMAILS` | seu e-mail (quem pode entrar; separe por vírgula) |

Abra o endereço do site, clique em **Primeiro acesso**, crie sua senha e entre. Pedir código, conferir código e esqueci a senha têm limite de tentativas (por e-mail e por IP, a cada 15 minutos); passou dele, espere alguns minutos.

### 3. Celular e Mac

- **Celular:** abra o site no Safari (iPhone) ou Chrome (Android) → Compartilhar → **Adicionar à Tela de Início**.
- **Mac, sem instalar nada:** no Safari, Arquivo → **Adicionar ao Dock**.
- **App de Mac com cópia no computador:** coloque `IPD_NOTES_URL=https://seu-site` no `.env` e rode:

```bash
npm run app        # monta o app (precisa do Node; leva alguns minutos na primeira vez)
npm run instalar-app   # copia para Aplicativos
```

O app abre suas notas numa janela própria e guarda uma cópia em Markdown em `ipd-notes (cópia online)`, direto na sua pasta pessoal: ao abrir, de hora em hora e ao fechar. Só o que mudou é gravado. Na subpasta oculta `.versoes` fica um .zip por dia em que algo mudou (os últimos 14). Sem internet, ele mostra essa cópia para leitura. É uma cópia: o que você editar direto nela é trocado pelo que está no site.

**Onde a cópia fica.** A pasta pessoal não vai para o iCloud nem para o OneDrive, ao contrário de Documentos e Mesa. Para usar outro lugar, feche o app e ponha `"pastaDaCopia": "/caminho/da/pasta"` no `config.json` do app (no Mac, em `~/Library/Application Support/ipd-notes/`). Para o `npm run backup`, use `IPD_NOTES_COPIA_DIR`. Prefira um lugar que não sincroniza.

**Vem de uma versão que usava Documentos?** A primeira cópia já vai para a pasta nova, e as versões diárias antigas são trazidas aos poucos, inclusive as que o iCloud espalhou em pastas como `ipd-notes (cópia online) 2`. Nada é movido nem apagado em Documentos: depois de conferir a pasta nova, você decide se apaga as antigas.

O app montado no seu próprio Mac abre sem aviso. O `.dmg` para outras pessoas não é assinado pela Apple: na primeira vez, clique com o botão direito no app → **Abrir**.

### 4. Chave pessoal (agente e backup)

No site: **Biblioteca → Chaves de acesso → Criar chave**. Copie a chave (ela aparece uma vez só) para o `.env` do computador:

```bash
IPD_NOTES_URL=https://seu-site
IPD_NOTES_TOKEN=ipdn_...
```

Com isso funcionam `npm run backup` (mesma cópia em Markdown do app, para rodar todo dia numa rotina) e o MCP do agente com as notas online. A chave pode ser revogada a qualquer momento na mesma tela. Ao criar, dá para escolher uma validade (7, 30, 90 dias ou 1 ano); sem validade, ela vale até ser revogada. A chave também para de valer na hora em que o seu e-mail sai de `IPD_NOTES_EMAILS`. O `IPD_NOTES_URL` precisa começar com `https://` (só `localhost` aceita `http://`).

### 5. IA (opcional): organizar e reuniões

Cadastre na Vercel as chaves que quiser usar. Sem elas, o resto funciona igual.

| Variável | Para quê |
|---|---|
| `ANTHROPIC_API_KEY` | Organizar pastas e, se você quiser, resumir reuniões. O modelo padrão é `claude-sonnet-5-5`. Um modelo mais barato entra em `IPD_NOTES_MODELO_IA` |
| `RESUMO_PROVEDOR` | `openai` para usar um serviço no formato da OpenAI (o OpenRouter, por exemplo) no lugar da Anthropic: vale para resumo de reunião, Organizar, nota falada e Perguntar às notas |
| `RESUMO_API_URL` | Endereço desse serviço (padrão `https://api.openai.com/v1`) |
| `RESUMO_API_CHAVE` | Chave desse serviço. Fica só no servidor |
| `RESUMO_MODELO` | Nome do modelo nesse serviço (ex.: `anthropic/claude-sonnet-5.5` no OpenRouter). O Organizar e o Perguntar usam `IPD_NOTES_MODELO_IA` quando ele existe |
| `ASSEMBLYAI_API_KEY` | Transcrição das reuniões |
| `IPD_NOTES_SEGREDO_RECALL`, `IPD_NOTES_SEGREDO_ASSEMBLYAI`, `IPD_NOTES_SEGREDO_DIARIO`, `IPD_NOTES_SEGREDO_MCP` | Um texto aleatório longo para cada porta: o aviso da Recall, o da transcrição, o diário e o MCP. O preparar gera numa instalação nova. Veja [Um segredo por porta](#um-segredo-por-porta) |
| `RECALL_SEGREDO_ASSINATURA` | O segredo `whsec_...` da Recall. Com ele, o aviso da Recall só entra se vier assinado |
| `CRON_SECRET` | Texto aleatório longo que protege a limpeza diária. O preparar gera |
| `IPD_NOTES_WEBHOOK_SEGREDO` | Antigo, um só para tudo. Continua valendo nas portas que ainda não têm segredo próprio |
| `APP_URL` | O endereço do seu site (ex.: `https://seu-site.vercel.app`) |
| `RECALL_API_KEY` | Anotador que entra no Meet, Zoom ou Teams. Região em `RECALL_REGIAO` (padrão `us-east-1`) |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Leitura da agenda, até duas contas. URI de redirecionamento: `{APP_URL}/api/reunioes/google/voltar` |
| `IPD_NOTES_PERGUNTAR` | `desligado` tira o **Perguntar às notas** deste servidor. Vazio = ligado (a resposta com IA usa a `ANTHROPIC_API_KEY` ou o serviço de `RESUMO_API_URL`, como o OpenRouter) |
| `IPD_NOTES_COFRE_CHAVE` | Cifra o refresh token do Google. Se vazio, usa `SUPABASE_SECRET_KEY` |

O que sai do seu ambiente: no **Organizar**, só o título, as tags e a primeira linha de cada nota vão para a Anthropic. Nas **Reuniões**, o áudio vai para a AssemblyAI e a transcrição para a Anthropic. Quando você envia o **anotador**, o link da chamada vai para a Recall.ai, que devolve as falas; a agenda Google é lida só das contas que você conectou. No **Perguntar às notas**, só os trechos que aparecem na tela (até 12), os títulos e a pergunta vão para a IA configurada, e só depois do seu OK. Com `RESUMO_PROVEDOR=openai`, o que iria para a Anthropic vai para o serviço de `RESUMO_API_URL` (o OpenRouter repassa ao dono do modelo). Tudo com a chave no servidor e só quando você usa o recurso.

### Segurança do modo online

- Só entram e-mails da lista `IPD_NOTES_EMAILS`. Cada nota tem dono, e o banco (RLS) impede uma conta de ver a outra; o app também filtra por dono em toda consulta.
- Imagens ficam num armazenamento privado, por dono.
- A chave secret do Supabase fica só no servidor. Chaves pessoais são guardadas só como hash.
- Pedidos que gravam pela tela exigem a identificação do app e a mesma origem do site.
- Cada porta de fora tem o próprio segredo, comparado em tempo constante. Onde dá para mandar cabeçalho, o segredo não vale na URL.
- O site manda uma política de conteúdo (CSP): o navegador só carrega script do próprio site, só conversa com o site e com o seu Supabase, e não deixa o app abrir dentro de outra página. Se algo legítimo for bloqueado, `IPD_NOTES_CSP=avisar` na Vercel (e um novo deploy) faz o navegador só avisar no console, sem bloquear.

### Um segredo por porta

São quatro portas que recebem pedidos de fora, cada uma com a sua variável:

| Porta | Variável | Como o segredo chega |
|---|---|---|
| Aviso da Recall (`/api/webhooks/recall`) | `IPD_NOTES_SEGREDO_RECALL` ou, melhor, `RECALL_SEGREDO_ASSINATURA` | Assinatura da Recall nos cabeçalhos. Sem `RECALL_SEGREDO_ASSINATURA`, vai no `?token=` da URL |
| Aviso da transcrição (`/api/webhooks/assemblyai`) | `IPD_NOTES_SEGREDO_ASSEMBLYAI` | Cabeçalho que o app pede para a AssemblyAI mandar |
| Diário (`/api/webhooks/diario`) | `IPD_NOTES_SEGREDO_DIARIO` | `Authorization: Bearer ...` |
| MCP pela internet (`/api/mcp`) | `IPD_NOTES_SEGREDO_MCP` | `Authorization: Bearer ...`. Pela URL, só enquanto usa o segredo antigo |

A limpeza diária (`/api/cron/manutencao`) usa o `CRON_SECRET`, só no cabeçalho, como a Vercel manda.

**Instalação antiga.** Se a variável de uma porta não existe, essa porta continua usando o `IPD_NOTES_WEBHOOK_SEGREDO`, como antes, e o log da Vercel avisa uma vez, sem mostrar o segredo. Nada quebra se você não mudar nada. Enquanto usa o segredo antigo, o diário e o MCP aceitam o mesmo de antes, inclusive `?token=` e o `CRON_SECRET`, e o log pede para trocar. Com segredo próprio, só o cabeçalho vale.

**Para trocar, uma porta por vez:**

1. Gere um texto aleatório longo (por exemplo, `openssl rand -base64 32`) e cadastre na Vercel, como sensível, a variável da porta. Publique de novo.
2. Atualize quem chama aquela porta. Diário e MCP: mande `Authorization: Bearer <segredo novo>`. A URL com `?token=` para de funcionar nessa porta. AssemblyAI: nada a fazer, o app manda o cabeçalho novo nas próximas transcrições. Recall: veja o passo 3.
3. Recall, o melhor caminho: no painel da Recall, abra Developers → API Keys & Secrets e crie o segredo do workspace. Contas antigas (de antes de 15/12/2025) também têm um segredo próprio no endpoint de webhook do painel. Cadastre em `RECALL_SEGREDO_ASSINATURA` (se forem dois, separe por espaço) e cole no painel da Recall o endereço sem token, `{APP_URL}/api/webhooks/recall`. Sem esse segredo, cadastre `IPD_NOTES_SEGREDO_RECALL` e troque no painel o token da URL.
4. Quando as quatro portas tiverem segredo próprio, apague o `IPD_NOTES_WEBHOOK_SEGREDO` da Vercel e do `.env`.

Se uma transcrição ou reunião estava em andamento na troca, o aviso dela pode ser recusado. A limpeza diária destrava essas reuniões sozinha.

## Usar com um agente de IA (MCP)

O MCP é a "tomada" que deixa um agente usar as suas notas. Ele lê e grava direto na pasta, com as mesmas regras do app: links e tags continuam certos e a tela aberta se atualiza sozinha.

Ferramentas que o agente ganha: `buscar_notas`, `ler_nota`, `listar_notas`, `listar_tags`, `criar_nota`, `acrescentar_na_nota`, `anotar_no_diario` e `substituir_texto`.

O agente nunca apaga nota. Para trocar o texto inteiro, ele precisa mandar a versão que leu: se você mexeu na nota depois, nada é gravado.

Configuração (troque o caminho pelo da sua pasta do ipd-notes):

```json
{
  "mcpServers": {
    "ipd-notes": {
      "command": "/caminho/para/ipd-notes/node_modules/.bin/tsx",
      "args": ["/caminho/para/ipd-notes/scripts/mcp.ts"]
    }
  }
}
```

No **OpenBot**, peça para o seu agente adicionar um servidor MCP com esse comando. No **Claude Desktop**, o bloco vai em `claude_desktop_config.json`. Não precisa deixar o app aberto para o MCP funcionar.

Com `IPD_NOTES_URL` e `IPD_NOTES_TOKEN` no `.env`, o MCP usa as notas online; sem eles, a pasta local.

## Permissões e privacidade

- **Rede:** o app só atende `127.0.0.1` (o próprio computador). Outro aparelho da rede não consegue abrir. Pedidos que gravam precisam de uma identificação que outros sites não conseguem mandar, e endereços diferentes de `127.0.0.1`/`localhost` são recusados.
- **Disco:** lê e grava só dentro da pasta de notas (e o índice na pasta de cache). Caminhos com `..` ou fora da pasta são recusados.
- **Internet:** nenhuma chamada. As fontes vêm junto com o app. A única exceção é imagem com endereço `https://` que você mesmo colar numa nota.
- **Sem telemetria:** nem do app, nem do Next.js (`NEXT_TELEMETRY_DISABLED=1`).
- **Sem segredos:** o app não usa chave nem senha. O `.env` serve só para escolher pasta e porta, e nunca vai para o Git.
- **Imagens:** só `png`, `jpg`, `gif`, `webp` e `avif`, conferidas pelo conteúdo do arquivo (não só pelo nome), até 20 MB.

## Como funciona por dentro

```mermaid
flowchart LR
  T["Tela (React + TipTap)"] -- "/api, só 127.0.0.1" --> S["Servidor local (Next.js)"]
  A["Agente de IA"] -- "MCP (stdio)" --> N
  S --> N["Núcleo (src/core)"]
  N -- "lê e grava" --> P[("Pasta de notas<br/>arquivos .md")]
  N -- "cópia para busca" --> I[("Índice SQLite<br/>pode apagar")]
  O["Observador de arquivos"] -- "mudou no disco" --> N
  O -- "eventos" --> T
```

- **Os arquivos `.md` são a verdade.** O índice SQLite (busca, links, tags) é refeito a partir deles a qualquer momento. Ele usa o SQLite que já vem no Node, então nada precisa ser compilado.
- **Uma nota = um arquivo.** O título é o nome do arquivo; os links `[[...]]` apontam pelo nome, por isso mover de pasta não quebra nada. Dois arquivos não podem ter o mesmo nome.
- **Editor visual sem perder nada.** O texto vira documento visual e volta para Markdown. Se uma nota tem algo que o editor visual não mostra (HTML, notas de rodapé), ela abre no modo texto para nada se perder.
- **Campos seguros só cifrados.** Um bloco ` ```ipd-seguro ` guarda o valor cifrado no navegador; o servidor nunca vê a frase do cofre. Tudo o que leva texto de nota para fora (busca, resumo, IA, MCP) passa por `redigirCamposSeguros` (`src/core/campo-seguro.ts`). Veja [Campos seguros](docs/campos-seguros.md).
- **Gravação segura.** Grava num arquivo temporário e troca de uma vez, para nunca deixar nota pela metade. Cada gravação confere a versão: se o arquivo mudou por fora, abre a tela de conflito em vez de sobrescrever.

| Pasta | O que tem |
|---|---|
| `src/core` | Núcleo: pasta de notas, índice, links, tags, busca, importar e exportar |
| `src/editor` | Conversão Markdown ⇄ editor e os links `[[...]]` |
| `src/ui` | Telas (React) no Padrão Sinal da IA para Donos |
| `src/online` | Modo online: Supabase, login, chaves pessoais e acesso remoto |
| `src/mcp` | Servidor MCP |
| `supabase/migrations` | Estrutura do banco do modo online |
| `desktop` | App de Mac e Windows (Electron) |
| `app/api` | Rotas do servidor local |
| `scripts` | Comandos de terminal (`local`, `doctor`, `mcp`…) |
| `tests` | Testes do núcleo (Vitest) e de ponta a ponta (Playwright) |

Stack: Next.js 15, React 19, TypeScript, TipTap, SQLite do Node (local), Supabase (online), Electron (app de Mac), Vitest e Playwright. A mesma base do [CRM do Dono](https://github.com/oficina-ipd/crm-do-dono-template).

## Limites conhecidos

- **Sem internet, no modo online:** dá para ler a última cópia. O texto escrito numa nota que já estava no aparelho sobe quando a conexão volta. Criar nota nova e gravar pelo microfone precisam de internet: sem ela, use o gravador do celular e envie depois.
- **Sem nota compartilhada:** cada e-mail liberado só vê as próprias notas. Ainda não há gestor vendo as notas do time.
- **Sem ligação automática agendada:** o app liga pelo `[[ ]]` e sugere quando você pede. Para rodar de tempos em tempos, use um agente com o [prompt 9](prompts/9-ligar-as-notas-sempre.md).
- **Cópia sem internet é por conta e sai junto com você.** Ao sair da conta, o navegador apaga a cópia daquela conta. Alteração feita sem internet que ainda não subiu se perde, e o app avisa antes.
- **Modo online e modo local não sincronizam entre si.** Para trocar, exporte de um e importe no outro.
- **Imagens:** só imagens como anexo; PDF e outros arquivos ainda não.
- **Importação:** do Notion entram páginas, imagens e bases (`.csv`: cada linha vira uma nota). Do Craft entram Markdown e TextBundle. Arquivos acima de 3,5 MB não sobem pela tela; nesse caso use `npm run importar`.
- **Windows e Linux:** o código foi pensado para os três sistemas, mas até aqui só foi testado no macOS.
- **Busca:** acha começo de palavra ("orç" acha "orçamento"), não o meio da palavra.
- **Aviso de segurança do Next 15:** o `npm audit` aponta falhas no PostCSS usado pelo Next 15 na hora de montar o app. Elas dependem de CSS vindo de fora, o que não acontece aqui, e o app só atende o próprio computador. Elas somem quando o projeto for para o Next 16.

## Perguntas

**Preciso saber programar?**
Não. Se o README pedir mais do que colar três comandos, abra um issue e a gente reescreve.

**Minhas notas vão para algum servidor?**
Não. Ficam na pasta do seu computador. Só saem se você colocar a pasta numa nuvem sua.

**Posso abrir as notas no Obsidian ou outro editor?**
Pode, ao mesmo tempo. Os links `[[...]]` são os mesmos e o ipd-notes percebe as mudanças.

**Apaguei uma nota sem querer.**
Ela está em `.ipd-notes/lixeira`, dentro da pasta de notas. É só mover o arquivo de volta.

**Deu erro. E agora?**
Rode `npm run doctor`. Se não resolver, abra um [issue de feedback](../../issues/new?template=feedback.md) com a mensagem de erro (sem dado pessoal).

## Changelog, licença e contribuição

- Mudanças: [CHANGELOG.md](./CHANGELOG.md). Versões saem com tag no Git.
- Licença: [MIT](./LICENSE).
- Para ajudar: [CONTRIBUTING.md](./CONTRIBUTING.md). Feedback por issue vale tanto quanto código.

---

## English

**A good-looking notebook that keeps everything in plain Markdown files on your own computer.**

Write, link notes with `[[Note name]]`, and find anything instantly. Every note is a normal `.md` file in a folder you own. No account, no subscription, nothing sent to the internet.

**Install** (Node.js 22.13+):

```bash
git clone https://github.com/oficina-ipd/ipd-notes-aula.git ipd-notes
cd ipd-notes
npm run local
```

It opens at http://127.0.0.1:3210. Notes live in `Documents/ipd-notes` (change with `IPD_NOTES_DIR` in `.env`). The SQLite search index lives in your OS cache folder and can be deleted any time: `npm run reindexar` rebuilds it.

A login screen that is already online belongs to whoever installed it. Each person uses their own [Supabase](https://supabase.com) organization on the Free plan and a [Vercel](https://vercel.com) site on a plan that allows commercial use. The free Vercel plan is not for a business. On a Mac, the agent checks the SHA-256, unzips, and opens Terminal.app with the install command. The person only clicks Allow and Autorizar. The agent does not open `.env`. The notebook works without an AI key. A cheap OpenAI-compatible model is optional, for meeting summaries.

**Features:** wiki links and backlinks, tags, daily notes, pinned notes, accent-insensitive full-text search, `⌘K` command palette, keyboard-first create/rename/move/link, tasks, tables, code blocks, local images, external-change detection with a safe conflict screen, zip/folder export, folder import, and an MCP server for AI agents (`npm run mcp`).

**Deliberately left out:** accounts, billing, telemetry, hosted sync, real-time collaboration, plugin marketplace, public sites.

**Backup:** copy the notes folder, keep it inside iCloud/Dropbox/Drive, or run `npm run exportar`.

License: [MIT](./LICENSE).
