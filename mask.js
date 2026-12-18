/* 가림 처리 — AI에 보내기 전에, 브라우저 안에서. 이름 · 전화번호 · 사번을 가린다.
 * 서버에서 가리면 이미 내 컴퓨터를 떠난 뒤라 늦다. 자동 가림은 완벽하지 않다 — 채점 탭 아래에서 시험한다. */
(function (root) {
  "use strict";
  const TITLES = "사원|대리|과장|차장|부장|팀장|님|입니다|드림";
  const PATTERNS = [
    { type: "전화번호", re: /01[016789][- ]?\d{3,4}[- ]?\d{4}/g },
    { type: "사번", re: /사번\s?[:：]?\s?[A-Za-z]?\d{4,8}/g },
    // 직함·«입니다» 앞의 한글 2~5자를 이름으로 본다 («테스트이름 사원» 같은 긴 이름도 잡는다)
    { type: "이름", re: new RegExp(`(?<![가-힣])[가-힣]{2,5}(?=\\s?(?:${TITLES}))`, "g") },
  ];
  function mask(text) {
    let out = String(text || "");
    const found = [];
    for (const p of PATTERNS) {
      out = out.replace(p.re, m => { found.push({ type: p.type, value: m }); return p.type === "사번" ? "사번 [사번]" : `[${p.type}]`; });
    }
    return { masked: out.replace("사번 [사번]", "[사번]"), found };
  }
  const api = { mask };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.Mask = api;
})(this);
