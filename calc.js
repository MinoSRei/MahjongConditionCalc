// 麻雀 条件計算ロジック（UI から独立。ブラウザでは window.MjCalc、Node では module.exports）
(function (global) {
  'use strict';

  const EPS = 1e-6;
  const FU_LIST = [20, 25, 30, 40, 50, 60, 70, 80, 90, 100, 110];
  const ceil100 = (x) => Math.ceil(x / 100) * 100;
  const r3 = (x) => Math.round(x * 1000) / 1000;

  // ---------------------------------------------------------------- 打点

  function limitHands(rule) {
    const list = [
      { base: 2000, label: '満貫' },
      { base: 3000, label: '跳満' },
      { base: 4000, label: '倍満' },
      { base: 6000, label: '三倍満' },
      { base: 8000, label: '役満' },
    ];
    if (rule.doubleYakuman) list.push({ base: 16000, label: 'ダブル役満' });
    return list;
  }

  // 実際に成立しうる翻・符の組み合わせ（満貫未満）と満貫以上
  function handList(rule, isTsumo) {
    const list = [];
    for (let han = 1; han <= 4; han++) {
      for (const fu of FU_LIST) {
        if (fu === 20 && (!isTsumo || han < 2)) continue; // 平和ツモのみ
        if (fu === 25 && han < (isTsumo ? 3 : 2)) continue; // 七対子
        const base = fu * Math.pow(2, han + 2);
        if (base >= 2000) continue;
        if (rule.kiriageMangan && base === 1920) continue;
        list.push({ base, label: `${han}翻${fu}符` });
      }
    }
    return list.concat(limitHands(rule));
  }

  // 支払いが同じものをまとめ、収入の少ない順に並べる
  function payoutGroups(rule, winnerIsOya, isTsumo) {
    const map = new Map();
    for (const h of handList(rule, isTsumo)) {
      let key, pay, total;
      if (!isTsumo) {
        const v = ceil100(h.base * (winnerIsOya ? 6 : 4));
        pay = { ron: v }; key = `${v}`; total = v;
      } else if (winnerIsOya) {
        const v = ceil100(h.base * 2);
        pay = { all: v }; key = `${v}オール`; total = v * 3;
      } else {
        const ko = ceil100(h.base), oya = ceil100(h.base * 2);
        pay = { ko, oya }; key = `${ko}-${oya}`; total = ko * 2 + oya;
      }
      if (!map.has(key)) map.set(key, { key, pay, total, hands: [] });
      map.get(key).hands.push(h.label);
    }
    return [...map.values()].sort((a, b) => a.total - b.total);
  }

  // ---------------------------------------------------------------- 点数移動

  function applyRon(scores, winner, loser, pay, honba, kyotaku) {
    const s = scores.slice();
    s[winner] += pay.ron + 300 * honba + 1000 * kyotaku;
    s[loser] -= pay.ron + 300 * honba;
    return s;
  }

  function applyTsumo(scores, winner, oya, pay, honba, kyotaku) {
    const s = scores.slice();
    for (let i = 0; i < s.length; i++) {
      if (i === winner) continue;
      const p = (winner === oya ? pay.all : (i === oya ? pay.oya : pay.ko)) + 100 * honba;
      s[i] -= p;
      s[winner] += p;
    }
    s[winner] += 1000 * kyotaku;
    return s;
  }

  function seatOrder(scores) {
    return scores.map((_, i) => i).sort((a, b) => scores[b] - scores[a] || a - b);
  }

  function applyRyukyoku(scores, tenpai, rule, kyotaku) {
    const s = scores.slice();
    const n = s.length;
    const nT = tenpai.filter(Boolean).length;
    if (nT > 0 && nT < n) {
      const get = 3000 / nT, pay = 3000 / (n - nT);
      for (let i = 0; i < n; i++) s[i] += tenpai[i] ? get : -pay;
    }
    if (rule.ryukyokuKyotaku === 'top' && kyotaku > 0) s[seatOrder(s)[0]] += 1000 * kyotaku;
    return s;
  }

  // ---------------------------------------------------------------- 試合ポイント

  // 1000点未満の端数処理（絶対値に対して行う）
  function round1000(v, mode) {
    if (mode === 'none') return v;
    const sign = v < 0 ? -1 : 1;
    const a = Math.abs(v);
    const rem = a % 1000;
    let q = a - rem;
    if (mode === 'gosha' && rem >= 600) q += 1000;      // 五捨六入
    else if (mode === 'shisha' && rem >= 500) q += 1000; // 四捨五入
    else if (mode === 'ceil' && rem > 0) q += 1000;      // 切り上げ
    // floor: 切り捨て
    return sign * q;
  }

  function rawPoint(score, rule) {
    if (rule.rounding === 'none') return (score - rule.returnPts) / 1000;
    if (rule.roundTarget === 'diff') return round1000(score - rule.returnPts, rule.rounding) / 1000;
    return (round1000(score, rule.rounding) - rule.returnPts) / 1000;
  }

  function bonusByPosition(rule, n) {
    const oka = (rule.returnPts - rule.startPts) * n / 1000;
    return rule.uma.slice(0, n).map((u, k) => u + (k === 0 ? oka : 0));
  }

  function gameResult(scores, rule) {
    const n = scores.length;
    const order = seatOrder(scores);
    const byPos = bonusByPosition(rule, n);
    const rank = new Array(n), bonus = new Array(n);
    if (rule.tieRank === 'split') {
      let k = 0;
      while (k < n) {
        let e = k;
        while (e + 1 < n && scores[order[e + 1]] === scores[order[k]]) e++;
        let sum = 0;
        for (let m = k; m <= e; m++) sum += byPos[m];
        for (let m = k; m <= e; m++) { rank[order[m]] = k + 1; bonus[order[m]] = sum / (e - k + 1); }
        k = e + 1;
      }
    } else {
      order.forEach((idx, k) => { rank[idx] = k + 1; bonus[idx] = byPos[k]; });
    }
    const raw = scores.map((s) => rawPoint(s, rule));
    const pts = raw.map((r, i) => r + bonus[i]);
    if (rule.zeroSum && rule.rounding !== 'none' && rank.filter((r) => r === 1).length === 1) {
      const top = order[0];
      pts[top] = -pts.reduce((a, v, i) => (i === top ? a : a + v), 0);
    }
    return { order, rank, raw: raw.map(r3), bonus: bonus.map(r3), pts: pts.map(r3) };
  }

  // ---------------------------------------------------------------- 目標判定

  function participants(totals, outside) {
    return totals.map((t, i) => ({ id: 'p' + i, total: t }))
      .concat((outside || []).map((o, k) => ({ id: 'o' + k, total: Number(o.points) || 0 })));
  }

  // 同点は同順位（競技順位）。表示用
  function competitionRanks(list) {
    return list.map((x) => 1 + list.filter((y) => y.total > x.total + EPS).length);
  }

  function evaluate(scores, ctx) {
    const game = gameResult(scores, ctx.rule);
    const totals = ctx.carry.map((c, i) => r3((Number(c) || 0) + game.pts[i]));
    const all = participants(totals, ctx.outside);
    const meId = 'p' + ctx.self;
    const me = totals[ctx.self];
    const tieOk = ctx.rule.totalTie === 'ok';
    let above = 0;
    for (const x of all) {
      if (x.id === meId) continue;
      if (x.total > me + EPS || (!tieOk && Math.abs(x.total - me) <= EPS)) above++;
    }
    const totalRank = above + 1;
    const t = ctx.target;
    const beats = (v) => me > v + EPS || (tieOk && Math.abs(me - v) <= EPS);
    let ok;
    if (t.type === 'rank') ok = totalRank <= t.n;
    else if (t.type === 'beat') {
      const other = all.find((x) => x.id === t.who);
      ok = other ? beats(other.total) : false;
    } else ok = beats(Number(t.border) || 0);
    return { scores, game, totals, all, displayRanks: competitionRanks(all), totalRank, ok };
  }

  function findMin(groups, apply, ctx) {
    for (let k = 0; k < groups.length; k++) {
      const ev = evaluate(apply(groups[k]), ctx);
      if (ev.ok) return { status: k === 0 ? 'any' : 'need', group: groups[k], result: ev, minGroup: groups[0] };
    }
    const last = groups[groups.length - 1];
    return { status: 'impossible', group: last, result: evaluate(apply(last), ctx), minGroup: groups[0] };
  }

  // ---------------------------------------------------------------- オーラス条件

  function allLast(ctx) {
    const { rule, scores, self, oya } = ctx;
    const honba = Number(ctx.honba) || 0, kyotaku = Number(ctx.kyotaku) || 0;
    const n = scores.length;
    const selfIsOya = self === oya;

    const current = evaluate(scores, ctx);

    const tsumoGroups = payoutGroups(rule, selfIsOya, true);
    const tsumo = findMin(tsumoGroups, (g) => applyTsumo(scores, self, oya, g.pay, honba, kyotaku), ctx);

    const ronGroups = payoutGroups(rule, selfIsOya, false);
    const rons = [];
    for (let q = 0; q < n; q++) {
      if (q === self) continue;
      rons.push({ from: q, ...findMin(ronGroups, (g) => applyRon(scores, self, q, g.pay, honba, kyotaku), ctx) });
    }

    const ryukyoku = [];
    for (let mask = 0; mask < (1 << n); mask++) {
      const tenpai = scores.map((_, i) => !!(mask & (1 << i)));
      const ev = evaluate(applyRyukyoku(scores, tenpai, rule, kyotaku), ctx);
      ryukyoku.push({ tenpai, oyaTenpai: tenpai[oya], ...ev });
    }
    ryukyoku.sort((a, b) => (b.tenpai[self] - a.tenpai[self]) ||
      (a.tenpai.filter(Boolean).length - b.tenpai.filter(Boolean).length));

    // 他家のアガリ（ツモ・横移動・自分の放銃）。打点ごとに達成可否を判定（単調ではない）
    const others = [];
    for (let w = 0; w < n; w++) {
      if (w === self) continue;
      const wOya = w === oya;
      const cases = [];
      const tg = payoutGroups(rule, wOya, true);
      cases.push({ kind: 'tsumo', winner: w, groups: tg.map((g) => ({ group: g, ...evaluate(applyTsumo(scores, w, oya, g.pay, honba, kyotaku), ctx) })) });
      const rg = payoutGroups(rule, wOya, false);
      for (let l = 0; l < n; l++) {
        if (l === w) continue;
        cases.push({ kind: l === self ? 'houju' : 'yoko', winner: w, loser: l,
          groups: rg.map((g) => ({ group: g, ...evaluate(applyRon(scores, w, l, g.pay, honba, kyotaku), ctx) })) });
      }
      others.push({ winner: w, winnerIsOya: wOya, cases });
    }

    return { current, tsumo, rons, ryukyoku, others, scoreSum: scores.reduce((a, b) => a + b, 0) + 1000 * kyotaku };
  }

  // ---------------------------------------------------------------- 最終戦前の着順条件

  function preGame(ctx) {
    const { rule, carry, self } = ctx;
    const n = carry.length;
    const byPos = bonusByPosition(rule, n);
    const tieOk = rule.totalTie === 'ok';
    const seatTie = rule.tieRank !== 'split';
    const c = carry.map((v) => Number(v) || 0);

    // 卓内の相手：自分 i 着・相手 j 着のときに必要な素点差 d = 自分 - 相手
    const pairs = [];
    for (let q = 0; q < n; q++) {
      if (q === self) continue;
      const cells = [];
      for (let i = 0; i < n; i++) {
        const row = [];
        for (let j = 0; j < n; j++) {
          if (i === j) { row.push({ kind: 'none' }); continue; }
          const K = (c[q] - c[self]) - (byPos[i] - byPos[j]);
          const Kx = Math.round(K * 1000);
          const dMin = tieOk ? Math.ceil(Kx / 100) * 100 : Math.floor(Kx / 100) * 100 + 100;
          if (i < j) {
            const lowest = seatTie && self < q ? 0 : 100; // 自分が上位のときの最小素点差
            row.push(dMin <= lowest ? { kind: 'free' } : { kind: 'need', d: dMin });
          } else {
            const highest = seatTie && q < self ? 0 : -100; // 自分が下位のときの最大素点差
            row.push(dMin > highest ? { kind: 'impossible' } : { kind: 'within', d: -dMin });
          }
        }
        cells.push(row);
      }
      pairs.push({ q, cells });
    }

    // 固定ポイント（卓外プレイヤー・ボーダー）：自分 i 着のときに必要な素点
    const fixedTargets = (ctx.outside || []).map((o, k) => ({ id: 'o' + k, label: o.name, total: Number(o.points) || 0 }));
    if (ctx.target.type === 'border') fixedTargets.push({ id: 'border', label: 'ボーダー', total: Number(ctx.target.border) || 0 });
    const total = rule.startPts * n;
    const fixed = fixedTargets.map((f) => {
      const cells = [];
      for (let i = 0; i < n; i++) {
        const okAt = (s) => {
          const v = c[self] + rawPoint(s, rule) + byPos[i];
          return v > f.total + EPS || (tieOk && Math.abs(v - f.total) <= EPS);
        };
        const lo = -200000, hi = 300000;
        let need = null;
        for (let s = lo; s <= hi; s += 100) if (okAt(s)) { need = s; break; }
        const lower = i === 0 ? ceil100(total / n) : lo;
        const upper = i === n - 1 ? Math.floor(total / n / 100) * 100 : hi;
        if (need === null || need > upper) cells.push({ kind: 'impossible' });
        else if (need <= lower) cells.push({ kind: 'free' });
        else cells.push({ kind: 'need', s: need });
      }
      return { ...f, cells };
    });

    const standings = participants(c, ctx.outside);
    return { pairs, fixed, byPos, standings, displayRanks: competitionRanks(standings) };
  }

  // ---------------------------------------------------------------- 着順パターン別（24通り）

  function permutations(arr) {
    if (arr.length <= 1) return [arr.slice()];
    const out = [];
    arr.forEach((x, k) => {
      for (const rest of permutations(arr.slice(0, k).concat(arr.slice(k + 1)))) out.push([x].concat(rest));
    });
    return out;
  }

  function combinations(arr, m) {
    if (m === 0) return [[]];
    if (arr.length < m) return [];
    const [head, ...tail] = arr;
    return combinations(tail, m - 1).map((c) => [head].concat(c)).concat(combinations(tail, m));
  }

  // 素点の差の制約 s[a] - s[b] >= w と「自分の素点 >= selfMin」、合計点一定のもとで解があるか
  function jointFeasible(n, self, diffs, selfMin, total) {
    const INF = Infinity;
    const d = Array.from({ length: n }, (_, u) => Array.from({ length: n }, (_, v) => (u === v ? 0 : INF)));
    for (const { a, b, w } of diffs) d[a][b] = Math.min(d[a][b], -w); // s[b] - s[a] <= -w
    for (let k = 0; k < n; k++)
      for (let u = 0; u < n; u++)
        for (let v = 0; v < n; v++)
          if (d[u][k] + d[k][v] < d[u][v]) d[u][v] = d[u][k] + d[k][v];
    for (let u = 0; u < n; u++) if (d[u][u] < 0) return false;
    if (selfMin === -Infinity) return true;
    // x_i = s_i - s_self の各下限は同時に満たせる。合計一定より s_self = (total - Σx) / 4
    let sumLo = 0;
    for (let i = 0; i < n; i++) {
      if (i === self) continue;
      const lo = -d[i][self];
      if (lo === -Infinity) return true;
      sumLo += lo;
    }
    return sumLo <= total - n * selfMin;
  }

  function preGamePatterns(ctx, pg) {
    const { rule, self } = ctx;
    const n = ctx.carry.length;
    const total = rule.startPts * n;
    const seatTie = rule.tieRank !== 'split';
    const pairBy = new Map(pg.pairs.map((p) => [p.q, p]));
    const fixedBy = new Map(pg.fixed.map((f) => [f.id, f]));
    const t = ctx.target;

    let candidates;
    if (t.type === 'beat') candidates = [[t.who]];
    else if (t.type === 'border') candidates = [['border']];
    else {
      const others = [];
      for (let q = 0; q < n; q++) if (q !== self) others.push('p' + q);
      (ctx.outside || []).forEach((_, k) => others.push('o' + k));
      const m = others.length - (t.n - 1);
      candidates = m <= 0 ? [[]] : combinations(others, m);
    }

    const results = [];
    for (const order of permutations([...Array(n).keys()])) {
      const rankOf = [];
      order.forEach((p, k) => { rankOf[p] = k; });
      const i = rankOf[self];
      const base = [];
      for (let k = 0; k + 1 < n; k++) {
        const a = order[k], b = order[k + 1];
        base.push({ a, b, w: seatTie && a < b ? 0 : 100 });
      }
      const options = [];
      for (const subset of candidates) {
        const cons = [];
        const diffs = base.slice();
        let selfMin = -Infinity, bad = false;
        for (const id of subset) {
          if (id[0] === 'p') {
            const q = Number(id.slice(1));
            const c = pairBy.get(q).cells[i][rankOf[q]];
            if (c.kind === 'impossible') { bad = true; break; }
            if (c.kind === 'need' || c.kind === 'within') {
              const w = c.kind === 'need' ? c.d : -c.d;
              cons.push({ key: id, q, d: w });
              diffs.push({ a: self, b: q, w });
            }
          } else {
            const c = fixedBy.get(id).cells[i];
            if (c.kind === 'impossible') { bad = true; break; }
            if (c.kind === 'need') { cons.push({ key: id, id, s: c.s }); selfMin = Math.max(selfMin, c.s); }
          }
        }
        if (bad || !jointFeasible(n, self, diffs, selfMin, total)) continue;
        options.push(cons);
      }
      const status = options.length === 0 ? 'ng' : options.some((o) => o.length === 0) ? 'free' : 'cond';
      // 他の選択肢の条件を包含するもの（より厳しい組み合わせ）は省く
      const keys = options.map((o) => new Set(o.map((c) => c.key)));
      const minimal = options.filter((o, a) => !keys.some((ks, b) => b !== a && ks.size < keys[a].size && [...ks].every((k) => keys[a].has(k))));
      const seen = new Set();
      const uniq = minimal.filter((o) => { const k = o.map((c) => c.key).sort().join(','); if (seen.has(k)) return false; seen.add(k); return true; });
      results.push({ order, selfRank: i + 1, status, options: status === 'cond' ? uniq : [] });
    }
    results.sort((a, b) => a.selfRank - b.selfRank);
    return results;
  }

  const api = { preGamePatterns, payoutGroups, applyRon, applyTsumo, applyRyukyoku, gameResult, rawPoint, round1000, evaluate, allLast, preGame, bonusByPosition };
  if (typeof module !== 'undefined' && module.exports) module.exports = api;
  else global.MjCalc = api;
})(typeof window !== 'undefined' ? window : globalThis);
