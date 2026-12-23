# Campos seguros

Um campo seguro guarda uma senha, um código de acesso ou um token dentro da nota, cifrado. Só quem sabe a **frase do cofre** vê o valor.

## Como usar

1. Na barra do editor, clique no cadeado (**Campo seguro**).
2. Na primeira vez, crie a frase do cofre. Digite duas vezes. Use uma frase com várias palavras, de pelo menos 10 caracteres.
3. Escreva um rótulo, por exemplo "Senha do roteador", e o valor. Clique em **Salvar**.

O campo aparece na nota com o rótulo e o valor escondido (••••). Os botões:

- **Mostrar**: mostra o valor por 30 segundos.
- **Copiar**: copia o valor. Depois de 30 segundos, a área de transferência é limpa, se ainda tiver o valor.
- **Editar**: troca o rótulo ou o valor, ou apaga o campo.
- **Trancar**: fecha o cofre na hora.

## A frase do cofre

- **Se esquecer a frase, ninguém recupera esses campos, nem o suporte.** Anote a frase num lugar seguro, fora do IPD Notes.
- A frase é diferente da senha da conta. Ela não vai para o servidor e não fica guardada em lugar nenhum.
- Depois de digitada, ela fica aberta só nesta aba. Tranca sozinha depois de 5 minutos sem uso, quando você troca de aba ou de app e quando sai da conta.
- Use a mesma frase em todos os aparelhos. O aparelho lembra só um texto cifrado de controle, que serve para avisar quando a frase digitada não é a de sempre.
- Frase errada não estraga nada. Aparece o aviso e o campo fica como estava.

## O que fica no arquivo

No `.md`, o campo vira um bloco assim:

````
```ipd-seguro
rotulo: Senha do roteador
v1:…texto cifrado…
```
````

O rótulo fica visível. Não ponha segredo nele. O valor fica só cifrado, no modo local e no online, na exportação e no backup.

## Quem vê o quê

| Onde | O que aparece |
| --- | --- |
| Busca e resumo da lista | `[campo seguro: Senha do roteador]` |
| Organizar com IA, Ligar e resumos | `[campo seguro: Senha do roteador]` |
| Agentes pelo MCP | `[campo seguro 1: Senha do roteador]` |
| Arquivo `.md`, backup e exportação | O bloco cifrado |

Um agente que troca o texto inteiro da nota precisa manter cada linha `[campo seguro N…]`. Se faltar alguma, nada é gravado. Assim o agente não apaga o segredo sem ver.

## Detalhes técnicos

- Cifra no navegador, com WebCrypto: AES-256-GCM, IV aleatório de 12 bytes a cada gravação.
- Chave tirada da frase com PBKDF2-SHA256, 600 mil voltas, sal aleatório de 16 bytes.
- `v1:<sal>:<iv>:<cifra>`, tudo em base64url. Um formato novo entraria como `v2` sem quebrar os campos antigos.
- O código fica em `src/core/campo-seguro.ts` (formato e redação), `src/core/campo-seguro-cripto.ts` (cifra) e `src/ui/chave-dos-campos.ts` (a frase aberta na aba).
