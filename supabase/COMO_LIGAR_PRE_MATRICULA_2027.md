# Ligar a pré-matrícula Elevart 2027

A página pública e a fila de aprovação já estão no sistema. Falta **uma ativação no banco** para os pedidos serem gravados.

## Renato faz uma vez

1. Abra o Supabase do projeto ELEVART e entre com GitHub.
2. Toque em **SQL Editor**.
3. Toque em **New query**.
4. Cole todo o conteúdo de `schema-pre-matricula-2027.sql`.
5. Toque em **Run**.
6. Não cole senha, token ou chave em conversa nenhuma.

## Depois de ativar

- Link para alunos: https://renatolimaray-droid.github.io/elevart-gestao/pre-matricula-2027.html
- Gestão do Renato: https://renatolimaray-droid.github.io/elevart-gestao/
- No Gestão: **Alunos e matrículas → Pré-matrículas 2027 pendentes**.
- **Aprovar e matricular**: informe mensalidade e dia do vencimento. O sistema reaproveita aluno pelo e-mail, liga ao login existente e não duplica matrícula ativa do mesmo curso.
- **Recusar**: fecha o pedido sem criar aluno, matrícula, login ou cobrança.

## Segurança

- Público só envia pedido `pendente`.
- Público não lê pedidos nem dados de alunos.
- Envio não cria acesso, matrícula ou cobrança.
- Limite de 3 pedidos por e-mail/telefone em 24 horas, além de honeypot e espera no navegador.
- Só admin lê, aprova ou recusa.
