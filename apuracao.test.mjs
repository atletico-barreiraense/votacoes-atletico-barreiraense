// Testes das regras de apuração. Rode com:  npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import {tally, finalistsFrom, irv, propResult, winnersOf, resText, all, zeroTot, rankKey, fromTot, toTot} from './apuracao.js';

const cand = (n, sigla = '') => ({n, name: 'C' + n, sigla, party: '', vice: '', photo: null});
const cfg = (extra) => Object.assign({question: 'Teste', expected: 15, status: 'closed', round: 1, seats: 1, votes: 1}, extra);
const urna = (choices, round = 1) => ({
  ballots: choices.map((c) => (Array.isArray(c) ? {round, ranks: c} : {round, choice: c})),
  vdocs: choices.map((_, i) => ({id: 'v' + i, data: {['r' + round]: true}})),
});
const apura = (c, choices, round = 1) => {const u = urna(choices, round); return tally(c, round, u.ballots, u.vdocs);};

test('cargo único: mais de 50% dos válidos vence no 1º turno', () => {
  const c = cfg({cands: [cand('01'), cand('18'), cand('23')]});
  const t = apura(c, [0, 0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 2, -2]); // 8, 5, 1 e um nulo
  assert.equal(t.base, 14);
  assert.deepEqual(winnersOf(c, t), [0]);
});

test('cargo único: exatamente 50% vai para o 2º turno com os dois primeiros', () => {
  const c = cfg({cands: [cand('01'), cand('18'), cand('23')]});
  const t = apura(c, [0, 0, 0, 0, 0, 0, 0, 1, 1, 1, 1, 1, 1, 2]); // 7 de 14
  assert.deepEqual(winnersOf(c, t), []);
  assert.deepEqual(finalistsFrom(t).sort(), [0, 1]);
  assert.match(resText(c, t, all(c)), /2º turno/);
});

test('brancos contam na base quando a opção está marcada', () => {
  const c = cfg({cands: [cand('11'), cand('22')], blankCounts: true});
  const t = apura(c, [0, 0, 0, 1, -1, -1]); // 3 de 6 = 50%, não vence
  assert.equal(t.base, 6);
  assert.deepEqual(winnersOf(c, t), []);
});

test('empate pelo 2º lugar leva todos os empatados ao 2º turno', () => {
  const c = cfg({cands: [cand('11'), cand('22'), cand('33')]});
  const t = apura(c, [0, 0, 0, 1, 1, 2, 2]);
  assert.deepEqual(finalistsFrom(t).sort(), [0, 1, 2]);
});

test('várias vagas: os mais votados, e o sorteio decide o empate da última vaga', () => {
  const c = cfg({seats: 2, cands: [cand('11'), cand('22'), cand('33')]});
  const t = apura(c, [0, 0, 0, 1, 2]);
  assert.deepEqual(winnersOf(c, t), [0]);
  c.draws = {last: {winners: [2], order: [2, 1], pool: [1, 2], at: 1}};
  assert.deepEqual(winnersOf(c, t), [0, 2]);
});

test('senadores: dois votos por eleitor não acusam fraude na conferência', () => {
  const c = cfg({seats: 2, votes: 2, expected: 2, cands: [cand('11'), cand('22'), cand('33')]});
  const u = {ballots: [0, 1, 0, 2].map((ch) => ({round: 1, choice: ch})), vdocs: [{id: 'a', data: {r1: true}}, {id: 'b', data: {r1: true}}]};
  const t = tally(c, 1, u.ballots, u.vdocs);
  assert.equal(t.invalid, false);
  assert.deepEqual(winnersOf(c, t), [0]);
});

test('conferência: mais votos que votantes invalida o turno', () => {
  const c = cfg({cands: [cand('11'), cand('22')]});
  const t = tally(c, 1, [{round: 1, choice: 0}, {round: 1, choice: 0}], [{id: 'a', data: {r1: true}}]);
  assert.equal(t.invalid, true);
  assert.deepEqual(winnersOf(c, t), []);
});

test('proporcional: quociente, legenda e barreira de 10%', () => {
  const c = cfg({mode: 'prop', seats: 3, cands: [cand('0101', 'A'), cand('0102', 'A'), cand('0103', 'A'), cand('1801', 'B'), cand('1802', 'B'), cand('2301', 'C')]});
  const t = {counts: [60, 4, 2, 50, 5, 20], pv: [10, 0, 0]};
  const R = propResult(c, t);
  assert.equal(R.qe, 50);
  assert.deepEqual(R.rows.map((r) => r.seats), [1, 2, 0]); // A só tem 1 candidato com 5+ votos
});

test('proporcional: voto de legenda conta para o partido', () => {
  const c = cfg({mode: 'prop', seats: 2, cands: [cand('0101', 'A'), cand('0102', 'A'), cand('1801', 'B')]});
  const t = apura(c, [0, 1, 100, 100, 2]); // 100 = legenda do partido A
  assert.deepEqual(t.pv, [2, 0]);
  assert.deepEqual(winnersOf(c, t).sort(), [0, 1]);
});

test('ranqueada: os votos do eliminado passam para a próxima opção', () => {
  const c = cfg({mode: 'rank', cands: [cand('11'), cand('22'), cand('33')]});
  const t = apura(c, [[0, 1, 2], [0, 1, 2], [1, 2, 0], [2, 1, 0], [1, 0]]);
  const R = irv(c, t);
  assert.equal(R.rounds.length, 2);
  assert.equal(R.winner, 1);
});

test('ranqueada: empate final sem sorteio não elege ninguém', () => {
  const c = cfg({mode: 'rank', cands: [cand('11'), cand('22'), cand('33')]});
  const t = apura(c, [[0], [1]]);
  assert.equal(irv(c, t).winner, null);
  assert.deepEqual(winnersOf(c, t), []);
});

test('conferência usa o resumo (votantes do turno) quando informado', () => {
  const c = cfg({cands: [cand('11'), cand('22')], expected: 15});
  const ballots = [{round: 1, choice: 0, seq: 1}, {round: 1, choice: 1, seq: 2}];
  // eleitor comum só enxerga o próprio registro, mas o resumo diz que 2 votaram
  const t = tally(c, 1, ballots, [{id: 'eu', data: {r1: true}}], 2);
  assert.equal(t.voters, 2);
  assert.equal(t.invalid, false);
  // resumo dizendo 1 votante para 2 cédulas acusa problema
  assert.equal(tally(c, 1, ballots, [], 1).invalid, true);
});


test('cédula adulterada conta como nulo e não anula a votação dos outros', () => {
  const c = cfg({cands: [cand('11'), cand('22')]});
  const t = apura(c, [0, 0, 0, 1, 150, 7, 100]);
  assert.equal(t.invalid, false);
  assert.equal(t.nu, 3);
  assert.deepEqual(winnersOf(c, t), [0]);
});

test('dois votos no mesmo candidato pela mesma pessoa: o segundo vira nulo', () => {
  const c = cfg({seats: 2, votes: 2, cands: [cand('11'), cand('22'), cand('33')]});
  const ballots = [2, 2, 0, 1, 0, 1, -1, -1].map((choice, i) => ({round: 1, choice, seq: i + 1}));
  const t = tally(c, 1, ballots, [], 4);
  assert.deepEqual(t.counts, [2, 2, 1]);
  assert.equal(t.nu, 1);
  assert.equal(t.bl, 2);
  assert.equal(t.invalid, false);
});

test('voto secreto: totais nascem zerados só com as opções válidas', () => {
  const c = cfg({cands: [cand('11'), cand('22'), cand('33')]});
  assert.deepEqual(zeroTot(c, 1), {c0: 0, c1: 0, c2: 0, b: 0, n: 0});
  assert.deepEqual(zeroTot(c, 2, [0, 2]), {c0: 0, c2: 0, b: 0, n: 0});
  assert.deepEqual(zeroTot({...c, mode: 'rank'}, 1), {});
  assert.equal(rankKey([2, 0, 2, -1]), '2_0');
  assert.equal(rankKey([-1, -2]), 'b');
});

test('voto secreto: apurar pelos totais dá o mesmo resultado das cédulas', () => {
  const tres = [cand('11'), cand('22'), cand('33')];
  const casos = [
    [cfg({cands: tres}), [0, 0, 1, 2, -1, -2, 150]],
    [cfg({mode: 'prop', seats: 2, cands: [cand('0101', 'A'), cand('0102', 'A'), cand('1801', 'B')]}), [0, 1, 100, 100, 2, -1]],
    [cfg({mode: 'rank', cands: tres}), [[0, 1, 2], [0, 1], [1, 2, 0], [2, 1, 0], [1, 0], [-1, -1]]],
  ];
  for (const [c, votos] of casos) {
    const u = urna(votos), a = tally(c, 1, u.ballots, u.vdocs), t = toTot(c, 1, u.ballots);
    const b = tally(c, 1, fromTot(c, 1, t), u.vdocs);
    assert.deepEqual([b.counts, b.pv, b.total, b.bl + b.nu, b.invalid], [a.counts, a.pv, a.total, a.bl + a.nu, a.invalid]);
    assert.deepEqual(winnersOf(c, b), winnersOf(c, a));
  }
});
