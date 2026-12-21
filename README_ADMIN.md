# Painel administrativo — Xtreme Cut

## Executar localmente

```powershell
cd C:\Users\jmaal\OpenCode\x_treme_cut
npm.cmd install
$env:ADMIN_PASSWORD="uma-palavra-passe-com-pelo-menos-14-caracteres"
$env:NODE_ENV="development"
node server.js
```

Abrir:

- Site: http://localhost:3000
- Painel: http://localhost:3000/admin

Em produção, configurar HTTPS e usar um serviço como Render, Railway, Fly.io ou um servidor com Node.js.

## Lembretes automáticos pelo WhatsApp

A Netlify executa a função agendada uma vez por hora.

1. Configura no Meta Business uma API WhatsApp Cloud.
2. Aprova ou cria um template de lembrete com estas variáveis:
   - nome do cliente
   - período até à marcação
   - data e hora
   - serviço
3. Configura na Netlify:
   - `WHATSAPP_PHONE_NUMBER_ID`
   - `WHATSAPP_ACCESS_TOKEN`
   - `WHATSAPP_TEMPLATE_NAME`
   - `WHATSAPP_TEMPLATE_LANGUAGE` (por exemplo `pt_PT`)
4. Os lembretes são enviados 24 horas e 2 horas antes da marcação.
5. Antes da aprovação do template, usa o botão manual WhatsApp no painel.

## Lembretes pelo WhatsApp

Não é necessária integração automática. Em cada marcação existe o botão WhatsApp, que abre uma mensagem pronta com o nome, serviço e data da marcação para o telefone desse cliente.

## Painel

O administrador pode:

- Criar marcações manualmente.
- Confirmar, concluir ou cancelar marcações.
- Eliminar marcações.
- Gerar lembretes do WhatsApp.
- Rever o registo de auditoria.
- Alterar a palavra-passe.

## Sincronização automática com Google Calendar

O painel sincroniza automaticamente ao iniciar sessão e a cada 60 segundos.

1. Criar um projeto no Google Cloud Console.
2. Ativar a API Google Calendar.
3. Criar uma conta de serviço e obter o ficheiro JSON.
4. Codificar o JSON inteiro em Base64.
5. Partilhar o calendário usado pelo Google Agendamento com o email da conta de serviço, concedendo acesso para ver eventos.
6. Na Netlify, configurar:
   - `GOOGLE_CALENDAR_ID` — ID do calendário, normalmente um email terminado em `@group.calendar.google.com` ou `@gmail.com`.
   - `GOOGLE_SERVICE_ACCOUNT_JSON` — JSON da conta de serviço codificado em Base64.

O botão “Nova marcação no Google” abre a página oficial de agendamento. Assim o Google verifica horários ocupados antes de aceitar uma marcação e evita conflitos e duplicações. O botão “Sincronizar Google” pode ser usado para atualização imediata.

## Importante

Mudar a palavra-passe termina todas as sessões existentes. Guardar o ficheiro `.env` fora do repositório e fazer cópia segura da pasta `data/`.
