/* 규칙 분류기 — AI 없이 criteria.json 의 순서와 keywords.json 의 낱말만으로 가른다. 이것이 «기준선»이다. */
(function (root) {
  "use strict";
  const hit = (t, ws) => (ws || []).find(w => t.includes(w)) || null;

  function classify(text, criteria, kw) {
    const t = String(text || "");
    let category = "기타", reasonC = "어느 칸의 낱말도 없어서 «기타»";
    for (const name of criteria.priority) {
      const w = hit(t, kw.category[name] && kw.category[name].words);
      if (w) { category = name; reasonC = `«${w}» 낱말이 있어서 «${name}»`; break; }
    }
    const hi = hit(t, kw.urgency["높음"].words), lo = hit(t, kw.urgency["낮음"].words);
    const urgency = hi ? "높음" : lo ? "낮음" : "보통";
    const reasonU = hi ? `«${hi}»` : lo ? `«${lo}»` : "신호 없음";
    return { category, urgency, reason: `${reasonC} · 긴급도 ${reasonU}`, by: "규칙" };
  }

  /* rows = [{id,text,category,urgency,note}] — 정답과 비교해 채점한다 */
  function score(rows, predict) {
    const right = { category: 0, urgency: 0 };
    let both = 0, secMiss = 0, secTotal = 0;
    const wrong = [];
    rows.forEach((r, i) => {
      const p = predict(r, i);
      const c = p.category === r.category, u = p.urgency === r.urgency;
      if (c) right.category++;
      if (u) right.urgency++;
      if (c && u) both++; else wrong.push({ id: r.id, text: r.text, want: r, got: p, note: r.note });
      if (r.category === "보안") { secTotal++; if (!c) secMiss++; }
    });
    const n = rows.length;
    return { n, right, both, secMiss, secTotal, wrong,
      accuracy: { category: Math.round(right.category / n * 1000) / 10, urgency: Math.round(right.urgency / n * 1000) / 10 } };
  }

  const api = { classify, score };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Rules = api;
})(this);
