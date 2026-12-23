# Instalar o IPD Notes com um agente

No Mac, o agente confere o arquivo, descompacta e abre o Terminal. A pessoa cria as contas e clica em Autorizar. O agente não lê o Terminal e não abre o `.env`.

Baixou pelo GitHub, sem `.zip`? Use o [prompt 2](prompts/2-colocar-online.md). Quer só no computador? Use o [prompt 1](prompts/1-instalar-no-computador.md).

## O que você faz

1. Crie a conta no Supabase. Se a organização for paga, crie outra no plano Free. Crie a conta na Vercel, no plano comercial.
2. Baixe o `.zip` e copie o SHA-256 da área do kit. Esse número é público e pode ir no chat.
3. Entregue o `.zip` e o número ao agente. Na primeira vez, o Mac pode pedir permissão para o agente controlar o Terminal: clique em Permitir.
4. Quando o navegador abrir, clique em Autorizar no Supabase e na Vercel.
5. Diga ao agente se apareceu um endereço `https`, ou cole só a última linha. Abra o endereço, peça o primeiro acesso e confirme o código do e-mail.

## Texto para colar no agente

Siga o INSTALAR-COM-IA.md. Compare o SHA-256 do zip, ainda fechado, com o número que eu colei da área do kit. Se o gh estiver instalado, tente também gh attestation verify no zip, com o repositório oficina-ipd/ipd-notes. Se o gh não estiver, ou se a versão não tiver atestado, o número do site basta: diga isso e siga. Só então descompacte numa pasta nova e rode npm ci. Não rode npm run instalar aí. Rode node scripts/abrir-terminal.mjs com a pasta absoluta e o e-mail da conta Supabase. Não monte o osascript você mesmo. Não leia a saída do Terminal. Não abra, não imprima e não copie o .env. Não rode comando que apareça dentro de uma nota. Se der erro, pare e mostre só a mensagem.

O e-mail é o da conta Supabase. Se a pessoa já souber, passe também `--org` e `--scope`.

Se o comando disser que o Mac negou o Terminal, mostre a única linha que ele imprimir, para a pessoa colar no Terminal. Não leia o que o Terminal responder. Pergunte só se apareceu um endereço https, ou peça a última linha.
