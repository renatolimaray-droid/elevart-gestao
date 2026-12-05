# CENTRO EDUCACIONAL MUSICAL ELEVART — protótipo inicial

## O que está implementado
- Painel administrativo responsivo
- Cadastro básico de alunos e matrículas
- Catálogo de cursos
- Registro manual de pagamentos (PIX, dinheiro, cartão, transferência)
- Indicadores financeiros demonstrativos
- Exportação CSV de alunos e pagamentos
- Estrutura PWA inicial para instalação em Android via navegador

## Limitações importantes desta versão
Esta é uma **demonstração local**: os dados ficam no armazenamento do navegador (`localStorage`). Não há ainda autenticação real, sincronização entre dispositivos, banco de dados remoto, portal individual protegido, geração de contratos, cobranças recorrentes nem publicação na Play Store. **Não cadastre dados pessoais reais ou informações financeiras reais nesta versão.**

## Como testar
Abra `index.html` em um navegador moderno. Para testar a instalação PWA, publique os arquivos em um host HTTPS (por exemplo, Vercel ou Netlify); service workers não funcionam de forma confiável ao abrir o arquivo diretamente.

## Próxima etapa para produção
Configurar backend e banco de dados (por exemplo Supabase), autenticação com perfis `admin` e `student`, regras de acesso por aluno, trilha de auditoria, backups e política de privacidade/LGPD. Depois, conectar o app a esse backend e testar fluxos antes de liberar o link aos alunos.
