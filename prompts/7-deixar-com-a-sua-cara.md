# 7. Deixar com a sua cara

Troca o nome que aparece no app, a cor principal e o ícone. A licença é MIT: a cópia é sua.

**Antes:** o app já funcionando pelo prompt 1. Teste no computador antes de publicar.

```text
Quero deixar o meu IPD Notes com a cara da minha empresa.

A pasta do projeto é: <caminho da pasta ipd-notes>
Nome: <nome que aparece no app>
Cor principal: <cor ou código, por exemplo #2563eb>
Ícone: <caminho de uma imagem quadrada de 1024 px, ou "manter">

1. Leia o AGENTS.md do projeto. Faça uma cópia da pasta antes, sem o .env, ao lado da original.
2. Troque o nome só onde ele aparece para a pessoa: src/ui/Lateral.tsx (a marca), src/ui/App.tsx (os dois document.title), app/layout.tsx (title), app/manifest.ts (name) e app/entrar/page.tsx (title).
3. Não troque nomes internos: "ipd-notes-tema", o canal que começa com "ipd-notes-", as tabelas ipd_notes_, as variáveis IPD_NOTES_ nem a pasta das notas. Trocar isso pode quebrar o app ou esconder as minhas notas.
4. Troque a cor só em app/globals.css, nos dois temas: --verde, --verde-texto, --verde-hover, --verde-fundo, --selecao e as que começam com --destaque-. Confira se o texto continua fácil de ler no claro e no escuro.
5. Se eu mandei ícone, gere os tamanhos que já existem em public/icones e em app/icon.png.
6. Mantenha o arquivo LICENSE.
7. Rode npm run typecheck, npm test e npm run local. Me mostre o app nos dois temas.

Não publique nada antes do meu ok. Se já tenho o site online, me explique como publicar de novo sem mexer no banco.
```

**Atenção:** o `npm run atualizar` troca os arquivos do app pelos da versão nova. Guarde esta conversa: depois de atualizar, é só pedir a mudança de novo.
