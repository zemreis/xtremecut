import crypto from "node:crypto";
import { getStore } from "@netlify/blobs";
import { google } from "googleapis";

async function syncGoogleCalendar(store) {
  const calendarId = process.env.GOOGLE_CALENDAR_ID;
  const accountJson = process.env.GOOGLE_SERVICE_ACCOUNT_JSON;
  if (!calendarId || !accountJson) return;

  const credentials = JSON.parse(Buffer.from(accountJson, "base64").toString("utf8"));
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

  let appointments = (await store.get("appointments", { type: "json" })) || [];
  for (const event of events.data.items || []) {
    const start = event.start?.dateTime || (event.start?.date ? `${event.start.date}T09:00:00Z` : null);
    if (!start) continue;

    const attendee = event.attendees?.find((item) => item.email && item.responseStatus !== "declined") || null;
    const description = String(event.description || "");
    const phoneMatch = description.match(/(?:\+?[0-9][0-9 ()-]{8,24}[0-9])/);
    const phone = phoneMatch ? phoneMatch[0].replace(/[^0-9]/g, "") : "Não informado";
    const clientName = attendee?.displayName || attendee?.email?.split("@")[0] || event.summary || "Cliente";
    const index = appointments.findIndex((item) => item.googleEventId === event.id);

    if (index >= 0) {
      appointments[index] = {
        ...appointments[index],
        clientName,
        phone,
        service: event.summary || "Marcação Google Calendar",
        appointmentAt: new Date(start).toISOString(),
        notes: [attendee?.email ? `Email: ${attendee.email}` : "", description].filter(Boolean).join("\n").slice(0, 1000),
        status: event.status === "cancelled" ? "cancelled" : "confirmed",
        updatedAt: new Date().toISOString()
      };
    } else if (event.status !== "cancelled") {
      appointments.push({
        id: crypto.randomUUID(),
        googleEventId: event.id,
        clientName,
        phone,
        service: event.summary || "Marcação Google Calendar",
        appointmentAt: new Date(start).toISOString(),
        notes: [attendee?.email ? `Email: ${attendee.email}` : "", description].filter(Boolean).join("\n").slice(0, 1000),
        status: "confirmed",
        reminder24hSent: false,
        reminder2hSent: false,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString()
      });
    }
  }

  await store.setJSON("appointments", appointments);
}

async function sendWhatsAppTemplate(appointment, kind) {
  const phoneNumberId = process.env.WHATSAPP_PHONE_NUMBER_ID;
  const accessToken = process.env.WHATSAPP_ACCESS_TOKEN;
  const templateName = process.env.WHATSAPP_TEMPLATE_NAME;
  const templateLanguage = process.env.WHATSAPP_TEMPLATE_LANGUAGE || "pt_PT";

  if (!phoneNumberId || !accessToken || !templateName) return false;

  const phone = String(appointment.phone || "").replace(/[^0-9]/g, "");
  if (!/^351[0-9]{9}$/.test(phone)) return false;

  const date = new Date(appointment.appointmentAt);
  const dateText = date.toLocaleString("pt-PT", { timeZone: "Europe/Lisbon", dateStyle: "full", timeStyle: "short" });
  const kindText = kind === "24h" ? "daqui a 24 horas" : "daqui a 2 horas";

  const response = await fetch(`https://graph.facebook.com/v22.0/${phoneNumberId}/messages`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${accessToken}`,
      "Content-Type": "application/json"
    },
    body: JSON.stringify({
      messaging_product: "whatsapp",
      to: phone,
      type: "template",
      template: {
        name: templateName,
        language: { code: templateLanguage },
        components: [{
          type: "body",
          parameters: [
            { type: "text", text: appointment.clientName || "Cliente" },
            { type: "text", text: kindText },
            { type: "text", text: dateText },
            { type: "text", text: appointment.service || "Marcação" }
          ]
        }]
      }
    })
  });

  return response.ok;
}

export default async () => {
  const store = getStore("xtreme-cut-admin");

  await syncGoogleCalendar(store).catch(() => {});

  let appointments = (await store.get("appointments", { type: "json" })) || [];
  const now = Date.now();

  for (let index = 0; index < appointments.length; index++) {
    const appointment = appointments[index];
    if (appointment.status !== "confirmed" || !appointment.appointmentAt) continue;

    const diff = new Date(appointment.appointmentAt).getTime() - now;

    if (!appointment.reminder24hSent && diff > 23 * 60 * 60 * 1000 && diff <= 25 * 60 * 60 * 1000) {
      if (await sendWhatsAppTemplate(appointment, "24h")) {
        appointments[index] = { ...appointment, reminder24hSent: true, updatedAt: new Date().toISOString() };
      }
    }

    if (!appointment.reminder2hSent && diff > 60 * 60 * 1000 && diff <= 3 * 60 * 60 * 1000) {
      if (await sendWhatsAppTemplate(appointment, "2h")) {
        appointments[index] = { ...appointment, reminder2hSent: true, updatedAt: new Date().toISOString() };
      }
    }
  }

  await store.setJSON("appointments", appointments);
  return new Response("OK", { status: 200 });
};
