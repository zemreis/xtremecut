"use strict";

require("dotenv").config();

const crypto = require("crypto");
const path = require("path");
const express = require("express");
const helmet = require("helmet");
const cookieParser = require("cookie-parser");
const rateLimit = require("express-rate-limit");
const bcrypt = require("bcryptjs");
const { google } = require("googleapis");
const { DatabaseSync } = require("node:sqlite");

const app = express();
const PORT = Number(process.env.PORT || 3000);
const IS_PRODUCTION = process.env.NODE_ENV === "production";
const COOKIE_NAME = "xtreme_admin_session";
const DB_PATH = process.env.DB_PATH || path.join(__dirname, "data", "xtreme.db");

require("fs").mkdirSync(path.dirname(DB_PATH), { recursive: true });
const db = new DatabaseSync(DB_PATH);

db.exec(`
  PRAGMA journal_mode = WAL;
  PRAGMA foreign_keys = ON;
  CREATE TABLE IF NOT EXISTS admin_users (
    id INTEGER PRIMARY KEY,
    username TEXT UNIQUE NOT NULL,
    password_hash TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS admin_sessions (
    id TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL,
    csrf_token TEXT NOT NULL,
    expires_at INTEGER NOT NULL,
    created_at TEXT NOT NULL,
    FOREIGN KEY(user_id) REFERENCES admin_users(id) ON DELETE CASCADE
  );
  CREATE TABLE IF NOT EXISTS appointments (
    id INTEGER PRIMARY KEY,
    client_name TEXT NOT NULL,
    phone TEXT NOT NULL,
    service TEXT NOT NULL,
    appointment_at TEXT NOT NULL,
    status TEXT NOT NULL DEFAULT 'confirmed',
    notes TEXT,
    reminder_24h_sent INTEGER NOT NULL DEFAULT 0,
    reminder_2h_sent INTEGER NOT NULL DEFAULT 0,
    created_at TEXT NOT NULL,
    updated_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS audit_log (
    id INTEGER PRIMARY KEY,
    user_id INTEGER,
    action TEXT NOT NULL,
    details TEXT,
    ip TEXT,
    created_at TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS idx_appointments_at ON appointments(appointment_at);
`);

// The SQL text above intentionally uses a strict session table; repair a malformed
// legacy database by validating and recreating only the sessions table if needed.

async function ensureAdmin() {
  const row = db.prepare("SELECT id FROM admin_users LIMIT 1").get();
  if (row) return;
  const password = process.env.ADMIN_PASSWORD;
  if (!password && IS_PRODUCTION) throw new Error("ADMIN_PASSWORD is required in production");
  const temporaryPassword = password || crypto.randomBytes(18).toString("base64url");
  const hash = await bcrypt.hash(temporaryPassword, 12);
  db.prepare("INSERT INTO admin_users(username,password_hash,created_at) VALUES(?,?,?)")
    .run(process.env.ADMIN_USERNAME || "admin", hash, new Date().toISOString());
  if (!password) {
    console.warn(`Development admin password: ${temporaryPassword}`);
  }
}

ensureAdmin().catch((error) => {
  console.error(error);
  process.exit(1);
});

app.set("trust proxy", 1);
app.disable("x-powered-by");
app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: {
    directives: {
      defaultSrc: ["'self'"],
      scriptSrc: ["'self'"],
      styleSrc: ["'self'", "https://fonts.googleapis.com", "'unsafe-inline'"],
      fontSrc: ["'self'", "https://fonts.gstatic.com", "data:"],
      imgSrc: ["'self'", "data:", "https://scontent.cdninstagram.com"],
      frameSrc: ["'self'", "https://calendar.google.com"],
      connectSrc: ["'self'"],
      objectSrc: ["'none'"],
      baseUri: ["'self'"],
      formAction: ["'self'"],
      frameAncestors: ["'none'"]
    }
  }
}));
app.use(express.json({ limit: "32kb" }));
app.use(cookieParser());

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  limit: 8,
  standardHeaders: "draft-8",
  legacyHeaders: false,
  message: { error: "Demasiadas tentativas. Tente novamente mais tarde." }
});

function cleanSession() {
  db.prepare("DELETE FROM admin_sessions WHERE expires_at < ?").run(Date.now());
}

function getSession(req) {
  const id = req.cookies?.[COOKIE_NAME];
  if (!id || !/^[-a-zA-Z0-9_]{32,64}$/.test(id)) return null;
  cleanSession();
  return db.prepare(`SELECT s.*, u.username FROM admin_sessions s JOIN admin_users u ON u.id=s.user_id WHERE s.id=?`).get(id);
}

function requireAdmin(req, res, next) {
  const session = getSession(req);
  if (!session) return res.status(401).json({ error: "Não autorizado" });
  req.admin = session;
  next();
}

function requireCsrf(req, res, next) {
  const token = req.get("x-csrf-token");
  if (!req.admin || !token || !crypto.timingSafeEqual(Buffer.from(token), Buffer.from(req.admin.csrf_token))) {
    return res.status(403).json({ error: "Token CSRF inválido" });
  }
  next();
}

function addAudit(req, action, details) {
  db.prepare("INSERT INTO audit_log(user_id,action,details,ip,created_at) VALUES(?,?,?,?,?)")
    .run(req.admin?.user_id || null, action, details ? JSON.stringify(details) : null, req.ip, new Date().toISOString());
}

app.post("/api/admin/login", loginLimiter, async (req, res) => {
  const username = String(req.body?.username || "").trim().slice(0,100);
  const password = String(req.body?.password || "").slice(0,200);
  const admin = db.prepare("SELECT * FROM admin_users WHERE username=?").get(username);
  const valid = admin && await bcrypt.compare(password, admin.password_hash);
  if (!valid) {
    addAudit(req, "login_failed", { username });
    return res.status(401).json({ error: "Credenciais inválidas" });
  }

  cleanSession();
  const id = crypto.randomBytes(32).toString("base64url");
  const csrf = crypto.randomBytes(32).toString("base64url");
  const expires = Date.now() + 8 * 60 * 60 * 1000;
  db.prepare("INSERT INTO admin_sessions(id,user_id,csrf_token,expires_at,created_at) VALUES(?,?,?,?,?)")
    .run(id, admin.id, csrf, expires, new Date().toISOString());
  res.cookie(COOKIE_NAME, id, {
    httpOnly: true,
    secure: IS_PRODUCTION,
    sameSite: "strict",
    maxAge: 8 * 60 * 60 * 1000,
    path: "/"
  });
  addAudit({ admin: { user_id: admin.id }, ip: req.ip }, "login_success", { username });
  res.json({ ok: true, csrf, username });
});

app.post("/api/admin/logout", requireAdmin, requireCsrf, (req, res) => {
  db.prepare("DELETE FROM admin_sessions WHERE id=?").run(req.cookies[COOKIE_NAME]);
  addAudit(req, "logout", null);
  res.clearCookie(COOKIE_NAME, { path: "/" });
  res.json({ ok: true });
});

app.get("/api/admin/me", requireAdmin, (req, res) => {
  res.json({ username: req.admin.username, csrf: req.admin.csrf_token });
});

app.get("/api/admin/appointments", requireAdmin, (req, res) => {
  const status = String(req.query.status || "");
  let rows;
  if (status) rows = db.prepare("SELECT * FROM appointments WHERE status=? ORDER BY appointment_at ASC").all(status);
  else rows = db.prepare("SELECT * FROM appointments ORDER BY appointment_at ASC").all();
  res.json(rows);
});

app.post("/api/admin/google-calendar/sync", requireAdmin, requireCsrf, async (req, res) => {
  try {
    const calendarId = process.env.GOOGLE_CALENDAR_ID;
    let credentials;
    if (process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      credentials = JSON.parse(Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_JSON, "base64").toString("utf8"));
    } else if (process.env.GOOGLE_SERVICE_ACCOUNT_FILE) {
      credentials = require(process.env.GOOGLE_SERVICE_ACCOUNT_FILE);
    }
    if (!calendarId || !credentials) {
      return res.status(503).json({ error: "Sincronização Google não configurada. Configure GOOGLE_CALENDAR_ID e GOOGLE_SERVICE_ACCOUNT_JSON." });
    }

    const auth = new google.auth.GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/calendar.readonly"] });
    const calendar = google.calendar({ version: "v3", auth });
    const now = new Date();
    const result = await calendar.events.list({
      calendarId,
      timeMin: new Date(now.getTime() - 30 * 24 * 60 * 60 * 1000).toISOString(),
      timeMax: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(),
      singleEvents: true,
      orderBy: "startTime",
      maxResults: 250
    });

    let imported = 0;
    let updated = 0;
    for (const event of result.data.items || []) {
      if (event.status === "cancelled") continue;
      const start = event.start?.dateTime || (event.start?.date ? `${event.start.date}T09:00:00` : null);
      if (!start) continue;
      const attendee = event.attendees?.find((item) => item.email && item.responseStatus !== "declined") || null;
      const description = String(event.description || "");
      const phoneMatch = description.match(/(?:\+?\d{1,3})?[\s().-]*9(?:\d[\s().-]*){8}\d/);
      const phone = phoneMatch ? phoneMatch[0].replace(/[^+0-9]/g, "") : "Não informado";
      const clientName = attendee?.displayName || attendee?.email?.split("@")[0] || event.summary?.replace(/ - .*$/, "").trim() || "Cliente";
      const service = event.summary || "Serviço da marcação";
      const notes = [attendee?.email ? `Email: ${attendee.email}` : "", description].filter(Boolean).join("\n").slice(0,1000);
      const existing = db.prepare("SELECT id FROM appointments WHERE appointment_at=? AND client_name=?").get(new Date(start).toISOString(), clientName);
      const nowText = new Date().toISOString();
      if (existing) {
        db.prepare("UPDATE appointments SET phone=?,service=?,notes=?,updated_at=? WHERE id=?")
          .run(phone, service, notes, nowText, existing.id);
        updated++;
      } else {
        db.prepare(`INSERT INTO appointments(client_name,phone,service,appointment_at,status,notes,created_at,updated_at)
          VALUES(?,?,?,?,'confirmed',?,?,?)`).run(clientName, phone, service, new Date(start).toISOString(), notes, nowText, nowText);
        imported++;
      }
    }
    addAudit(req, "google_calendar_synced", { imported, updated });
    res.json({ ok: true, imported, updated });
  } catch (error) {
    addAudit(req, "google_calendar_sync_failed", { error: error.message });
    res.status(502).json({ error: "Falha ao sincronizar o Google Calendar" });
  }
});

function validateAppointment(body) {
  const clientName = String(body.clientName || "").trim().slice(0,120);
  const phone = String(body.phone || "").replace(/[^+0-9]/g, "").slice(0,25);
  const service = String(body.service || "").trim().slice(0,120);
  const appointmentAt = String(body.appointmentAt || "");
  const notes = String(body.notes || "").trim().slice(0,1000);
  if (!clientName || !phone || phone.replace(/\D/g, "").length < 9 || !service || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(appointmentAt)) {
    return null;
  }
  return { clientName, phone, service, appointmentAt: new Date(appointmentAt).toISOString(), notes };
}

app.post("/api/admin/appointments", requireAdmin, requireCsrf, (req, res) => {
  const a = validateAppointment(req.body);
  if (!a) return res.status(400).json({ error: "Dados da marcação inválidos" });
  const now = new Date().toISOString();
  const result = db.prepare(`INSERT INTO appointments(client_name,phone,service,appointment_at,status,notes,created_at,updated_at)
    VALUES(?,?,?,?,'confirmed',?,?,?)`).run(a.clientName, a.phone, a.service, a.appointmentAt, a.notes, now, now);
  addAudit(req, "appointment_created", { id: Number(result.lastInsertRowid), clientName: a.clientName, appointmentAt: a.appointmentAt });
  res.status(201).json({ id: Number(result.lastInsertRowid), ...a });
});

app.patch("/api/admin/appointments/:id", requireAdmin, requireCsrf, (req, res) => {
  const id = Number(req.params.id);
  const existing = db.prepare("SELECT * FROM appointments WHERE id=?").get(id);
  if (!existing) return res.status(404).json({ error: "Marcação não encontrada" });
  const status = ["confirmed", "completed", "cancelled"].includes(req.body.status) ? req.body.status : existing.status;
  db.prepare("UPDATE appointments SET status=?,updated_at=? WHERE id=?").run(status, new Date().toISOString(), id);
  addAudit(req, "appointment_updated", { id, status });
  res.json({ ok: true });
});

app.delete("/api/admin/appointments/:id", requireAdmin, requireCsrf, (req, res) => {
  const id = Number(req.params.id);
  db.prepare("DELETE FROM appointments WHERE id=?").run(id);
  addAudit(req, "appointment_deleted", { id });
  res.json({ ok: true });
});

app.post("/api/admin/appointments/:id/remind", requireAdmin, requireCsrf, async (req, res) => {
  const id = Number(req.params.id);
  const a = db.prepare("SELECT * FROM appointments WHERE id=?").get(id);
  if (!a) return res.status(404).json({ error: "Marcação não encontrada" });

  const date = new Date(a.appointment_at);
  const dateText = date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short" });
  const message = `Olá ${a.client_name}!\n\nLembrete da tua marcação na Xtreme Cut:\n${dateText}\nServiço: ${a.service}\n\nCaso precises de reagendar, responde a esta mensagem.`;

  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (sid && token && from) {
    try {
      const auth = Buffer.from(`${sid}:${token}`).toString("base64");
      const body = new URLSearchParams({ From: `whatsapp:${from}`, To: `whatsapp:${a.phone.startsWith("+") ? a.phone : "+" + a.phone}`, Body: message });
      const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
        method: "POST", headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" }, body
      });
      if (!response.ok) throw new Error(`Twilio HTTP ${response.status}`);
      addAudit(req, "whatsapp_reminder_sent", { id, method: "twilio" });
      return res.json({ ok: true, method: "twilio" });
    } catch (error) {
      addAudit(req, "whatsapp_reminder_failed", { id, error: error.message });
      return res.status(502).json({ error: "Falha ao enviar pelo WhatsApp. Usa o modo manual." });
    }
  }

  const phone = a.phone.replace(/\D/g, "");
  addAudit(req, "whatsapp_reminder_link_generated", { id });
  res.json({ ok: true, method: "manual", url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}` });
});

app.get("/api/admin/audit", requireAdmin, (req, res) => {
  const rows = db.prepare("SELECT * FROM audit_log ORDER BY id DESC LIMIT 200").all();
  res.json(rows);
});

app.post("/api/admin/password", requireAdmin, requireCsrf, async (req, res) => {
  const password = String(req.body?.password || "");
  if (password.length < 14) return res.status(400).json({ error: "A palavra-passe deve ter pelo menos 14 caracteres" });
  const hash = await bcrypt.hash(password, 12);
  db.prepare("UPDATE admin_users SET password_hash=? WHERE id=?").run(hash, req.admin.user_id);
  db.prepare("DELETE FROM admin_sessions WHERE user_id=?").run(req.admin.user_id);
  addAudit(req, "password_changed", null);
  res.clearCookie(COOKIE_NAME, { path: "/" });
  res.json({ ok: true });
});

app.get("/admin", (req, res) => res.sendFile(path.join(__dirname, "admin.html")));
app.use(express.static(__dirname, { dotfiles: "deny", index: "index.html", maxAge: IS_PRODUCTION ? "1h" : 0 }));
app.use((req, res) => res.status(404).send("404"));

async function sendAutomaticReminder(a, kind) {
  const sid = process.env.TWILIO_ACCOUNT_SID;
  const token = process.env.TWILIO_AUTH_TOKEN;
  const from = process.env.TWILIO_WHATSAPP_FROM;
  if (!sid || !token || !from) return false;

  const date = new Date(a.appointment_at);
  const dateText = date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short" });
  const prefix = kind === "24h" ? "Lembrete para amanhã" : "Lembrete: a tua marcação é daqui a duas horas";
  const message = `Olá ${a.client_name}!\n\n${prefix}.\n${dateText}\nServiço: ${a.service}\n\nXtreme Cut — Alter do Chão`;
  const auth = Buffer.from(`${sid}:${token}`).toString("base64");
  const phone = a.phone.startsWith("+") ? a.phone : `+${a.phone}`;
  const body = new URLSearchParams({ From: `whatsapp:${from}`, To: `whatsapp:${phone}`, Body: message });
  const response = await fetch(`https://api.twilio.com/2010-04-01/Accounts/${sid}/Messages.json`, {
    method: "POST",
    headers: { Authorization: `Basic ${auth}`, "Content-Type": "application/x-www-form-urlencoded" },
    body
  });
  return response.ok;
}

async function runReminderScheduler() {
  if (!IS_PRODUCTION) return;
  const now = Date.now();
  const rows = db.prepare("SELECT * FROM appointments WHERE status='confirmed'").all();
  for (const a of rows) {
    const diff = new Date(a.appointment_at).getTime() - now;
    if (!a.reminder_24h_sent && diff > 23 * 60 * 60 * 1000 && diff < 25 * 60 * 60 * 1000) {
      if (await sendAutomaticReminder(a, "24h")) {
        db.prepare("UPDATE appointments SET reminder_24h_sent=1,updated_at=? WHERE id=?").run(new Date().toISOString(), a.id);
        db.prepare("INSERT INTO audit_log(user_id,action,details,ip,created_at) VALUES(?,?,?,?,?)").run(null, "automatic_whatsapp_24h_sent", JSON.stringify({ id: a.id }), "scheduler", new Date().toISOString());
      }
    }
    if (!a.reminder_2h_sent && diff > 60 * 60 * 1000 && diff < 3 * 60 * 60 * 1000) {
      if (await sendAutomaticReminder(a, "2h")) {
        db.prepare("UPDATE appointments SET reminder_2h_sent=1,updated_at=? WHERE id=?").run(new Date().toISOString(), a.id);
        db.prepare("INSERT INTO audit_log(user_id,action,details,ip,created_at) VALUES(?,?,?,?,?)").run(null, "automatic_whatsapp_2h_sent", JSON.stringify({ id: a.id }), "scheduler", new Date().toISOString());
      }
    }
  }
}

setInterval(runReminderScheduler, 15 * 60 * 1000);
setTimeout(runReminderScheduler, 5000);

app.listen(PORT, () => console.log(`Xtreme Cut disponível em http://localhost:${PORT}`));
