/* 사내 IT 요청 분류기 — 화면.
 * 흐름: 문장 → 가림(mask.js, 브라우저 안) → AI(api/classify) → 실패하면 규칙(rules.js)
 * 채점: 정답 30개를 규칙으로, 또는 AI로(10개씩 세 번) 돌려 맞힌 수를 센다.
 * 정답 · 낱말 · 기준은 코드에 적지 않고 data/answer.json · keywords.json · criteria.json 에서 읽는다.
 */
(function () {
  "use strict";
  const $ = s => document.querySelector(s);
  const S = { criteria: null, kw: null, test: [], practice: [], aiResults: null, serverDefault: "" };
  const KEYS = ["category", "urgency"];

  // 한 번에 AI로 보내는 채점 묶음. 서버 한도(10)와 같다 — 느린 모델이 60초를 넘기지 않도록.
  const BATCH = 10;

  // ── 모델 고르기 ─────────────────────────────────────
  // 모델 이름은 자주 바뀐다 — 배포 전에 https://aistudio.google.com/docs/pricing 에서 다시 확인한다.
  const MODELS = [
    "gemini-4-hydrogen",
    "gemini-3.8-flash",
    "gemini-3.6-flash",
    "gemini-3.5-flash-lite",
    "gemini-3.1-flash-lite",
  ];
  const KEY_MODE = "classifier.modelMode";   // "" | 모델 이름 | "__custom__"
  const KEY_CUSTOM = "classifier.modelCustom";
  const CUSTOM = "__custom__";
  const MODEL_RE = /^[A-Za-z0-9][A-Za-z0-9._\-]{0,63}$/;

  function store(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* 시크릿 창 등 — 기억만 못 할 뿐 */ } }
  function recall(k) { try { return localStorage.getItem(k) || ""; } catch (e) { return ""; } }

  // 지금 쓸 모델 이름. 빈 문자열이면 «서버 기본값».
  function chosenModel() {
    const mode = $("#model-select").value;
    return mode === CUSTOM ? $("#model-custom").value.trim() : mode;
  }

  function showModel() {
    const mode = $("#model-select").value, m = chosenModel();
    $("#model-custom").hidden = mode !== CUSTOM;
    let msg;
    if (mode === "") msg = `서버 기본값으로 호출합니다 — ${S.serverDefault || "기본 모델 이름을 아직 모릅니다(서버 함수 없음)"}`;
    else if (!m) msg = "모델 이름을 입력하세요";
    else if (!MODEL_RE.test(m)) msg = `모델 이름이 올바르지 않습니다 — 영문·숫자·점·밑줄·하이픈만, 64자까지`;
    else msg = `${m} 모델로 호출합니다`;
    $("#model-now").textContent = msg;
  }

  // 채점 표 «AI» 열 제목에 실제로 쓰인 모델을 붙인다
  function usedModelName(r) { return r.model || chosenModel() || S.serverDefault; }

  function initModel() {
    const sel = $("#model-select");
    sel.innerHTML = [`<option value="">서버 기본값</option>`]
      .concat(MODELS.map(m => `<option value="${m}">${m}</option>`))
      .concat(`<option value="${CUSTOM}">직접 입력…</option>`).join("");
    const saved = recall(KEY_MODE);
    sel.value = [...sel.options].some(o => o.value === saved) ? saved : "";
    $("#model-custom").value = recall(KEY_CUSTOM);
    sel.addEventListener("change", () => { store(KEY_MODE, sel.value); showModel(); });
    $("#model-custom").addEventListener("input", e => { store(KEY_CUSTOM, e.target.value.trim()); showModel(); });
    showModel();
    // 서버 기본 모델 이름 (키는 오지 않는다). 서버 함수가 없으면 조용히 넘어간다.
    fetch("api/classify").then(r => r.ok ? r.json() : null).then(j => {
      if (j && typeof j.default === "string") { S.serverDefault = j.default; showModel(); }
    }).catch(() => {});
  }

  async function load() {
    const [c, k, t, p] = await Promise.all([
      fetch("criteria.json").then(r => r.json()),
      fetch("keywords.json").then(r => r.json()),
      fetch("data/answer.json").then(r => r.json()),
      fetch("data/practice.json").then(r => r.json()),
    ]);
    S.criteria = c; S.kw = k; S.test = t; S.practice = p;
    renderCriteria();
  }

  document.querySelectorAll(".tabs button").forEach(b => b.addEventListener("click", () => {
    document.querySelectorAll(".tabs button").forEach(x => x.setAttribute("aria-selected", x === b));
    ["try", "score", "rules"].forEach(k => { $("#tab-" + k).hidden = k !== b.dataset.tab; });
  }));

  async function askAI(maskedTexts) {
    const model = chosenModel();
    if (model && !MODEL_RE.test(model)) return { results: null, reason: "모델 이름이 올바르지 않습니다" };
    try {
      const r = await fetch("api/classify", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ texts: maskedTexts, criteria: S.criteria, model }),
      });
      if (!r.ok) return { results: null, reason: `서버 함수가 없습니다 (HTTP ${r.status}) — 올린 주소에서만 AI가 붙습니다` };
      return await r.json();
    } catch (e) {
      return { results: null, reason: "서버 함수에 닿지 못했습니다" };
    }
  }

  function esc(s) { return String(s).replace(/[&<>"]/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" })[c]); }
  function chips(el, res) {
    el.innerHTML = KEYS.map(k => `<span class="chip ${res[k]}">${res[k]}</span>`).join("");
  }
  const ruleOf = text => Rules.classify(text, S.criteria, S.kw);

  $("#btn-sample").addEventListener("click", () => {
    $("#input").value = S.practice[Math.floor(Math.random() * S.practice.length)].text;
  });

  $("#btn-classify").addEventListener("click", async () => {
    const text = $("#input").value.trim();
    if (!text) return;
    const btn = $("#btn-classify");
    btn.disabled = true; btn.textContent = "분류 중…";

    const m = Mask.mask(text);
    $("#sent").hidden = false;
    $("#sent-text").textContent = m.masked;
    $("#sent-found").innerHTML = m.found.length
      ? m.found.map(f => `<span class="tag">${f.type} 가림</span>`).join("")
      : `<span class="muted">가린 것 없음</span>`;

    const rule = ruleOf(m.masked);
    const ai = await askAI([m.masked]);
    const got = ai.results && ai.results[0];

    $("#result").hidden = false;
    if (got) {
      $("#main-by").textContent = "AI · " + (ai.model || "");
      chips($("#main-chips"), got);
      $("#main-reason").textContent = got.reason || "";
      $("#note").hidden = true;
    } else {
      $("#main-by").textContent = "규칙";
      chips($("#main-chips"), rule);
      $("#main-reason").textContent = rule.reason;
      $("#note").hidden = false;
      $("#note").textContent = `AI 없이 규칙으로 갈랐습니다 — ${ai.reason || "AI 응답 없음"}`;
    }
    chips($("#rule-chips"), rule);
    $("#rule-reason").textContent = rule.reason;
    $("#card-rule").hidden = !got;

    btn.disabled = false; btn.textContent = "분류하기";
  });

  // ── 채점 ───────────────────────────────────────────
  const pct = x => x.toFixed(x % 1 ? 1 : 0) + "%";
  const cell = k => document.querySelector(`[data-k="${k}"]`);

  function showScore(who, s, blank) {
    $("#score-table").hidden = false;
    for (const k of KEYS) cell(`${who}-${k}`).textContent = `${s.right[k]} / ${s.n} (${pct(s.accuracy[k])})`;
    cell(`${who}-all`).textContent = `${s.both} / ${s.n}`;
    cell(`${who}-sec`).textContent = `${s.secMiss} / ${s.secTotal}`;
    cell(`${who}-blank`).textContent = blank == null ? "—" : `${blank}건`;
    $("#wrong").hidden = false;
    $("#wrong-who").textContent = (who === "ai" ? "— AI" : "— 규칙") + " · 정답 → 판정";
    $("#wrong-list").innerHTML = s.wrong.map(w => {
      const diff = KEYS.filter(k => w.got[k] !== w.want[k]).map(k => `${w.want[k]}→${w.got[k]}`).join(" · ");
      return `<li><span class="t">${esc(w.text)}</span><br><span class="d">${w.id} · ${diff}${w.note ? " · " + w.note : ""}</span></li>`;
    }).join("");
  }

  $("#btn-score-rule").addEventListener("click", () => {
    showScore("rule", Rules.score(S.test, r => ruleOf(Mask.mask(r.text).masked)), 0);
    $("#score-msg").hidden = true;
  });

  $("#btn-score-ai").addEventListener("click", async () => {
    const btn = $("#btn-score-ai");
    btn.disabled = true;
    const masked = S.test.map(r => Mask.mask(r.text).masked);
    const results = [];
    let usedModel = "", failReason = "";
    for (let i = 0; i < masked.length; i += BATCH) {
      btn.textContent = `AI 채점 중… ${i + Math.min(BATCH, masked.length - i)}/${masked.length}`;
      let r = await askAI(masked.slice(i, i + BATCH));
      if (!r.results && r.timeout) r = await askAI(masked.slice(i, i + BATCH));
      if (r.results) { usedModel = usedModelName(r); results.push(...r.results); }
      else { failReason = r.reason || ""; results.push(...masked.slice(i, i + BATCH).map(() => null)); }
    }
    const blank = results.filter(x => !x).length;
    if (blank === masked.length) {
      $("#score-msg").hidden = false;
      $("#score-msg").textContent = `AI로 채점하지 못했습니다 — ${failReason}`;
      btn.disabled = false; btn.textContent = "AI로 채점";
      return;
    }
    // 답을 못 받은 문장은 «오답»으로 센다 — 빼고 세면 점수가 부풀려진다
    const miss = { category: "-", urgency: "-" };
    S.aiResults = results;
    showScore("ai", Rules.score(S.test, (r, i) => results[i] || miss), blank);
    $("#th-ai").textContent = "AI · " + usedModel;
    $("#score-msg").hidden = !blank;
    if (blank) $("#score-msg").textContent = `AI가 답하지 않은 문장 ${blank}건은 오답으로 셌습니다. (${failReason})`;
    const rows = S.test.map((r, i) => ({ id: r.id, text: r.text, 정답: r, AI: S.aiResults[i], 모델: usedModel }));
    $("#btn-download").href = "data:application/json;charset=utf-8," + encodeURIComponent(JSON.stringify(rows, null, 1));
    $("#btn-download").hidden = false;
    btn.disabled = false; btn.textContent = "AI로 채점";
  });

  // ── 기준 ───────────────────────────────────────────
  function renderCriteria() {
    const c = S.criteria;
    $("#owner").textContent = c.owner + " (기준 version " + c.version + ")";
    $("#crit-cats").innerHTML = c.categories.map(x => `<tr><td>${esc(x.name)}</td><td>${esc(x.definition)}</td></tr>`).join("");
    $("#crit-priority").textContent = c.priority.join(" → ") + " 순서로 먼저 봅니다.";
    $("#crit-priority-reason").textContent = c.priority_reason;
    $("#crit-urg").textContent = c.urgency.guide;
    const rows = [];
    for (const grp of ["category", "urgency"]) for (const [name, v] of Object.entries(S.kw[grp])) {
      const ex = v.examples.map(e => `«${esc(e.word)}» ← ${e.from} ${esc(e.text)}`).join(" / ");
      rows.push(`<li><b>${esc(name)}</b> ${v.words.map(esc).join(" · ")}<br><span class="muted">예: ${ex}</span></li>`);
    }
    $("#kw-list").innerHTML = rows.join("");
  }

  initModel();
  load();
})();
