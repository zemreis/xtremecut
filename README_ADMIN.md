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

## Importante

Mudar a palavra-passe termina todas as sessões existentes. Guardar o ficheiro `.env` fora do repositório e fazer cópia segura da pasta `data/`.
