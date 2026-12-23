# 1. Instalar no computador

**Antes:** instale o Node.js, versão LTS, em [nodejs.org](https://nodejs.org).

**No fim:** o app abre em `http://127.0.0.1:3210`, só neste computador.

```text
Instale o IPD Notes neste computador, no modo local. Eu não programo: explique cada passo em uma frase.

1. Confira se o Node.js é 22.13 ou mais novo e se o Git existe. Se faltar algum, pare e me diga onde baixar.
2. Baixe https://github.com/oficina-ipd/ipd-notes-aula.git numa pasta nova chamada ipd-notes. No Windows, use um caminho curto e sem espaço, como C:\ipd-notes. Se já existir uma pasta com esse nome, não apague nem escreva por cima: me avise.
3. Leia o README.md e o AGENTS.md do projeto.
4. Rode npm run local e deixe ligado. Na primeira vez demora alguns minutos.
5. Confira se http://127.0.0.1:3210 abriu. Se a porta estiver ocupada, use outra e me diga qual.

Não crie conta em nenhum serviço, não abra o arquivo .env e não me peça chave nem senha.
No fim, me diga: o endereço, a pasta onde ficam as minhas notas, como fechar e como abrir amanhã.
```

**Sem agente:** abra o Terminal e cole, uma linha por vez.

```bash
git clone https://github.com/oficina-ipd/ipd-notes-aula.git ipd-notes
cd ipd-notes
npm run local
```
