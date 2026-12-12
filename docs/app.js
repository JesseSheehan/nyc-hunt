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

  // ---- Letter boxes (final puzzle) ----------------------------------------
  // One box per letter. Typing moves to the next box, Backspace on an empty box
  // moves back, arrows move freely, and pasting fills boxes from the cursor on.
  // `length` is a number, or an array of numbers for multi-word answers
  // (each word gets its own group with a gap between).
  // `circle` is the 1-based position of the circled letter across the whole answer.
  const META_KEY = STORE_KEY + ":meta";
  const loadMeta = () => { try { return JSON.parse(localStorage.getItem(META_KEY)) || {}; } catch { return {}; } };
  const saveMeta = (m) => { try { localStorage.setItem(META_KEY, JSON.stringify(m)); } catch {} };

  function makeBoxes(container, length, circle, saveId, label) {
    const words = Array.isArray(length) ? length : [length];
    const saved = (loadMeta()[saveId] || "");
    const boxes = [];
    container.innerHTML = "";
    words.forEach((n, w) => {
      const group = document.createElement("span");
      group.className = "box-word";
      for (let k = 0; k < n; k++) {
        const b = document.createElement("input");
        const pos = boxes.length + 1;
        b.className = "box" + (pos === circle ? " circled" : "");
        b.maxLength = 1;
        b.inputMode = "text";
        b.autocapitalize = "characters";
        b.spellcheck = false;
        b.setAttribute("aria-label", `${label}, letter ${pos}${pos === circle ? " (circled)" : ""}`);
        b.value = saved[boxes.length] && saved[boxes.length] !== " " ? saved[boxes.length] : "";
        group.appendChild(b);
        boxes.push(b);
      }
      container.appendChild(group);
    });

    const persist = () => {
      const m = loadMeta();
      m[saveId] = boxes.map((b) => b.value || " ").join("");
      saveMeta(m);
    };
    const clean = (s) => s.normalize("NFKD").replace(/[^A-Za-z0-9]/g, "").toUpperCase();

    boxes.forEach((b, i) => {
      b.addEventListener("input", () => {
        const v = clean(b.value);
        b.value = v.slice(-1);
        if (b.value && boxes[i + 1]) boxes[i + 1].focus();
        persist();
      });
      b.addEventListener("keydown", (e) => {
        if (e.key === "Backspace" && !b.value && boxes[i - 1]) {
          e.preventDefault();
          boxes[i - 1].value = "";
          boxes[i - 1].focus();
          persist();
        } else if (e.key === "ArrowLeft" && boxes[i - 1]) {
          e.preventDefault(); boxes[i - 1].focus();
        } else if (e.key === "ArrowRight" && boxes[i + 1]) {
          e.preventDefault(); boxes[i + 1].focus();
        }
      });
      b.addEventListener("focus", () => b.select());
      b.addEventListener("paste", (e) => {
        e.preventDefault();
        const text = clean((e.clipboardData || window.clipboardData).getData("text"));
        let j = i;
        for (const ch of text) { if (!boxes[j]) break; boxes[j++].value = ch; }
        (boxes[Math.min(j, boxes.length - 1)]).focus();
        persist();
      });
    });
    return boxes;
  }

  let finalBoxes = [];

  function renderMeta() {
    const wrap = $("meta");
    wrap.innerHTML = "";
    stage.items.forEach((it, n) => {
      const item = document.createElement("div");
      item.className = "meta-item";
      const q = document.createElement("p");
      q.className = "meta-q";
      q.innerHTML = `<span class="meta-num">${n + 1}.</span> ${it.question}`;
      const row = document.createElement("div");
      row.className = "boxes";
      item.append(q, row);
      wrap.appendChild(item);
      makeBoxes(row, it.length, it.circle, "item" + n, `Answer ${n + 1}`);
    });
    finalBoxes = makeBoxes($("final-boxes"), stage.finalLength, 0, "final", "Final answer");
  }

  function setMode(isMeta) {
    $("meta").hidden = !isMeta;
    $("answer-row").hidden = isMeta;
    $("final-row").hidden = !isMeta;
    $("order-label").textContent = isMeta ? "Final answer" : "Your answer";
    $("order-label").htmlFor = isMeta ? "" : "answer";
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
    $("reset-row").hidden = false;
    setMode(!!payload.metaKind);
    if (payload.metaKind) renderMeta();
    render();
    if (animate) {
      const c = $("check");
      c.classList.remove("leaving");
      c.style.animation = "none"; void c.offsetWidth; c.style.animation = "";
    }
  }

  function showFinale(payload) {
    $("check").hidden = true;
    $("reset-row").hidden = true;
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
    const fb = $("feedback");
    let guess;
    if (stage.metaKind) {
      if (finalBoxes.some((b) => !b.value)) {
        fb.className = "feedback bad";
        fb.textContent = "Fill in every letter of the final answer first.";
        return;
      }
      guess = finalBoxes.map((b) => b.value).join("");
    } else {
      guess = $("answer").value;
      if (!guess.trim()) { $("answer").focus(); return; }
    }
    $("submit").disabled = $("submit2").disabled = true;
    fb.className = "feedback";
    fb.textContent = "Checking with the kitchen…";

    const next = await tryUnlock(HUNT.locks[index], guess);
    $("submit").disabled = $("submit2").disabled = false;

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
    try { localStorage.removeItem(META_KEY); } catch {}
    answers = [];
    if (HUNT.intro) showIntro(); else start();
  }
  // Developer skip (only with ?dev=<password> in the URL; see build.mjs).
  const devPw = new URLSearchParams(location.search).get("dev");
  if (devPw && HUNT.devLock) {
    $("dev-row").hidden = false;
    $("devskip").addEventListener("click", async () => {
      $("devskip").disabled = true;
      const next = await tryUnlock(HUNT.devLock, devPw);
      $("devskip").disabled = false;
      if (!next) { $("devskip").textContent = "Dev: wrong password"; return; }
      $("intro").hidden = true;
      $("reset-row").hidden = false;
      showStage(next, next.devIndex, true);
    });
  }

  $("reset").addEventListener("click", reset);
  $("restart").addEventListener("click", reset);
  $("start").addEventListener("click", start);

  document.title = HUNT.title;
  $("title").textContent = HUNT.title;
  $("intro-title").textContent = HUNT.title;
  $("subtitle").textContent = HUNT.subtitle || "";
  $("subtitle").hidden = !HUNT.subtitle;
  $("intro-text").textContent = HUNT.intro || "";

  // First visit shows the intro; returning players resume where they left off.
  if (HUNT.intro && loadProgress().length === 0) showIntro();
  else restore();
})();
