(function () {
  'use strict';

  const C = window.MjCalc;
  const STORE_KEY = 'mj-condition-calc-v1';
  const SEATS = ['起家（東）', '南家', '西家', '北家'];

  const PRESETS = [
    { id: 'p25-30-10-30', name: '25000点持ち30000点返し / ウマ10-30', start: 25000, ret: 30000, uma: [30, 10, -10, -30] },
    { id: 'p25-30-10-20', name: '25000点持ち30000点返し / ウマ10-20', start: 25000, ret: 30000, uma: [20, 10, -10, -20] },
    { id: 'p25-30-5-10', name: '25000点持ち30000点返し / ウマ5-10', start: 25000, ret: 30000, uma: [10, 5, -5, -10] },
    { id: 'p25-30-20-30', name: '25000点持ち30000点返し / ウマ20-30', start: 25000, ret: 30000, uma: [30, 20, -20, -30] },
    { id: 'p30-30-5-15', name: '30000点持ち30000点返し / ウマ5-15', start: 30000, ret: 30000, uma: [15, 5, -5, -15] },
    { id: 'p25-25-10-30', name: '25000点持ち25000点返し / ウマ10-30（オカなし）', start: 25000, ret: 25000, uma: [30, 10, -10, -30] },
  ];

  function defaultState() {
    return {
      rule: {
        preset: PRESETS[0].id, startPts: 25000, returnPts: 30000, uma: [30, 10, -10, -30],
        rounding: 'none', roundTarget: 'raw', zeroSum: true, tieRank: 'seat', totalTie: 'ng',
        kiriageMangan: false, doubleYakuman: false, ryukyokuKyotaku: 'top',
      },
      players: [
        { name: 'Aさん', carry: 45.2, score: 32100 },
        { name: 'Bさん', carry: 30.8, score: 27400 },
        { name: 'Cさん', carry: -20.5, score: 22500 },
        { name: 'Dさん', carry: -55.5, score: 17000 },
      ],
      outside: [],
      oya: 3, honba: 0, kyotaku: 1,
      self: 1,
      target: { type: 'rank', n: 1, who: 'p0', border: 0 },
      mode: 'alllast',
      pgOnlyPossible: true,
    };
  }

  function loadState() {
    const def = defaultState();
    try {
      const saved = JSON.parse(localStorage.getItem(STORE_KEY));
      if (!saved) return def;
      return {
        ...def, ...saved,
        rule: { ...def.rule, ...saved.rule },
        target: { ...def.target, ...saved.target },
        players: Array.isArray(saved.players) && saved.players.length === 4 ? saved.players : def.players,
        outside: Array.isArray(saved.outside) ? saved.outside : [],
      };
    } catch (e) {
      return def;
    }
  }

  let state = loadState();
  const save = () => { try { localStorage.setItem(STORE_KEY, JSON.stringify(state)); } catch (e) { /* 保存できなくても計算は続ける */ } };

  // ------------------------------------------------------------ helpers

  const $ = (sel) => document.querySelector(sel);
  const esc = (s) => String(s).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const fmtScore = (v) => Number(v).toLocaleString('ja-JP');
  function fmtPt(x) {
    const v = Math.abs(x) < 1e-9 ? 0 : x;
    const s = Math.abs(v * 10 - Math.round(v * 10)) < 1e-6 ? v.toFixed(1) : v.toFixed(2);
    return v > 0 ? '+' + s : s;
  }
  const num = (v) => (Number.isFinite(Number(v)) ? Number(v) : 0);

  function getPath(obj, path) {
    return path.split('.').reduce((o, k) => (o == null ? undefined : o[k]), obj);
  }
  function setPath(obj, path, value) {
    const keys = path.split('.');
    const last = keys.pop();
    const target = keys.reduce((o, k) => o[k], obj);
    target[last] = value;
  }
  function readValue(el) {
    if (el.type === 'checkbox') return el.checked;
    if (el.type === 'number' || el.dataset.type === 'num') {
      const v = parseFloat(el.value);
      return Number.isFinite(v) ? v : 0;
    }
    return el.value;
  }

  function participantName(id) {
    if (id === 'border') return 'ボーダー';
    const k = Number(id.slice(1));
    if (id[0] === 'p') return state.players[k] ? state.players[k].name || SEATS[k] : '?';
    return state.outside[k] ? state.outside[k].name || `卓外${k + 1}` : '?';
  }
  const pName = (i) => participantName('p' + i);

  function detectPreset() {
    const r = state.rule;
    const p = PRESETS.find((x) => x.start === r.startPts && x.ret === r.returnPts && x.uma.every((u, i) => u === r.uma[i]));
    return p ? p.id : 'custom';
  }

  // ------------------------------------------------------------ form

  function renderPlayerRows() {
    $('#playerRows').innerHTML = state.players.map((_, i) => `
      <tr>
        <td>${SEATS[i]}</td>
        <td><input type="text" data-bind="players.${i}.name" data-refresh="names"></td>
        <td><input type="number" step="0.1" data-bind="players.${i}.carry"></td>
        <td><input type="number" step="100" data-bind="players.${i}.score"></td>
      </tr>`).join('');
  }

  function renderOutsideRows() {
    $('#outsideRows').innerHTML = state.outside.length === 0
      ? '<tr><td colspan="3" class="muted">なし</td></tr>'
      : state.outside.map((_, k) => `
      <tr>
        <td><input type="text" data-bind="outside.${k}.name" data-refresh="names"></td>
        <td><input type="number" step="0.1" data-bind="outside.${k}.points"></td>
        <td><button type="button" class="del" data-remove="${k}" title="削除">✕</button></td>
      </tr>`).join('');
  }

  function fillSelect(sel, options, value) {
    sel.innerHTML = options.map(([v, label]) => `<option value="${esc(v)}">${esc(label)}</option>`).join('');
    sel.value = String(value);
  }

  function refreshSelects() {
    const players = state.players.map((_, i) => [i, pName(i)]);
    fillSelect($('#preset'), PRESETS.map((p) => [p.id, p.name]).concat([['custom', 'カスタム']]), state.rule.preset);
    fillSelect($('#selfSelect'), players, state.self);
    fillSelect($('#oyaSelect'), players.map(([i, n]) => [i, `${n}（${SEATS[i]}）`]), state.oya);

    const total = 4 + state.outside.length;
    if (state.target.n > total) state.target.n = total;
    fillSelect($('#targetRank'), Array.from({ length: total }, (_, k) => [k + 1, `${k + 1}位以内`]), state.target.n);

    const who = state.players.map((_, i) => ['p' + i, pName(i)]).filter(([id]) => id !== 'p' + state.self)
      .concat(state.outside.map((_, k) => ['o' + k, participantName('o' + k) + '（卓外）']));
    if (!who.some(([id]) => id === state.target.who)) state.target.who = who[0][0];
    fillSelect($('#targetWho'), who, state.target.who);
  }

  function syncInputs() {
    document.querySelectorAll('[data-bind]').forEach((el) => {
      if (el.tagName === 'SELECT' && el.options.length === 0) return;
      const v = getPath(state, el.dataset.bind);
      if (el.type === 'checkbox') el.checked = !!v;
      else el.value = v == null ? '' : v;
    });
  }

  function syncVisibility() {
    document.querySelectorAll('[data-show]').forEach((el) => { el.hidden = el.dataset.show !== state.target.type; });
    document.querySelectorAll('[data-show-mode]').forEach((el) => { el.hidden = el.dataset.showMode !== state.mode; });
    document.querySelectorAll('.tabs button').forEach((b) => b.classList.toggle('active', b.dataset.mode === state.mode));
    const oka = (state.rule.returnPts - state.rule.startPts) * 4 / 1000;
    $('#okaView').textContent = `${fmtPt(oka)} pt`;
  }

  function renderForm() {
    renderPlayerRows();
    renderOutsideRows();
    refreshSelects();
    syncInputs();
    syncVisibility();
  }

  // ------------------------------------------------------------ results

  function targetText() {
    const t = state.target;
    const tieOk = state.rule.totalTie === 'ok';
    if (t.type === 'rank') return `総合${t.n}位以内`;
    if (t.type === 'beat') return `総合で${participantName(t.who)}より上`;
    return `総合 ${fmtPt(num(t.border))}pt ${tieOk ? '以上' : '超'}`;
  }

  function calcInput() {
    return {
      rule: state.rule,
      carry: state.players.map((p) => num(p.carry)),
      scores: state.players.map((p) => num(p.score)),
      oya: state.oya, honba: num(state.honba), kyotaku: num(state.kyotaku),
      self: state.self, outside: state.outside, target: state.target,
    };
  }

  function standingsTable(ev) {
    const rows = state.players.map((p, i) => `
      <tr class="${i === state.self ? 'self' : ''}">
        <td>${esc(pName(i))}</td>
        <td class="num">${fmtScore(ev.scores[i])}</td>
        <td class="num">${ev.game.rank[i]}着</td>
        <td class="num">${fmtPt(ev.game.pts[i])}</td>
        <td class="num">${fmtPt(num(p.carry))}</td>
        <td class="num"><b>${fmtPt(ev.totals[i])}</b></td>
        <td class="num">${ev.displayRanks[i]}位</td>
      </tr>`).join('');
    const out = state.outside.map((o, k) => `
      <tr>
        <td>${esc(participantName('o' + k))} <span class="muted">卓外</span></td>
        <td class="num">−</td><td class="num">−</td><td class="num">−</td><td class="num">−</td>
        <td class="num"><b>${fmtPt(num(o.points))}</b></td>
        <td class="num">${ev.displayRanks[4 + k]}位</td>
      </tr>`).join('');
    return `<div class="table-wrap"><table>
      <thead><tr><th>名前</th><th class="num">持ち点</th><th class="num">着順</th><th class="num">試合pt</th><th class="num">引継ぎ</th><th class="num">総合pt</th><th class="num">総合順位</th></tr></thead>
      <tbody>${rows}${out}</tbody></table></div>`;
  }

  function handsText(group) {
    const list = group.hands;
    const shown = list.slice(0, 3).join(' / ');
    return list.length > 3 ? `${shown} など` : shown;
  }

  function condRow(label, res, scores) {
    const self = state.self;
    const gain = res.result.scores[self] - scores[self];
    let main;
    if (res.status === 'any') {
      main = `<span class="ok">どのアガリでも達成</span><div class="muted">最低打点 ${res.minGroup.key}（${handsText(res.minGroup)}）</div>`;
    } else if (res.status === 'need') {
      main = `<span class="need">${res.group.key}</span> 以上<div class="muted">${handsText(res.group)}　→ 収支 +${fmtScore(gain)}</div>`;
    } else {
      main = `<span class="ng">不可</span><div class="muted">${res.group.key}（${res.group.hands[0]}）でも届かない</div>`;
    }
    return `<tr><td>${label}</td><td>${main}
      <details><summary>${res.status === 'impossible' ? '最高打点' : '必要打点'}でアガった場合の順位表</summary>${standingsTable(res.result)}</details></td></tr>`;
  }

  // 達成できる打点を連続した範囲にまとめる
  function okRanges(groups) {
    const ranges = [];
    let start = -1;
    groups.forEach((g, k) => {
      if (g.ok && start < 0) start = k;
      if (start >= 0 && (!g.ok || k === groups.length - 1)) {
        ranges.push([start, g.ok ? k : k - 1]);
        start = -1;
      }
    });
    const last = groups.length - 1;
    if (ranges.length === 0) return '<span class="ng">どの打点でも未達</span>';
    if (ranges.length === 1 && ranges[0][0] === 0 && ranges[0][1] === last) return '<span class="ok">どの打点でも達成</span>';
    return ranges.map(([a, b]) => {
      const ka = groups[a].group.key, kb = groups[b].group.key;
      if (a === b) return `<b>${ka}</b> のみ`;
      if (a === 0) return `<b>${kb}</b> 以下`;
      if (b === last) return `<b>${ka}</b> 以上`;
      return `<b>${ka}〜${kb}</b>`;
    }).join('、') + ' で達成';
  }

  function renderOtherAgari(others) {
    const self = state.self;
    let h = `<section class="card"><h2>他家がアガった場合</h2>
      <p class="hint">他家のツモ・他家同士の出アガリ（横移動）・自分の放銃で終局したとき、${esc(pName(self))}が目標を達成できる打点の範囲です。積み棒・供託は込みで判定しています。</p>
      <div class="table-wrap"><table class="cond-table"><thead><tr><th>アガリ</th><th>達成できる打点</th></tr></thead><tbody>`;
    for (const o of others) {
      const wn = esc(pName(o.winner));
      h += `<tr><th colspan="2">${wn}のアガリ${o.winnerIsOya ? ' <span class="muted">（親：連荘の可能性）</span>' : ''}</th></tr>`;
      for (const c of o.cases) {
        const label = c.kind === 'tsumo' ? `${wn} ツモ`
          : c.kind === 'yoko' ? `${wn} ← ${esc(pName(c.loser))}（横移動）`
          : `${wn} ← ${esc(pName(self))}（放銃）`;
        const chips = c.groups.map((g) => `<span class="chip ${g.ok ? 'on' : 'off'}" title="${esc(g.group.hands.slice(0, 3).join(' / '))}">${g.group.key}</span>`).join('');
        h += `<tr><td>${label}</td><td>${okRanges(c.groups)}<details><summary>打点ごとの内訳</summary><div class="chips">${chips}</div></details></td></tr>`;
      }
    }
    h += '</tbody></table></div></section>';
    return h;
  }

  function renderAllLast() {
    const input = calcInput();
    const r = C.allLast(input);
    const self = state.self;
    let h = '';

    const expected = state.rule.startPts * 4;
    if (r.scoreSum !== expected) {
      h += `<div class="banner warn">持ち点合計＋供託が ${fmtScore(r.scoreSum)} 点です（配給原点×4 = ${fmtScore(expected)} 点と一致しません）。入力を確認してください。</div>`;
    }

    h += `<section class="card"><h2>${esc(pName(self))}：${esc(targetText())}の条件</h2>`;
    h += r.current.ok
      ? '<div class="banner ok">現在の持ち点のまま終局すれば達成</div>'
      : '<div class="banner ng">現在の持ち点のまま終局すると未達</div>';

    const selfIsOya = self === state.oya;
    h += `<p class="muted">${selfIsOya ? '親' : '子'}・${num(state.honba)}本場・供託${num(state.kyotaku)}本（積み棒と供託は収支に含めて判定）</p>`;
    h += '<div class="table-wrap"><table class="cond-table"><thead><tr><th>アガリ方</th><th>必要な打点</th></tr></thead><tbody>';
    h += condRow('ツモ', r.tsumo, input.scores);
    for (const ron of r.rons) {
      const direct = state.target.type === 'beat' && state.target.who === 'p' + ron.from;
      h += condRow(`${esc(pName(ron.from))}から出アガリ${direct ? '<div class="muted">（直撃）</div>' : ''}`, ron, input.scores);
    }
    h += '</tbody></table></div>';

    // 流局
    const selfT = r.ryukyoku.filter((x) => x.tenpai[self]);
    const selfN = r.ryukyoku.filter((x) => !x.tenpai[self]);
    const count = (list) => `${list.filter((x) => x.ok).length}/${list.length}`;
    h += `<h3>流局した場合</h3>
      <p>自分テンパイ: <b>${count(selfT)}</b> パターンで達成　／　自分ノーテン: <b>${count(selfN)}</b> パターンで達成</p>
      <details><summary class="muted">テンパイ者ごとの内訳</summary><div class="table-wrap"><table>
      <thead><tr><th>テンパイ者</th><th class="num">自分の持ち点</th><th class="num">自分の総合pt</th><th>判定</th></tr></thead><tbody>`;
    for (const x of r.ryukyoku) {
      const names = x.tenpai.map((t, i) => (t ? pName(i) : null)).filter(Boolean);
      const who = names.length === 0 ? '全員ノーテン' : names.length === 4 ? '全員テンパイ' : names.map(esc).join('・');
      h += `<tr><td>${who}${x.oyaTenpai ? ' <span class="muted">（親テンパイ：連荘の可能性）</span>' : ''}</td>
        <td class="num">${fmtScore(x.scores[self])}</td><td class="num">${fmtPt(x.totals[self])}</td>
        <td>${x.ok ? '<span class="ok">達成</span>' : '<span class="ng">未達</span>'}</td></tr>`;
    }
    h += '</tbody></table></div></details></section>';

    h += renderOtherAgari(r.others);
    h += `<section class="card"><h2>現在の持ち点で終局した場合</h2>${standingsTable(r.current)}</section>`;
    h += `<p class="muted">${selfIsOya ? '親のアガリは連荘となるルールではゲームが続きます。' : ''}</p>`;
    return h;
  }

  function matrixCell(c, pairName) {
    if (c.kind === 'none') return '<td class="none">—</td>';
    if (c.kind === 'free') return '<td class="free">◎</td>';
    if (c.kind === 'impossible') return '<td class="impossible">×</td>';
    if (c.kind === 'need') return `<td>${fmtScore(c.d)}点差以上</td>`;
    if (c.d === 0) return '<td>同点のみ</td>';
    return `<td>${esc(pairName)}との差<br>${fmtScore(c.d)}点以内</td>`;
  }

  function consText(c) {
    if (c.id) return `素点 ${fmtScore(c.s)}点以上（${esc(participantName(c.id))}）`;
    const qn = esc(pName(c.q));
    if (c.d > 0) return `${qn}に${fmtScore(c.d)}点差以上`;
    if (c.d === 0) return `${qn}と同点以上`;
    return `${qn}との差 ${fmtScore(-c.d)}点以内`;
  }

  function renderPatterns(patterns) {
    const self = state.self;
    const only = state.pgOnlyPossible !== false;
    let h = `<h3>着順パターン別の条件（全${patterns.length}通り）</h3>
      <p class="hint">最終戦の着順の並びごとに、達成できるかと必要な素点の条件をまとめています。条件が複数ある場合は同時に満たす必要があります。「または」はどちらか一方でよいことを表します。</p>`;

    // 自分の着順ごとの集計
    h += '<div class="table-wrap"><table><thead><tr><th>自分の着順</th><th class="num">無条件</th><th class="num">条件付き</th><th class="num">不可</th></tr></thead><tbody>';
    for (let k = 1; k <= 4; k++) {
      const list = patterns.filter((p) => p.selfRank === k);
      const cnt = (s) => list.filter((p) => p.status === s).length;
      h += `<tr><td>${k}着</td><td class="num">${cnt('free')}</td><td class="num">${cnt('cond')}</td><td class="num">${cnt('ng')}</td></tr>`;
    }
    h += '</tbody></table></div>';

    h += `<label class="check-inline"><input type="checkbox" data-bind="pgOnlyPossible" ${only ? 'checked' : ''}>達成できる並びだけ表示</label>`;
    h += '<div class="table-wrap"><table class="patterns"><thead><tr><th>1着</th><th>2着</th><th>3着</th><th>4着</th><th>判定</th><th>必要な条件</th></tr></thead><tbody>';
    let shown = 0;
    for (const p of patterns) {
      if (only && p.status === 'ng') continue;
      shown++;
      const names = p.order.map((i) => (i === self ? `<b>${esc(pName(i))}</b>` : esc(pName(i))));
      const verdict = p.status === 'free' ? '<span class="ok">無条件</span>'
        : p.status === 'cond' ? '<span class="cond">条件付き</span>' : '<span class="ng">不可</span>';
      const cond = p.status === 'cond'
        ? p.options.map((o) => o.map(consText).join('、')).join('<br><span class="muted">または</span> ')
        : '';
      h += `<tr class="st-${p.status}">${names.map((x) => `<td>${x}</td>`).join('')}<td>${verdict}</td><td class="cond-text">${cond}</td></tr>`;
    }
    if (shown === 0) h += '<tr><td colspan="6" class="ng">達成できる並びはありません</td></tr>';
    h += '</tbody></table></div>';
    if (state.rule.rounding !== 'none') h += '<p class="hint">端数処理ありのため、相手との点差は目安です。</p>';
    return h;
  }

  function renderPreGame() {
    const input = calcInput();
    const r = C.preGame(input);
    const self = state.self;
    const me = esc(pName(self));
    let h = '';

    h += `<section class="card"><h2>${me}：${esc(targetText())}のための着順条件</h2>
      <p class="hint">最終戦の着順の組み合わせごとに、最終戦の素点（持ち点）で必要な差を表示します。◎は無条件、×は不可能。${state.rule.rounding !== 'none' ? '端数処理ありのため、相手との素点差は端数処理なしの目安です。' : ''}</p>`;
    if (state.target.type === 'rank') {
      const others = 3 + state.outside.length;
      const mustBeat = others - (state.target.n - 1);
      h += `<p>${state.target.n}位以内に入るには、自分以外の ${others} 人のうち <b>${mustBeat} 人以上</b> を上回る必要があります。</p>`;
    }

    h += renderPatterns(C.preGamePatterns(input, r));
    h += `<h3>相手ごとの詳細</h3><p class="hint">自分と相手1人だけを比べた表です。上のパターン表は、これらを同じ着順の並びで組み合わせたものです。</p>`;

    for (const pair of r.pairs) {
      const qn = pName(pair.q);
      const highlight = state.target.type === 'beat' && state.target.who === 'p' + pair.q;
      h += `<h3>対 ${esc(qn)}${highlight ? '（目標の相手）' : ''}　<span class="muted">引継ぎ差 ${fmtPt(num(state.players[self].carry) - num(state.players[pair.q].carry))}pt</span></h3>
        <div class="table-wrap"><table class="matrix"><thead><tr><th class="rowhead">${me} ＼ ${esc(qn)}</th>
        ${[1, 2, 3, 4].map((j) => `<th>${j}着</th>`).join('')}</tr></thead><tbody>`;
      pair.cells.forEach((row, i) => {
        h += `<tr><th class="rowhead">${i + 1}着</th>${row.map((c) => matrixCell(c, qn)).join('')}</tr>`;
      });
      h += '</tbody></table></div>';
    }

    if (r.fixed.length > 0) {
      h += `<h3>ポイント確定の相手（卓外・ボーダー）</h3><p class="hint">${me}の最終戦の着順ごとに必要な素点。</p>
        <div class="table-wrap"><table class="matrix"><thead><tr><th class="rowhead">相手（pt）</th>
        ${[1, 2, 3, 4].map((i) => `<th>${i}着</th>`).join('')}</tr></thead><tbody>`;
      for (const f of r.fixed) {
        h += `<tr><th class="rowhead">${esc(f.id === 'border' ? 'ボーダー' : participantName(f.id))}（${fmtPt(f.total)}）</th>` +
          f.cells.map((c) => (c.kind === 'need' ? `<td>${fmtScore(c.s)}点以上</td>` : matrixCell(c, ''))).join('') + '</tr>';
      }
      h += '</tbody></table></div>';
    }
    h += '</section>';

    h += `<section class="card"><h2>現在の総合順位（引継ぎpt）</h2><div class="table-wrap"><table>
      <thead><tr><th>名前</th><th class="num">引継ぎpt</th><th class="num">順位</th></tr></thead><tbody>`;
    r.standings.forEach((s, k) => {
      h += `<tr class="${s.id === 'p' + self ? 'self' : ''}"><td>${esc(participantName(s.id))}${s.id[0] === 'o' ? ' <span class="muted">卓外</span>' : ''}</td>
        <td class="num">${fmtPt(s.total)}</td><td class="num">${r.displayRanks[k]}位</td></tr>`;
    });
    h += '</tbody></table></div>';
    const bp = r.byPos.map((b, i) => `${i + 1}着 ${fmtPt(b)}`).join('　');
    h += `<p class="muted">順位点（オカ込み）: ${bp}</p></section>`;
    return h;
  }

  function update() {
    syncVisibility();
    let html;
    try {
      html = state.mode === 'pregame' ? renderPreGame() : renderAllLast();
    } catch (e) {
      html = `<div class="banner ng">計算できませんでした: ${esc(e.message)}</div>`;
    }
    $('#results').innerHTML = html;
  }

  // ------------------------------------------------------------ events

  function onEdit(e) {
    const el = e.target;
    const path = el.dataset && el.dataset.bind;
    if (!path) return;
    setPath(state, path, readValue(el));

    if (path === 'rule.preset') {
      const p = PRESETS.find((x) => x.id === state.rule.preset);
      if (p) {
        Object.assign(state.rule, { startPts: p.start, returnPts: p.ret, uma: p.uma.slice() });
        syncInputs();
      }
    } else if (path.startsWith('rule.')) {
      const id = detectPreset();
      if (id !== state.rule.preset) { state.rule.preset = id; $('#preset').value = id; }
    }
    if (el.dataset.refresh === 'names' || path === 'self') refreshSelects();
    save();
    update();
  }

  document.addEventListener('input', onEdit);
  document.addEventListener('change', (e) => { if (e.target.tagName === 'SELECT' || e.target.type === 'checkbox') onEdit(e); });

  document.addEventListener('click', (e) => {
    const t = e.target;
    if (t.dataset.mode) {
      state.mode = t.dataset.mode;
    } else if (t.id === 'addOutside') {
      state.outside.push({ name: `卓外${state.outside.length + 1}`, points: 0 });
      renderForm();
    } else if (t.dataset.remove !== undefined) {
      state.outside.splice(Number(t.dataset.remove), 1);
      renderForm();
    } else return;
    save();
    update();
  });

  renderForm();
  update();
})();
