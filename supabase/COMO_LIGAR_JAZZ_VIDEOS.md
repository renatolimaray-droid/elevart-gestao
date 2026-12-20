# Como ligar os vídeos do professor na Jazz Guitar Academy

Estrutura pronta na página (aba **Vídeos** + painel **Admin vídeos**).
Falta **um passo único** para publicar para todos os alunos: criar a tabela
no Supabase. Enquanto isso não é feito, o painel já funciona em modo
rascunho neste aparelho (salva, pré-visualiza e exporta o catálogo).

## Passo único (5 minutos, uma vez só)

1. Abra o Supabase do Elevart e entre com GitHub.
2. Menu **SQL Editor** → **New query**.
3. Cole o conteúdo inteiro de `supabase/schema-jazz-videos.sql` e clique **Run**.
   (Peça ao Ryuji para colar por você se preferir — nunca cole senha em chat.)
4. Pronto: a tabela `jazz_videos` e o bucket `jazz-videos` existem.

## Como o Renato publica um vídeo (semana que vem, ao gravar)

1. Grave o vídeo. Duas opções:
   - **YouTube não listado** (recomendado p/ vídeo longo): suba no YouTube,
     visibilidade **Não listado**, copie o link.
   - **Upload direto**: arquivo até 50 MB (limite do plano grátis).
2. Abra a Jazz Guitar Academy → aba **Vídeos** → **Admin vídeos**.
3. Entre com o mesmo e-mail/senha de admin da Gestão Elevart.
4. Escolha o episódio (ex.: Temporada 1 · Episódio 1), título, descrição,
   categoria, nível, ordem, cole o link (ou escolha o arquivo) e a
   miniatura (opcional — do YouTube ela entra sozinha).
5. **Publicar para os alunos**. O vídeo aparece na aba Vídeos e dentro do
   episódio, para todo mundo, na hora.

## Sem o passo do Supabase ainda

- **Salvar rascunho neste aparelho**: guarda no celular e já mostra a
  prévia dentro do episódio (só neste aparelho).
- **Exportar catálogo**: baixa `jazz-videos.json`; enviando esse arquivo ao
  Ryuji, ele publica no site para todos (catálogo de reserva).

## Regras honestas

- Nenhum vídeo genérico: episódio sem vídeo mostra "gravação em breve".
- Leitura pública só de vídeo ativo; criar/editar/apagar só admin
  (`profiles.role = 'admin'`), igual à Gestão.
- A senha nunca fica salva na página; o login vale só na sessão aberta.
