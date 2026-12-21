# Auditoria de segurança — Xtreme Cut

Data: 21-12-2026

## Estado geral

A aplicação foi preparada com um painel administrativo protegido no servidor. Não depende apenas de esconder um URL no frontend.

## Controles implementados

- Palavra-passe armazenada com bcrypt e custo elevado.
- Sessões aleatórias guardadas no SQLite e expiração após 8 horas.
- Cookie de sessão HttpOnly, SameSite=Strict e Secure em produção.
- Proteção CSRF em todas as operações administrativas que alteram dados.
- Limitação de tentativas de login.
- Cabeçalhos HTTP seguros através de Helmet e CSP restritiva.
- Dados administrativos disponíveis apenas através de endpoints `/api/admin/*` autenticados.
- Registo de auditoria para autenticação, marcações e lembretes.
- Validação e normalização do telefone e dos campos de marcação.
- SQLite com WAL e índices para marcações.
- Separação entre dados públicos e dados privados dos clientes.
- Sincronização opcional do Google Calendar para mostrar no painel nome, serviço, data, email e notas.
- Corpo JSON limitado a 32 KB.
- Servidor não expõe o diretório `.git`, `.env`, base de dados ou `node_modules` por configuração recomendada.

## WhatsApp

O painel suporta dois modos:

1. **Manual:** gera uma ligação `wa.me` com mensagem pré-preenchida.
2. **Manual:** o administrador cria uma mensagem personalizada para o cliente e abre o WhatsApp nesse cliente.

Quando o modo automático está ativo, o servidor tenta enviar lembrete aproximadamente 24 horas antes e 2 horas antes da marcação.

## Recomendações antes de publicação

- Configurar `ADMIN_PASSWORD` forte e nunca colocá-lo no repositório.
- Configurar `NODE_ENV=production` e HTTPS público.
- Os lembretes são enviados manualmente; não é necessário configurar credenciais de WhatsApp ou Twilio.
- Fazer cópias de segurança cifradas da pasta `data/`.
- Não enviar nem guardar dados médicos ou outros dados sensíveis.
- Rever periodicamente `/admin` e o registo de auditoria.
- Restringir o painel por VPN ou subdomínio protegido quando possível.
- Renovar todos os segredos se forem alguma vez expostos.

## Observações

- O código-fonte do site continua acessível publicamente por natureza: isto é esperado para HTML/CSS/JavaScript.
- HTML oculto não constitui autenticação.
- Os números de telefone e marcações só são devolvidos por endpoints autenticados.
