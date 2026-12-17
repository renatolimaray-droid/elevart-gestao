# Como ligar o SongStarter IA (Lyria do Google) — passo a passo

Estado em 2026-12-17: tela pronta no Afinador (card "SongStarter IA",
EM PREPARAÇÃO), função do servidor e tabelas escritas. **Nada cobra
ninguém ainda.** Falta a conta/chave do Renato e 1 teste real.

## O que é
Aluno descreve a ideia → servidor chama o Lyria (Google) → música
completa volta pra ouvir/baixar. Custo Google: ~US$ 0,10 por música
(lyria-4, só no plano pago, sem tier grátis). Desenho de venda:
1 crédito = 1 música = R$ 2,90 via Pix (pacotes 5 = R$ 12,90,
10 = R$ 19,90) — **preço aguarda aprovação do Renato**.

## O que falta do Renato (conta e chave)
1. Conta Google → Google AI Studio (aistudio.google.com) → ativar
   faturamento (billing) do Gemini API: pede cartão. Sem billing
   pago o Lyria não gera.
2. No AI Studio, criar uma **API key**. Ela é segredo: nunca mandar
   no chat/WhatsApp.
3. Colar a chave direto no Supabase: projeto ELEVART → Edge
   Functions → Secrets → novo segredo chamado `GEMINI_API_KEY`.
4. No Google Cloud/AI Studio, colocar **teto/alerta de gasto**
   (ex.: alertar em US$ 10/mês) pra nunca ter surpresa.
5. Avisar "chave colocada" — sem colar a chave na conversa.

## O que o Ryuji faz depois disso
1. Rodar `supabase/schema-musica-ia.sql` no SQL Editor (tabelas de
   créditos/gerações/pedidos, RLS só-leitura do próprio aluno).
2. Deploy da função `gerar-musica-lyria` **com verificação de JWT**
   (nunca --no-verify-jwt).
3. Dar 1 crédito de teste pra conta do Renato e gerar 1 música real
   (custa ~US$ 0,10): conferir áudio, tempo e desconto do crédito.
4. Só com teste aprovado: ligar a venda Pix de créditos (mesmo
   padrão Mercado Pago da Universidade: preço fixo no servidor,
   polling de confirmação, crédito cai na conta) e tirar o selo
   EM PREPARAÇÃO da tela.

## Segurança embutida
- Chave só no servidor; navegador nunca vê a chave.
- Login Elevart obrigatório; 1 crédito reservado antes e devolvido
  se a IA falhar; teto de 20 músicas/dia por aluno.
- Sem chave/tabelas, a função responde "em preparação" e a tela
  avisa — nenhum botão falso, nenhuma cobrança.
