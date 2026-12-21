import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";

const COOKIE = "xtreme_admin_session";

function response(statusCode, body, headers = {}) {
  return { statusCode, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers }, body: JSON.stringify(body) };
}

function cookies(event) {
  const value = event.headers?.cookie || event.headers?.Cookie || "";
  return Object.fromEntries(value.split(";").map((part) => part.trim().split(/=(.*)/s).filter(Boolean)).filter((p) => p.length === 2));
}

function parseJson(event) {
  if (!event.body) return {};
  try { return JSON.parse(event.isBase64Encoded ? Buffer.from(event.body, "base64").toString("utf8") : event.body); }
  catch { return null; }
}

function secureEqual(a, b) {
  const left = Buffer.from(String(a));
  const right = Buffer.from(String(b));
  const max = Math.max(left.length, right.length);
  const paddedLeft = Buffer.alloc(max); const paddedRight = Buffer.alloc(max);
  left.copy(paddedLeft); right.copy(paddedRight);
  return left.length === right.length && crypto.timingSafeEqual(paddedLeft, paddedRight);
}

function escapePhone(phone) { return String(phone || "").replace(/[^+0-9]/g, "").slice(0,25); }

export default async (event) => {
  const method = event.httpMethod;
  let pathname = "";
  try { pathname = new URL(event.rawUrl).pathname; } catch { pathname = event.path || ""; }
  const marker = "/.netlify/functions/api";
  if (pathname.startsWith(marker)) pathname = pathname.slice(marker.length);
  if (!pathname.startsWith("/api/")) pathname = `/api${pathname}`;

  const store = getStore("xtreme-cut-admin");

  if (pathname === "/api/admin/login" && method === "POST") {
    const body = parseJson(event);
    if (!body) return response(400, { error: "Pedido inválido" });
    const configured = process.env.ADMIN_PASSWORD;
    const username = process.env.ADMIN_USERNAME || "admin";
    if (!configured) return response(503, { error: "Painel não configurado" });
    if (!secureEqual(body.username || "", username) || !secureEqual(body.password || "", configured)) {
      return response(401, { error: "Credenciais inválidas" });
    }
    const sessionId = crypto.randomBytes(32).toString("base64url");
    const csrf = crypto.randomBytes(32).toString("base64url");
    await store.setJSON(`session:${sessionId}`, { csrf, username, expiresAt: Date.now() + 8 * 60 * 60 * 1000 });
    const secure = process.env.URL?.startsWith("https://") ? "; Secure" : "";
    return response(200, { ok: true, csrf, username }, { "set-cookie": `${COOKIE}=${sessionId}; Path=/; HttpOnly; SameSite=Strict; Max-Age=28800${secure}` });
  }

  const sessionId = cookies(event)[COOKIE];
  let session = null;
  if (sessionId) {
    session = await store.get(`session:${sessionId}`, { type: "json" });
    if (!session || session.expiresAt < Date.now()) session = null;
  }
  if (!session) return response(401, { error: "Não autorizado" });

  if (pathname === "/api/admin/me" && method === "GET") {
    return response(200, { username: session.username, csrf: session.csrf });
  }

  if (pathname === "/api/admin/logout" && method === "POST") {
    await store.delete(`session:${sessionId}`);
    return response(200, { ok: true }, { "set-cookie": `${COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0` });
  }

  const mutating = ["POST", "PATCH", "DELETE"].includes(method);
  if (mutating) {
    const supplied = event.headers?.["x-csrf-token"] || event.headers?.["X-CSRF-Token"];
    if (!supplied || !secureEqual(supplied, session.csrf)) return response(403, { error: "Token CSRF inválido" });
  }

  let appointments = (await store.get("appointments", { type: "json" })) || [];

  if (pathname === "/api/admin/appointments" && method === "GET") {
    const status = new URL(event.rawUrl).searchParams.get("status") || "";
    const filtered = status ? appointments.filter((item) => item.status === status) : appointments;
    filtered.sort((a, b) => new Date(a.appointmentAt).getTime() - new Date(b.appointmentAt).getTime());
    return response(200, filtered);
  }

  if (pathname === "/api/admin/appointments" && method === "POST") {
    const body = parseJson(event);
    if (!body) return response(400, { error: "Pedido inválido" });
    const clientName = String(body.clientName || "").trim().slice(0,120);
    const phone = escapePhone(body.phone);
    const service = String(body.service || "").trim().slice(0,120);
    const notes = String(body.notes || "").trim().slice(0,1000);
    const appointmentAt = String(body.appointmentAt || "");
    if (!clientName || phone.replace(/\D/g, "").length < 9 || !service || !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(appointmentAt)) {
      return response(400, { error: "Dados da marcação inválidos" });
    }
    const appointment = { id: crypto.randomUUID(), clientName, phone, service, appointmentAt: new Date(appointmentAt).toISOString(), notes, status: "confirmed", createdAt: new Date().toISOString(), updatedAt: new Date().toISOString() };
    appointments.push(appointment);
    await store.setJSON("appointments", appointments);
    return response(201, appointment);
  }

  const match = pathname.match(/^\/api\/admin\/appointments\/([^/]+)(?:\/([^/]+))?$/);
  if (match) {
    const id = match[1];
    const action = match[2];
    const index = appointments.findIndex((item) => item.id === id);
    if (index < 0) return response(404, { error: "Marcação não encontrada" });

    if (action === "remind" && method === "POST") {
      const a = appointments[index];
      const date = new Date(a.appointmentAt);
      const dateText = date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short" });
      const message = `Olá ${a.clientName}!\n\nLembrete da tua marcação na Xtreme Cut:\n${dateText}\nServiço: ${a.service}\n\nCaso precises de reagendar, responde a esta mensagem.`;
      const phone = a.phone.replace(/\D/g, "");
      return response(200, { ok: true, method: "manual", url: `https://wa.me/${phone}?text=${encodeURIComponent(message)}` });
    }

    if (!action && method === "PATCH") {
      const body = parseJson(event);
      if (!["confirmed", "completed", "cancelled"].includes(body?.status)) return response(400, { error: "Estado inválido" });
      appointments[index] = { ...appointments[index], status: body.status, updatedAt: new Date().toISOString() };
      await store.setJSON("appointments", appointments);
      return response(200, { ok: true });
    }

    if (!action && method === "DELETE") {
      appointments.splice(index, 1);
      await store.setJSON("appointments", appointments);
      return response(200, { ok: true });
    }
  }

  if (pathname === "/api/admin/audit" && method === "GET") return response(200, []);

  if (pathname === "/api/admin/password" && method === "POST") {
    return response(503, { error: "Para alterar a palavra-passe, altere ADMIN_PASSWORD nas variáveis da Netlify." });
  }

  return response(404, { error: "Rota não encontrada" });
};
