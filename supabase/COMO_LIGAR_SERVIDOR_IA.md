# Como ligar Separador + Vídeo IA do Afinador — passo a passo

Estado em 2026-12-17: telas prontas no Afinador (EM PREPARAÇÃO),
funções do servidor e tabelas escritas. **Nada cobra ninguém ainda.**
Vídeo Mix já funciona 100% offline no aparelho (não entra aqui).

## O que cada um custa (estimativa dez/2026, conferir antes de vender)
| Ferramenta | Serviço | Custo por uso | Desenho de venda |
|---|---|---|---|
| SongStarter IA (Lyria) | Google Gemini API | ~US$ 0,10/música | 1 crédito = R$ 2,90 |
| Separador (Demucs) | Replicate (GPU alugada por uso) | ~US$ 0,02–0,05/música | 1 crédito = R$ 2,90 |
| Vídeo IA (Omni Flash 720p) | Google Gemini API | ~US$ 0,07/s → ~US$ 0,56 em 8s | 4 créditos ≈ R$ 11,60 |

- Créditos são os mesmos pros três (pacotes 5 = R$ 12,90, 10 = R$ 19,90
  no desenho do Lyria) — **preços aguardam aprovação do Renato**.
- Sem uso, custo fixo ~R$ 0: Replicate e Google cobram só pelo uso.
  (Servidor GPU próprio sairia US$ 0,45/hora pra cima, ligado 24h —
  não compensa agora; alugar por uso é o caminho.)
- O Veo saiu da Gemini API (out/2026); o Vídeo IA usa o Gemini Omni
  Flash, que aceita a **mesma chave** do Lyria.

## O que falta do Renato (contas e chaves — nunca no chat)
1. **Google** (serve Lyria + Vídeo IA): ativar billing do Gemini API
   no AI Studio, criar a API key e colar no Supabase em Edge
   Functions → Secrets com o nome `GEMINI_API_KEY`. Colocar teto/
   alerta de gasto (ex.: US$ 10/mês). Detalhe em COMO_LIGAR_LYRIA.md.
2. **Replicate** (serve o Separador): criar conta em replicate.com,
   ativar billing com cartão, criar um API token e colar no Supabase
   Secrets com o nome `REPLICATE_API_TOKEN`. Colocar limite de gasto
   na conta se disponível.
3. Avisar "chaves colocadas" — sem colar nenhuma chave na conversa.

## O que o Ryuji faz depois disso
1. Rodar `schema-musica-ia.sql` e `schema-servidor-ia.sql` no SQL
   Editor (créditos, tarefas, bucket privado do Separador).
2. Fixar a versão do modelo Demucs no segredo `DEMUCS_VERSION`
   (conferir a versão atual do modelo no Replicate no dia do teste).
3. Deploy das 3 funções **com verificação de JWT** (nunca
   --no-verify-jwt): gerar-musica-lyria, separar-instrumentos,
   gerar-video-ia.
4. Dar créditos de teste pra conta do Renato e testar 1 de cada
   (custo total do teste: menos de US$ 1): conferir resultado, tempo
   e desconto/devolução de crédito. Vídeo IA só ganha o segredo
   `VIDEO_IA_LIGADO=1` depois que o teste validar modelo e custo.
5. Só com testes aprovados: ligar a venda Pix de créditos (mesmo
   padrão Mercado Pago da Universidade) e tirar os selos
   EM PREPARAÇÃO das telas.

## Segurança embutida
- Chaves só no servidor; navegador nunca vê chave nenhuma.
- Login Elevart obrigatório; crédito reservado antes e devolvido se
  falhar; tetos diários por aluno (20 separações, 10 vídeos, 20 músicas).
- Separador: arquivo vai pra pasta privada do próprio aluno, a tela
  confere se o servidor ligou ANTES de enviar qualquer arquivo, e o
  original é apagado depois de separar.
- Sem chave/tabelas, as funções respondem "em preparação" e as telas
  avisam — nenhum botão falso, nenhuma cobrança.
