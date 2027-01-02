"use strict";
/* First visit: a small card in place of the greeting, to pick languages and artists. Uses the globals from app.js. */
(() => {
  const returning = ["setup", "lang", "history", "liked", "follows"].some((k) => load(k, null) !== null);
  if (returning) return;
  const seeds = JSON.parse($("artistSeeds").textContent);
  const languages = [...$("setLang").options].map((o) => o.value).filter((l) => l !== "All");
  const picked = { languages: new Set(), artists: new Set() };
  const box = el("div", { className: "setup", role: "dialog", ariaModal: "true", ariaLabel: "Set up FreeSong" });
  box.setAttribute("data-nosnippet", "");
  const greeting = [document.querySelector("#view-music .greet"), $("greetSub")];
  const card = el("div", { className: "setup-card" },
    el("div", {}, el("b", { textContent: "Set up your music" }), el("span", { textContent: "Pick languages and artists" })),
    el("button", { className: "setup-go", textContent: "Set up", onclick: () => {
      document.body.append(box);
      document.body.style.overflow = "hidden";
      chooseLanguages();
    } }),
    el("button", { className: "setup-close", textContent: "✕", ariaLabel: "Dismiss", onclick: () => finish(false) }));
  card.setAttribute("data-nosnippet", "");
  greeting[0].before(card);
  greeting.forEach((node) => (node.hidden = true));

  function finish(keep) {
    if (keep) {
      state.langs = [...picked.languages];
      state.lang = state.langs.length === 1 ? state.langs[0] : "All";
      state.follows = [...picked.artists];
      for (const name of state.follows) state.stats.artists[name] = 3; // used by suggestions
      save("lang", state.lang);
      save("follows", state.follows);
      save("stats", state.stats);
      markLanguage(); // also saves the languages
      renderMe();
      loadHome();
    }
    save("setup", true);
    document.body.style.overflow = "";
    box.remove();
    card.remove();
    greeting.forEach((node) => (node.hidden = false));
  }
  // Closing keeps the card, so the setup can be done later.
  function close() {
    document.body.style.overflow = "";
    box.remove();
  }
  function screen(step, title, hint, content, set, nextText, next) {
    const button = el("button", { className: "setup-next", textContent: nextText, onclick: next });
    const update = () => (button.disabled = set === picked.languages && !set.size);
    content.addEventListener("click", (e) => {
      const choice = e.target.closest("[data-value]");
      if (!choice) return;
      const value = choice.dataset.value;
      set.has(value) ? set.delete(value) : set.add(value);
      choice.setAttribute("aria-pressed", set.has(value));
      update();
    });
    update();
    box.replaceChildren(el("div", { className: "setup-in" },
      el("div", { className: "setup-top" }, el("span", { textContent: `Step ${step} of 2` }),
        el("button", { textContent: "Close", onclick: close })),
      el("h2", { textContent: title }), el("p", { className: "muted", textContent: hint }), content), button);
    box.scrollTop = 0;
  }
  function choice(set, value, className, ...children) {
    const button = el("button", { className }, ...children);
    button.dataset.value = value;
    button.setAttribute("aria-pressed", set.has(value));
    return button;
  }
  function chooseLanguages() {
    const grid = el("div", { className: "setup-langs" },
      ...languages.map((l) => choice(picked.languages, l, "", l)));
    screen(1, "Set up your music", "Choose the languages you like.", grid, picked.languages, "Next", chooseArtists);
  }
  function chooseArtists() {
    // Take turns between the chosen languages, so each one is represented.
    const lists = [...picked.languages].map((l) => (seeds[l] || []).map((n) => n.replace(new RegExp(` ${l}$`), "")));
    const names = [];
    for (let i = 0; i < 24; i++) for (const list of lists) if (list[i] && !names.includes(list[i])) names.push(list[i]);
    const shown = names.slice(0, 24);
    for (const name of picked.artists) if (!shown.includes(name)) picked.artists.delete(name);
    const grid = el("div", { className: "setup-artists" }, ...shown.map((name) => {
      const face = el("i", { textContent: name.charAt(0) });
      artistPhoto(name).then((image) => { if (image) face.replaceChildren(el("img", { src: image, alt: "" })); });
      return choice(picked.artists, name, "artist", face, el("span", { textContent: name }));
    }));
    screen(2, "Pick your artists", shown.length ? "Choose any you like." : "No artist list for these languages yet.",
      grid, picked.artists, "Start listening", () => finish(true));
    box.querySelector(".setup-top").prepend(el("button", { textContent: "← Back", onclick: chooseLanguages }));
  }
})();
