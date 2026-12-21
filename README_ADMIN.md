# Painel administrativo — Xtreme Cut

## Executar localmente

```powershell
cd C:\Users\jmaal\OpenCode\x_treme_cut
npm.cmd install
$env:ADMIN_USERNAME="admin"
$env:ADMIN_PASSWORD="uma-palavra-passe-com-pelo-menos-14-caracteres"
$env:NODE_ENV="development"
node server.js
```

Abrir:

- Site: http://localhost:3000
- Painel: http://localhost:3000/admin

Em produção, configurar HTTPS e usar um serviço como Render, Railway, Fly.io ou um servidor com Node.js.

## Variáveis opcionais do WhatsApp

Copiar `.env.example` para `.env` e preencher:

- `TWILIO_ACCOUNT_SID`
- `TWILIO_AUTH_TOKEN`
- `TWILIO_WHATSAPP_FROM`

Sem estas credenciais, o painel utiliza uma ligação manual `wa.me` segura.

## Painel

O administrador pode:

- Criar marcações manualmente.
- Confirmar, concluir ou cancelar marcações.
- Eliminar marcações.
- Gerar lembretes do WhatsApp.
- Rever o registo de auditoria.
- Alterar a palavra-passe.

## Importante

Mudar a palavra-passe termina todas as sessões existentes. Guardar o ficheiro `.env` fora do repositório e fazer cópia segura da pasta `data/`.
