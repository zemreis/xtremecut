import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { google } from "googleapis";

const COOKIE = "xtreme_admin_session";

function json(status, body, extraHeaders = {}) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...extraHeaders }
  });
}

function parseCookies(header = "") {
  const result = {};
  for (const part of header.split(";")) {
    const [key, ...rest] = part.trim().split("=");
    if (key) result[key] = rest.join("=");
  }
  return result;
}

function secureEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  if (left.length !== right.length) return false;
  return crypto.timingSafeEqual(left, right);
}

async function readJson(request) {
  try { return await request.json(); } catch { return null; }
}

function cleanPhone(phone) {
  return String(phone || "").replace(/[^0-9]/g, "").slice(0,25);
}

export default async (request) => {
  const url = new URL(request.url);
  let pathname = url.pathname;
  const marker = "/.netlify/functions/api";
  if (pathname.startsWith(marker)) pathname = pathname.slice(marker.length);
  if (!pathname.startsWith("/api/")) pathname = `/api${pathname}`;

  const method = request.method;
  const store = getStore("xtreme-cut-admin");

  if (pathname === "/api/admin/login" && method === "POST") {
    const body = await readJson(request);
    if (!body) return json(400, { error: "Pedido inválido" });

    const configuredPassword = process.env.ADMIN_PASSWORD;
    if (!configuredPassword) return json(503, { error: "Painel não configurado" });

    if (!secureEqual(body.username || "", "admin") || !secureEqual(body.password || "", configuredPassword)) {
      return json(401, { error: "Credenciais inválidas" });
    }

    const sessionId = crypto.randomBytes(32).toString("base64url");
    const csrf = crypto.randomBytes(32).toString("base64url");
    await store.setJSON(`session:${sessionId}`, { csrf, username: "admin", expiresAt: Date.now() + 8 * 60 * 60 * 1000 });

    const secure = url.protocol === "https:" ? "; Secure" : "";
    return json(200, { ok: true, csrf, username: "admin" }, {
      "set-cookie": `${COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}`
    });
  }

  const cookies = parseCookies(request.headers.get("cookie") || "");
  const sessionId = cookies[COOKIE];
  let session = null;

  if (sessionId) {
    session = await store.get(`session:${sessionId}`, { type: "json" });
    if (!session || session.expiresAt < Date.now()) session = null;
  }

  if (!session) return json(401, { error: "Não autorizado" });

  if (pathname === "/api/admin/me" && method === "GET") {
    return json(200, { username: session.username, csrf: session.csrf });
  }

  if (pathname === "/api/admin/logout" && method === "POST") {
    await store.delete(`session:${sessionId}`);
    return json(200, { ok: true }, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
  }

  if (["POST", "PATCH", "DELETE"].includes(method)) {
    const supplied = request.headers.get("x-csrf-token") || "";
    if (!secureEqual(supplied, session.csrf)) return json(403, { error: "Token CSRF inválido" });
  }

  let appointments = (await store.get("appointments", { type: "json" })) || [];

  if (pathname === "/api/admin/google-calendar/sync" && method === "POST") {
    const calendarId = process.env.GOOGLE_CALENDAR_ID;
    if (!calendarId || !process.env.GOOGLE_SERVICE_ACCOUNT_JSON) {
      return json(503, { error: "Google Calendar não configurado. Define GOOGLE_CALENDAR_ID e GOOGLE_SERVICE_ACCOUNT_JSON." });
    }

    try {
      const credentials = JSON.parse(Buffer.from(process.env.GOOGLE_SERVICE_ACCOUNT_JSON, "base64").toString("utf8"));
      const auth = new google.auth.GoogleAuth({ credentials, scopes: ["https://www.googleapis.com/auth/calendar.readonly"] });
      const calendar = google.calendar({ version: "v3", auth });
      const now = new Date();
      const events = await calendar.events.list({
        calendarId,
        timeMin: new Date(now.getTime() - 31 * 24 * 60 * 60 * 1000).toISOString(),
        timeMax: new Date(now.getTime() + 365 * 24 * 60 * 60 * 1000).toISOString(),
        singleEvents: true,
        orderBy: "startTime",
        maxResults: 250
      });

      let imported = 0;
      let updated = 0;
      for (const event of events.data.items || []) {
        const start = event.start?.dateTime || (event.start?.date ? `${event.start.date}T09:00:00Z` : null);
        if (!start) continue;
        const attendee = event.attendees?.find((item) => item.email && item.responseStatus !== "declined") || null;
        const description = String(event.description || "");
        const phoneMatch = description.match(/(?:\+?[0-9][0-9 ()-]{8,24}[0-9])/);
        const phone = phoneMatch ? phoneMatch[0].replace(/[^0-9]/g, "") : "Não informado";
        const clientName = attendee?.displayName || attendee?.email?.split("@")[0] || event.summary || "Cliente";
        const service = event.summary || "Marcação Google Calendar";
        const notes = [attendee?.email ? `Email: ${attendee.email}` : "", description].filter(Boolean).join("\n").slice(0, 1000);
        const eventStatus = event.status === "cancelled" ? "cancelled" : "confirmed";
        const index = appointments.findIndex((item) => item.googleEventId === event.id);

        if (index >= 0) {
          appointments[index] = { ...appointments[index], clientName, phone, service, appointmentAt: new Date(start).toISOString(), notes, status: eventStatus, updatedAt: new Date().toISOString() };
          updated++;
        } else if (eventStatus !== "cancelled") {
          appointments.push({
            id: crypto.randomUUID(), googleEventId: event.id, clientName, phone, service,
            appointmentAt: new Date(start).toISOString(), notes, status: "confirmed",
            createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
          });
          imported++;
        }
      }

      await store.setJSON("appointments", appointments);
      return json(200, { ok: true, imported, updated });
    } catch (error) {
      return json(502, { error: `Falha ao sincronizar o Google Calendar: ${error.message}` });
    }
  }

  if (pathname === "/api/admin/appointments" && method === "GET") {
    const status = url.searchParams.get("status") || "";
    const filtered = status ? appointments.filter((item) => item.status === status) : appointments;
    filtered.sort((a, b) => new Date(a.appointmentAt).getTime() - new Date(b.appointmentAt).getTime());
    return json(200, filtered);
  }

  if (pathname === "/api/admin/appointments" && method === "POST") {
    const body = await readJson(request);
    if (!body) return json(400, { error: "Pedido inválido" });

    const clientName = String(body.clientName || "").trim().slice(0, 120);
    const phone = cleanPhone(body.phone);
    const service = String(body.service || "").trim().slice(0, 120);
    const notes = String(body.notes || "").trim().slice(0, 1000);
    const appointmentAt = String(body.appointmentAt || "");

    if (!clientName || phone.length < 9 || !service || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(appointmentAt)) {
      return json(400, { error: "Dados da marcação inválidos" });
    }

    const appointment = {
      id: crypto.randomUUID(), clientName, phone, service,
      appointmentAt: new Date(appointmentAt).toISOString(), notes,
      status: "confirmed", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString()
    };
    appointments.push(appointment);
    await store.setJSON("appointments", appointments);
    return json(201, appointment);
  }

  const match = pathname.match(/^\/api\/admin\/appointments\/([^/]+)(?:\/([^/]+))?$/);
  if (match) {
    const id = match[1];
    const action = match[2];
    const index = appointments.findIndex((item) => item.id === id);
    if (index < 0) return json(404, { error: "Marcação não encontrada" });

    if (action === "remind" && method === "POST") {
      const a = appointments[index];
      const date = new Date(a.appointmentAt);
      const dateText = date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short" });
      const message = `Olá ${a.clientName}!\n\nLembrete da tua marcação na Xtreme Cut:\n${dateText}\nServiço: ${a.service}\n\nCaso precises de reagendar, responde a esta mensagem.`;
      return json(200, { ok: true, method: "manual", url: `https://wa.me/${a.phone}?text=${encodeURIComponent(message)}` });
    }

    if (!action && method === "PATCH") {
      const body = await readJson(request);
      if (!["confirmed", "completed", "cancelled"].includes(body?.status)) return json(400, { error: "Estado inválido" });
      appointments[index] = { ...appointments[index], status: body.status, updatedAt: new Date().toISOString() };
      await store.setJSON("appointments", appointments);
      return json(200, { ok: true });
    }

    if (!action && method === "DELETE") {
      appointments.splice(index, 1);
      await store.setJSON("appointments", appointments);
      return json(200, { ok: true });
    }
  }

  if (pathname === "/api/admin/audit" && method === "GET") return json(200, []);

  if (pathname === "/api/admin/password" && method === "POST") {
    return json(503, { error: "Para alterar a palavra-passe, altere ADMIN_PASSWORD nas variáveis da Netlify." });
  }

  return json(404, { error: "Rota não encontrada" });
};
