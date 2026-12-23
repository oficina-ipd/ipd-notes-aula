# Reunião presencial no iPhone

O Gravador da Apple guarda o áudio no iPhone mesmo sem internet. O envio, a separação de vozes e o resumo precisam de conexão. O IPD Notes não usa a voz para reconhecer alguém de uma reunião para outra.

## Configurar uma vez

1. Num iPhone com **Botão de Ação**, abra **Ajustes → Botão de Ação** e escolha **Gravador**. Mantenha o botão pressionado para começar. Em outros iPhones, abra o app **Gravador** e toque em gravar. [Guia do iPhone](https://support.apple.com/pt-br/guide/iphone/iphe89d61d66/27/ios/27).
2. No IPD Notes, abra **Biblioteca → Chaves de acesso** e crie uma chave com o nome **Atalho do iPhone**. Use uma chave própria para poder revogá-la sem afetar o backup nem os agentes.
3. Abra o arquivo assinado **Enviar-reuniao-ao-IPD-Notes.shortcut** no iPhone e adicione o atalho. Na configuração, cole a chave pessoal. A chave dá acesso à biblioteca. Não compartilhe o atalho já configurado.

## Gravar e revisar

1. Use o **Gravador** para começar e terminar a reunião. Quando tiver internet, selecione uma gravação e toque em **Compartilhar → Enviar reunião ao IPD Notes**. O atalho abre a reunião no site.
2. Depois da transcrição, abra **Quem é quem**. Ouça a amostra de cada voz e escolha uma nota de pessoa ou digite um nome novo. Preencha o papel nesta reunião. Deixe o nome vazio se não tiver certeza.
3. Toque em **Consolidar nota**. A nota liga os participantes confirmados e os projetos citados com nota existente. As notas de pessoas e de projetos mostram a reunião em **Quem cita esta nota**. Um novo perfil guarda o primeiro papel como sugestão para a próxima reunião.

Se o atalho não estiver disponível, no Gravador toque em **Compartilhar → Salvar em Arquivos**. No IPD Notes, abra **Reuniões → Enviar reunião presencial** e selecione o arquivo. Se algo falhar, não apague a gravação original do Gravador.

## Gerar para outra instalação

O fluxo exige a migração `20261202124500_reunioes_presenciais.sql` no Supabase e a aplicação atualizada. Use a URL da sua instalação. Não coloque chaves no comando nem distribua um arquivo já configurado.

```sh
python3 scripts/gerar-atalho-iphone.py --site https://seu-ipd-notes.exemplo --saida /tmp/ipd-notes-iphone.wflow
shortcuts sign --mode anyone --input /tmp/ipd-notes-iphone.wflow --output Enviar-reuniao-ao-IPD-Notes.shortcut
```

O atalho usa a chave apenas para criar a reunião e iniciar a transcrição no IPD Notes. O arquivo M4A vai direto para o endereço temporário de envio do Supabase, sem a chave pessoal e sem passar pelo servidor da Vercel.
