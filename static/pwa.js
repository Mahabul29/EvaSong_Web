"use strict";
if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});

let installPrompt = null;
window.addEventListener("beforeinstallprompt", (e) => {
  e.preventDefault();
  installPrompt = e;
});
document.querySelectorAll("[data-install]").forEach((button) => {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) button.hidden = true;
  button.addEventListener("click", async () => {
    if (!installPrompt) {
      alert("Open your browser menu and choose 'Install app' or 'Add to Home screen'.");
      return;
    }
    installPrompt.prompt();
    await installPrompt.userChoice;
    installPrompt = null;
  });
});

// Bottom popup shown when the website opens. Closing it hides it until the next visit.
(() => {
  if (matchMedia("(display-mode: standalone)").matches || navigator.standalone) return;
  try { if (sessionStorage.getItem("eva_a2hs")) return; } catch (_) {}
  const box = document.createElement("div");
  box.className = "a2hs";
  box.setAttribute("role", "dialog");
  box.setAttribute("aria-label", "Add to Home screen");
  box.innerHTML = '<img src="/static/icon-192.png" alt=""><div><b>Add FreeSong to Home screen</b>' +
    '<span>Open it like an app</span></div><button class="add">Add</button><button class="x" aria-label="Close">✕</button>';
  const close = () => {
    box.remove();
    try { sessionStorage.setItem("eva_a2hs", "1"); } catch (_) {}
  };
  box.querySelector(".x").onclick = close;
  box.querySelector(".add").onclick = async () => {
    if (installPrompt) {
      installPrompt.prompt();
      await installPrompt.userChoice;
      installPrompt = null;
      close();
      return;
    }
    // The browser gives no install prompt (for example iPhone), so show the steps.
    box.querySelector("span").textContent = /iphone|ipad|ipod/i.test(navigator.userAgent)
      ? "Tap Share, then Add to Home Screen"
      : "Browser menu ⋮, then Add to Home screen";
  };
  window.addEventListener("appinstalled", close);
  document.body.append(box);
})();
