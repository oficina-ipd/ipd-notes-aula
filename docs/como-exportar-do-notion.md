# Como exportar do Notion

Isto traz páginas, imagens e bases. Cada linha da base vira uma nota. As colunas ficam no topo dessa nota, e uma nota-índice guarda a tabela.

1. No Notion, abra a página que você quer levar. Para levar o espaço inteiro, abra Settings → Settings e escolha Export all workspace content.
2. Formato: **Markdown & CSV**.
3. Inclua as subpáginas e, se quiser as fotos, crie as pastas para os arquivos.
4. Baixe o `.zip`.
5. Na tela do IPD Notes, em Biblioteca → Importar, solte o `.zip`.
6. Se o arquivo passar de 3,5 MB, não use a tela. No computador, na pasta do ipd-notes, rode `npm run importar -- ~/Downloads/o-arquivo.zip`. No modo online, crie o Primeiro acesso antes desse comando.

O que não entra: PDF e outros arquivos que não são imagem. Um `.csv` só com o cabeçalho, sem linhas, também fica de fora.

Não há capturas nesta página. Os nomes dos menus do Notion podem mudar; se um passo não bater com a tela, o caminho é o export em Markdown e CSV.
