(() => {
  const HUNT = window.HUNT;
  const $ = (id) => document.getElementById(id);
  const dec = new TextDecoder();
  const enc = new TextEncoder();
  const fromB64 = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

  // Case, spaces, punctuation and accents don't matter: "hOT Coffee" == "hotcoffee".
  // Must match normalize() in build.mjs.
  const normalize = (s) =>
    s.normalize("NFKD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

  // Legible-on-cream versions of the named colors used by "rainbow" hints.
  const PALETTE = {
    red: "#d62828", orange: "#ee7a00", yellow: "#e0b000", green: "#2a9d3f",
    blue: "#1d5fd1", indigo: "#4b2bb3", violet: "#9b3fc9", black: "#111111",
  };

  // Progress survives refresh. Keyed to this build so edits to the puzzle reset it.
  const STORE_KEY = "nychunt:" + HUNT.locks[0].ct.slice(0, 16);
  const loadProgress = () => { try { return JSON.parse(localStorage.getItem(STORE_KEY)) || []; } catch { return []; } };
  const saveProgress = (a) => { try { localStorage.setItem(STORE_KEY, JSON.stringify(a)); } catch {} };
  const clearProgress = () => { try { localStorage.removeItem(STORE_KEY); } catch {} };

  let index = 0;        // current stage (0-based)
  let stage = null;     // current decrypted stage payload
  let html = "";        // current question HTML (hints mutate it)
  let hintsUsed = 0;
  let answers = [];

  async function tryUnlock(lock, guess) {
    const pw = normalize(guess);
    if (!pw) return null;
    const base = await crypto.subtle.importKey("raw", enc.encode(pw), "PBKDF2", false, ["deriveKey"]);
    for (const w of lock.wraps) {
      try {
        const k = await crypto.subtle.deriveKey(
          { name: "PBKDF2", salt: fromB64(w.salt), iterations: lock.iterations, hash: "SHA-256" },
          base, { name: "AES-GCM", length: 256 }, false, ["decrypt"]
        );
        const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(w.iv) }, k, fromB64(w.ct));
        const ck = await crypto.subtle.importKey("raw", raw, "AES-GCM", false, ["decrypt"]);
        const pt = await crypto.subtle.decrypt({ name: "AES-GCM", iv: fromB64(lock.iv) }, ck, fromB64(lock.ct));
        return JSON.parse(dec.decode(pt));
      } catch { /* wrong key for this wrap; try the next */ }
    }
    return null;
  }

  function render() {
    $("course").textContent = `${index + 1} of ${HUNT.total}`;
    $("checkno").textContent = String(index + 1).padStart(3, "0");
    $("question").innerHTML = html;
    const total = stage.hints.length;
    $("hint").disabled = hintsUsed >= total;
    $("hint").hidden = total === 0;
    $("hintcount").textContent = total ? `${hintsUsed}/${total} hints` : "";
  }

  function showStage(payload, i, animate) {
    stage = payload;
    index = i;
    html = payload.question;
    hintsUsed = 0;
    $("reveals").innerHTML = "";
    $("feedback").textContent = "";
    $("feedback").className = "feedback";
    $("answer").value = "";
    $("finale").hidden = true;
    $("check").hidden = false;
    render();
    if (animate) {
      const c = $("check");
      c.classList.remove("leaving");
      c.style.animation = "none"; void c.offsetWidth; c.style.animation = "";
    }
  }

  function showFinale(payload) {
    $("check").hidden = true;
    $("finale-heading").textContent = payload.heading || "";
    $("finale-text").innerHTML = payload.text || "";
    $("finale").hidden = false;
  }

  // ---- Hint effects -------------------------------------------------------
  const escapeRe = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

  const HINTS = {
    // Adds a new line of text under the question.
    reveal(h) {
      const p = document.createElement("p");
      p.innerHTML = h.text;
      $("reveals").appendChild(p);
    },
    // Colors each letter of `word` in sequence from `colors`.
    rainbow(h) {
      const re = new RegExp(`\\b${escapeRe(h.word)}\\b`, "i");
      html = html.replace(re, (m) =>
        [...m].map((ch, i) => {
          const c = h.colors[i % h.colors.length];
          return `<span class="rainbow-letter" style="color:${PALETTE[c] || c};animation-delay:${i * 70}ms">${ch}</span>`;
        }).join("")
      );
    },
    // Swaps `find` in the question for `html`. Wrap the part to highlight in
    // class="altered", e.g. cer<em class="altered">tin can</em>.
    replace(h) {
      html = html.replace(h.find, h.html);
    },
  };

  $("hint").addEventListener("click", () => {
    const h = stage.hints[hintsUsed];
    if (!h) return;
    (HINTS[h.type] || HINTS.reveal)(h);
    hintsUsed++;
    render();
  });

  // ---- Answer submission ---------------------------------------------------
  $("form").addEventListener("submit", async (e) => {
    e.preventDefault();
    const guess = $("answer").value;
    const fb = $("feedback");
    $("submit").disabled = true;
    fb.className = "feedback";
    fb.textContent = "Checking with the kitchen…";

    const next = await tryUnlock(HUNT.locks[index], guess);
    $("submit").disabled = false;

    if (!next) {
      fb.className = "feedback bad";
      fb.textContent = "86’d. That’s not on the menu. Try again.";
      const c = $("check");
      c.classList.remove("shake"); void c.offsetWidth; c.classList.add("shake");
      return;
    }

    answers[index] = normalize(guess);
    saveProgress(answers);
    fb.className = "feedback good";
    fb.textContent = "Correct!";
    const stamp = $("stamp");
    stamp.classList.add("show");

    setTimeout(() => {
      $("check").classList.add("leaving");
      setTimeout(() => {
        stamp.classList.remove("show");
        if (next.kind === "finale") showFinale(next);
        else showStage(next, index + 1, true);
      }, 420);
    }, 900);
  });

  // ---- Boot / reset --------------------------------------------------------
  async function restore() {
    let payload = HUNT.first, i = 0;
    const saved = loadProgress();
    answers = [];
    for (; i < saved.length; i++) {
      const next = await tryUnlock(HUNT.locks[i], saved[i]);
      if (!next) break;
      answers[i] = saved[i];
      if (next.kind === "finale") return showFinale(next);
      payload = next;
    }
    showStage(payload, i, false);
  }

  function showIntro() {
    $("check").hidden = true;
    $("finale").hidden = true;
    $("reset-row").hidden = true;
    $("intro").hidden = false;
  }

  function start() {
    $("intro").hidden = true;
    $("reset-row").hidden = false;
    showStage(HUNT.first, 0, true);
    $("answer").focus();
  }

  function reset() {
    clearProgress();
    answers = [];
    if (HUNT.intro) showIntro(); else start();
  }
  $("reset").addEventListener("click", reset);
  $("restart").addEventListener("click", reset);
  $("start").addEventListener("click", start);

  document.title = HUNT.title;
  $("title").textContent = HUNT.title;
  $("intro-title").textContent = HUNT.title;
  $("subtitle").textContent = HUNT.subtitle || "";
  $("intro-text").textContent = HUNT.intro || "";

  // First visit shows the intro; returning players resume where they left off.
  if (HUNT.intro && loadProgress().length === 0) showIntro();
  else restore();
})();
