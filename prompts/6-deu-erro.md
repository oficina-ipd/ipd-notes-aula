# 6. Deu erro

```text
O IPD Notes deu erro. Descubra a causa antes de mudar qualquer coisa.

A pasta do projeto é: <caminho da pasta ipd-notes>
Eu estava fazendo: <o que você fez>
Apareceu: <a mensagem, sem chave, senha nem dado de cliente>

1. Rode npm run doctor na pasta do projeto e leia o resultado.
2. Me diga a causa mais provável em uma frase e como você sabe.
3. Proponha a menor correção possível e espere o meu ok.
4. Depois de corrigir, prove que funcionou.

Não apague a pasta das notas, o .env nem a pasta .vercel. Não abra o .env. Não reinstale tudo como primeira tentativa.
Se o erro foi no instalador online, não leia o Terminal: me peça só a última linha.
```

## Os mais comuns

| O que aparece | O que fazer |
|---|---|
| "Seu Node.js é…" | Instale a versão LTS em [nodejs.org](https://nodejs.org) e abra um Terminal novo |
| "A porta 3210 está ocupada" | No Mac ou Linux: `PORT=3211 npm run local` |
| Windows não acha o comando ou corta o caminho | Coloque o projeto numa pasta sem espaço, como `C:\ipd-notes` |
| O código do primeiro acesso não chega | Ele só vai para o e-mail da conta Supabase. Veja também o spam |
| O site ficou fora do ar depois de dias parado | O Supabase gratuito pausa depois de 1 semana sem uso. Reative no painel |
| Convidei alguém e o código não chega | Configure um envio de e-mail próprio (SMTP) no Supabase. Sem ele, só a conta dona recebe |
| O agente diz que abriu, mas nada aparece na minha tela | Ele pode estar rodando num servidor. Rode o prompt 1 num agente do seu computador |
| O anotador não entra na chamada | Confira `RECALL_API_KEY` e a região. Enquanto isso, grave e envie o áudio |
| Liguei a chave e a IA não responde | Na Vercel, publique de novo. No computador, feche e abra o app |
