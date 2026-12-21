"use strict";

const header = document.getElementById("header");
const menuButton = document.getElementById("menuButton");
const nav = document.getElementById("nav");
const dateInput = document.getElementById("bookingDate");
const serviceSelect = document.getElementById("serviceSelect");
const timeGrid = document.getElementById("timeGrid");
const confirmButton = document.getElementById("confirmBooking");
let selectedTime = "";

menuButton?.addEventListener("click", () => {
  const open = nav.classList.toggle("open");
  menuButton.setAttribute("aria-expanded", String(open));
});

nav?.querySelectorAll("a").forEach((link) => link.addEventListener("click", () => {
  nav.classList.remove("open");
  menuButton?.setAttribute("aria-expanded", "false");
}));

window.addEventListener("scroll", () => {
  header?.classList.toggle("is-scrolled", window.scrollY > 40);
});

const today = new Date();
const localToday = new Date(today.getTime() - today.getTimezoneOffset() * 60000).toISOString().split("T")[0];
dateInput.min = localToday;

document.querySelectorAll(".service-row[data-service]").forEach((row) => {
  row.querySelector("button")?.addEventListener("click", () => {
    const name = row.dataset.service;
    const price = row.dataset.price;
    [...serviceSelect.options].forEach((option) => {
      if (option.value === `${name}|${price}`) serviceSelect.value = option.value;
    });
    document.getElementById("marcar")?.scrollIntoView({ behavior: "smooth" });
  });
});

function makeTimeGrid() {
  timeGrid.innerHTML = "";
  selectedTime = "";
  confirmButton.disabled = true;
  const times = ["09:00","10:00","11:00","14:00","15:00","16:00","17:00","18:00"];
  times.forEach((time) => {
    const button = document.createElement("button");
    button.type = "button";
    button.textContent = time;
    button.addEventListener("click", () => {
      timeGrid.querySelectorAll("button").forEach((item) => item.classList.remove("selected"));
      button.classList.add("selected");
      selectedTime = time;
      confirmButton.disabled = !dateInput.value;
    });
    timeGrid.appendChild(button);
  });
}

makeTimeGrid();
dateInput.addEventListener("change", () => {
  confirmButton.disabled = !(dateInput.value && selectedTime);
});

confirmButton.addEventListener("click", () => {
  if (!dateInput.value || !selectedTime) return;
  const [service, price] = serviceSelect.value.split("|");
  const date = new Date(`${dateInput.value}T12:00:00`);
  const dateText = date.toLocaleDateString("pt-PT", { weekday: "long", day: "2-digit", month: "long", year: "numeric" });
  const message = `Olá! Gostaria de marcar:\n\nServiço: ${service}\nPreço: ${price}€\nDia: ${dateText}\nHora: ${selectedTime}\n\nBarbearia: Xtreme Cut by Paulo Ferreira — Alter do Chão`;
  window.open(`https://wa.me/351918089076?text=${encodeURIComponent(message)}`, "_blank", "noopener,noreferrer");
});

document.getElementById("year").textContent = new Date().getFullYear();
