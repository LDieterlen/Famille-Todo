import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as d from '../public/dates.js';

// Monday 23 November 2026.
const LUNDI = '2026-11-23';

test('today is the day at home, across the changes of time', () => {
  assert.equal(d.maintenantMaison(new Date('2026-03-28T23:30:00Z')).jour, '2026-03-29');
  assert.deepEqual(d.maintenantMaison(new Date('2026-03-29T01:30:00Z')), { jour: '2026-03-29', heure: '03:30' });
  assert.deepEqual(d.maintenantMaison(new Date('2026-10-24T22:30:00Z')), { jour: '2026-10-25', heure: '00:30' });
  assert.deepEqual(d.maintenantMaison(new Date('2026-10-25T01:30:00Z')), { jour: '2026-10-25', heure: '02:30' });
  // Days are counted whole on either side of a change of time.
  assert.equal(d.ecart('2026-03-28', '2026-03-30'), 2);
  assert.equal(d.ajouterJours('2026-10-24', 1), '2026-10-25');
  assert.equal(d.ajouterJours('2026-10-25', 1), '2026-10-26');
});

test('weeks run from Monday to Sunday; the week-end is Saturday, or today', () => {
  assert.equal(d.dimanche(LUNDI), '2026-11-29');
  assert.equal(d.dimanche('2026-11-29'), '2026-11-29');
  assert.equal(d.lundi('2026-11-29'), LUNDI);
  assert.equal(d.weekend(LUNDI), '2026-11-28');
  assert.equal(d.weekend('2026-11-29'), '2026-11-29');
  assert.equal(d.finDuMois('2028-02-10'), '2028-02-29');
  assert.equal(d.finDuMois('2026-02-10'), '2026-02-28');
});

test('a fixed repetition stays on its days, even when done late, and never piles up', () => {
  const poubelle = { f: 'semaine', n: 1, mode: 'fixe' };
  assert.equal(d.prochaine(poubelle, LUNDI, LUNDI), '2026-11-30');
  // Done on Tuesday: still next Monday. Done two weeks late: the Monday after today.
  assert.equal(d.prochaine(poubelle, LUNDI, '2026-11-24'), '2026-11-30');
  assert.equal(d.prochaine(poubelle, '2026-11-09', LUNDI), '2026-11-30');
  // Done early: the next one after its own day.
  assert.equal(d.prochaine(poubelle, '2026-11-30', LUNDI), '2026-12-07');
  const lundiJeudi = { f: 'semaine', n: 1, jours: [1, 4], mode: 'fixe' };
  assert.equal(d.prochaine(lundiJeudi, LUNDI, LUNDI), '2026-11-26');
  assert.equal(d.prochaine({ f: 'semaine', n: 2, jours: [1], mode: 'fixe' }, LUNDI, LUNDI), '2026-12-07');
  assert.equal(d.prochaine({ f: 'jour', n: 3, mode: 'fixe' }, '2026-11-20', LUNDI), '2026-11-26');
});

test('months keep their day, or their last day when shorter', () => {
  const le31 = { f: 'mois', n: 1, jm: 31, mode: 'fixe' };
  assert.equal(d.prochaine(le31, '2026-01-31', '2026-01-31'), '2026-02-28');
  assert.equal(d.prochaine(le31, '2026-02-28', '2026-02-28'), '2026-03-31');
  const dernier = { f: 'mois', n: 1, jm: -1, mode: 'fixe' };
  assert.equal(d.prochaine(dernier, '2026-04-30', '2026-04-30'), '2026-05-31');
  assert.equal(d.prochaine({ f: 'mois', n: 3, mode: 'fixe' }, '2026-11-26', '2026-11-26'), '2027-02-26');
  assert.equal(d.premiere({ f: 'mois', n: 1, jm: 5, mode: 'fixe' }, LUNDI), '2026-12-05');
});

test('29 February comes back on 28 February, and on the 29th in leap years', () => {
  const an = { f: 'annee', n: 1, jm: 29, mode: 'fixe' };
  assert.equal(d.prochaine(an, '2028-02-29', '2028-02-29'), '2029-02-28');
  assert.equal(d.prochaine(an, '2031-02-28', '2031-02-28'), '2032-02-29');
  assert.equal(d.suivante(an, '2028-02-29', '2031-03-01'), '2032-02-29');
});

test('after the last time: counted from the day it is done', () => {
  assert.equal(d.prochaine({ f: 'jour', n: 3, mode: 'apres' }, '2026-11-18', LUNDI), '2026-11-26');
  assert.equal(d.prochaine({ f: 'mois', n: 3, jm: 5, mode: 'apres' }, '2026-11-01', LUNDI), '2027-02-23');
  assert.equal(d.prochaine({ f: 'semaine', n: 1, jours: [3], mode: 'apres' }, '2026-11-01', LUNDI), '2026-11-30');
});

test('a repetition is checked and said in French', () => {
  assert.throws(() => d.normaliserRecurrence({ f: 'siecle' }), RangeError);
  assert.throws(() => d.normaliserRecurrence({ f: 'jour', n: 0 }), RangeError);
  assert.deepEqual(d.normaliserRecurrence({ f: 'semaine', jours: [4, 1, 4] }), { f: 'semaine', n: 1, mode: 'fixe', jours: [1, 4] });
  assert.equal(d.texteRecurrence({ f: 'semaine', n: 1, mode: 'fixe' }, LUNDI), 'chaque lundi');
  assert.equal(d.texteRecurrence({ f: 'jour', n: 3, mode: 'apres' }), 'tous les 3 jours après la dernière fois');
  assert.equal(d.texteRecurrence({ f: 'mois', n: 3, mode: 'fixe' }), 'tous les 3 mois');
  assert.equal(d.texteRecurrence({ f: 'annee', n: 1, mode: 'fixe' }, '2027-01-05'), 'chaque année le 5 janvier');
  assert.equal(d.texteRecurrence({ f: 'semaine', n: 1, jours: [1, 4], mode: 'fixe' }), 'chaque lundi et jeudi');
});
