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
