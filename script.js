"use strict";

const header = document.getElementById("header");
const menuButton = document.getElementById("menuButton");
const nav = document.getElementById("nav");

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

document.querySelectorAll(".service-row[data-service]").forEach((row) => {
  row.querySelector("button")?.addEventListener("click", () => {
    document.getElementById("marcar")?.scrollIntoView({ behavior: "smooth" });
  });
});

document.getElementById("year").textContent = new Date().getFullYear();
