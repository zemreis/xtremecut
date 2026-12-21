"use strict";

let csrf = "";
const GOOGLE_APPOINTMENTS_URL = "https://calendar.google.com/calendar/appointments/schedules/AcZssZ3xEgXfrlrc__GsODEFG1era8oQqIEOOe4nkJTxgwxGctj5xJzXhkx5dACsL-iy2EWgffy0qJFl?gv=true";
const loginView = document.getElementById("loginView");
const adminView = document.getElementById("adminView");

async function api(url, options = {}) {
  const headers = { ...(options.headers || {}) };
  if (options.body) headers["Content-Type"] = "application/json";
  if (csrf) headers["X-CSRF-Token"] = csrf;
  const response = await fetch(url, { credentials: "same-origin", ...options, headers });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.error || "Erro inesperado");
  return data;
}

async function checkSession() {
  try {
    const me = await api("/api/admin/me");
    csrf = me.csrf;
    document.getElementById("adminUser").textContent = me.username;
    loginView.hidden = true;
    adminView.hidden = false;
    syncCalendarAutomatically();
    loadAppointments();
    window.clearInterval(window.xtremeSyncInterval);
    window.xtremeSyncInterval = window.setInterval(syncCalendarAutomatically, 60000);
  } catch (_) {
    loginView.hidden = false;
    adminView.hidden = true;
  }
}

document.getElementById("loginForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const form = event.currentTarget;
  const body = Object.fromEntries(new FormData(form));
  try {
    const result = await api("/api/admin/login", { method: "POST", body: JSON.stringify(body) });
    csrf = result.csrf;
    document.getElementById("loginError").textContent = "";
    await checkSession();
  } catch (error) {
    document.getElementById("loginError").textContent = error.message;
  }
});

document.getElementById("logoutButton").addEventListener("click", async () => {
  try { await api("/api/admin/logout", { method: "POST", body: "{}" }); } catch (_) {}
  location.reload();
});

document.querySelectorAll(".sidebar nav button").forEach((button) => button.addEventListener("click", () => {
  document.querySelectorAll(".sidebar nav button").forEach((item) => item.classList.remove("nav-active"));
  button.classList.add("nav-active");
  const view = button.dataset.view;
  document.querySelectorAll(".view-panel").forEach((panel) => panel.hidden = true);
  document.getElementById(view + "View").hidden = false;
  document.getElementById("viewTitle").textContent = view === "appointments" ? "Marcações" : view === "audit" ? "Auditoria" : "Segurança";
  if (view === "audit") loadAudit();
}));

function formatDate(value) {
  return new Date(value).toLocaleString("pt-PT", { dateStyle: "short", timeStyle: "short" });
}

async function loadAppointments() {
  const status = document.getElementById("statusFilter").value;
  const rows = await api(`/api/admin/appointments${status ? `?status=${encodeURIComponent(status)}` : ""}`);
  const body = document.getElementById("appointmentsBody");
  body.innerHTML = rows.map((a) => `<tr>
    <td><strong>${escapeHtml(a.clientName || a.client_name)}</strong></td><td>${escapeHtml(a.phone)}</td><td>${escapeHtml(a.service)}</td>
    <td>${formatDate(a.appointmentAt || a.appointment_at)}</td><td>${statusLabel(a.status)}</td>
    <td>${escapeHtml((a.notes || "—").slice(0,180))}<br><small>Lembretes: ${a.reminder24hSent ? "24h enviado" : "24h por enviar"} · ${a.reminder2hSent ? "2h enviado" : "2h por enviar"}</small></td>
    <td><div class="actions">
      <button data-remind="${a.id}">WhatsApp</button>
      <button data-status="${a.status === "cancelled" ? "confirmed" : "cancelled"}" data-id="${a.id}">${a.status === "cancelled" ? "Reativar" : "Cancelar"}</button>
      <button class="danger" data-delete="${a.id}">Eliminar</button>
    </div></td></tr>`).join("") || '<tr><td colspan="7">Sem marcações.</td></tr>';

  const now = new Date();
  const tomorrow = new Date(now); tomorrow.setDate(now.getDate() + 1);
  const weekEnd = new Date(now); weekEnd.setDate(now.getDate() + 7);
  document.getElementById("todayCount").textContent = rows.filter((a) => sameDay(new Date(a.appointmentAt || a.appointment_at), now) && a.status !== "cancelled").length;
  document.getElementById("upcomingCount").textContent = rows.filter((a) => new Date(a.appointmentAt || a.appointment_at) >= now && a.status === "confirmed").length;
  document.getElementById("weekCount").textContent = rows.filter((a) => new Date(a.appointmentAt || a.appointment_at) >= now && new Date(a.appointmentAt || a.appointment_at) <= weekEnd && a.status !== "cancelled").length;
}

function sameDay(a, b) { return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate(); }
function statusLabel(status) { return status === "confirmed" ? "Confirmada" : status === "completed" ? "Concluída" : "Cancelada"; }
function escapeHtml(value) { const div = document.createElement("div"); div.textContent = value; return div.innerHTML; }

document.getElementById("statusFilter").addEventListener("change", loadAppointments);

async function syncCalendarAutomatically(showResult = false) {
  const button = document.getElementById("syncCalendar");
  try {
    const result = await api("/api/admin/google-calendar/sync", { method: "POST", body: "{}" });
    if (showResult) alert(`Sincronizadas: ${result.imported} novas, ${result.updated} atualizadas.`);
    await loadAppointments();
  } catch (error) {
    if (showResult) alert(error.message);
  } finally {
    if (button) {
      button.disabled = false;
      button.textContent = "Sincronizar Google";
    }
  }
}

document.getElementById("syncCalendar").addEventListener("click", async () => {
  const button = document.getElementById("syncCalendar");
  button.disabled = true;
  button.textContent = "A sincronizar...";
  try {
    await syncCalendarAutomatically(true);
  } catch (error) { alert(error.message); }
  button.disabled = false;
  button.textContent = "Sincronizar Google";
});

document.getElementById("appointmentsBody").addEventListener("click", async (event) => {
  const remind = event.target.dataset.remind;
  const statusId = event.target.dataset.id;
  const deleteId = event.target.dataset.delete;
  try {
    if (remind) {
      const result = await api(`/api/admin/appointments/${remind}/remind`, { method: "POST", body: "{}" });
      if (result.method === "manual") window.open(result.url, "_blank", "noopener,noreferrer");
      else alert("Lembrete enviado por WhatsApp.");
    }
    if (statusId) {
      await api(`/api/admin/appointments/${statusId}`, { method: "PATCH", body: JSON.stringify({ status: event.target.dataset.status }) });
      loadAppointments();
    }
    if (deleteId && confirm("Eliminar esta marcação?")) {
      await api(`/api/admin/appointments/${deleteId}`, { method: "DELETE", body: "{}" });
      loadAppointments();
    }
  } catch (error) { alert(error.message); }
});

const dialog = document.getElementById("appointmentDialog");
document.getElementById("newAppointment").addEventListener("click", () => {
  window.open(GOOGLE_APPOINTMENTS_URL, "_blank", "noopener,noreferrer");
});
document.getElementById("appointmentForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const body = Object.fromEntries(new FormData(event.currentTarget));
  try {
    await api("/api/admin/appointments", { method: "POST", body: JSON.stringify(body) });
    dialog.close();
    event.currentTarget.reset();
    loadAppointments();
  } catch (error) { alert(error.message); }
});

async function loadAudit() {
  const rows = await api("/api/admin/audit");
  document.getElementById("auditBody").innerHTML = rows.map((row) => `<tr><td>${formatDate(row.created_at)}</td><td>${escapeHtml(row.action)}</td><td>${escapeHtml(row.details || "—")}</td><td>${escapeHtml(row.ip || "—")}</td></tr>`).join("") || '<tr><td colspan="4">Sem atividade.</td></tr>';
}

document.getElementById("passwordForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const password = new FormData(event.currentTarget).get("password");
  try {
    await api("/api/admin/password", { method: "POST", body: JSON.stringify({ password }) });
    document.getElementById("passwordMessage").textContent = "Palavra-passe atualizada. Inicie sessão novamente.";
    setTimeout(() => location.reload(), 1200);
  } catch (error) { document.getElementById("passwordMessage").textContent = error.message; }
});

checkSession();
