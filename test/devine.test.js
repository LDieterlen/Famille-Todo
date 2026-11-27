import { test } from 'node:test';
import assert from 'node:assert/strict';
import { deviner } from '../public/devine.js';

const aujourdhui = '2026-11-23'; // a Monday
const categories = [{ id: 1, nom: 'Maison' }, { id: 2, nom: 'Santé' }, { id: 3, nom: 'Courses' }];
const personnes = [{ id: 4, nom: 'Claire' }, { id: 7, nom: 'Thomas' }, { id: 9, nom: 'Léo' }];
const lire = titre => deviner(titre, { aujourdhui, categories, personnes });

test('a day and a time are taken out of the title', () => {
  const r = lire('Dentiste Léo mercredi 16h30');
  assert.equal(r.titre, 'Dentiste Léo');
  assert.equal(r.quand, 'date');
  assert.equal(r.echeance, '2026-11-25');
  assert.equal(r.heure, '16:30');
  assert.equal(r.categorie_id, 2);
  assert.deepEqual(r.reconnus.sort(), ['catégorie', 'date', 'heure']);
});

test('words for days, weeks and months', () => {
  assert.equal(lire('Appeler mamie demain').echeance, '2026-11-24');
  assert.equal(lire('Signer le carnet aujourd’hui').echeance, aujourdhui);
  assert.equal(lire('Lundi : réunion').echeance, '2026-11-30');
  assert.equal(lire('Tailler la haie ce week-end').echeance, '2026-11-28');
  assert.deepEqual([lire('Renvoyer le colis cette semaine').quand, lire('Renvoyer le colis cette semaine').echeance], ['semaine', '2026-11-29']);
  assert.equal(lire('Commander les chocolats ce mois-ci').echeance, '2026-11-30');
  assert.equal(lire('Carte d’identité le 15 décembre').echeance, '2026-12-15');
  assert.equal(lire('Payer le 5/1').echeance, '2027-01-05');
  assert.equal(lire('Rappeler à 9h').heure, '09:00');
});

test('repetitions, categories and people', () => {
  const poubelle = lire('Sortir la poubelle jaune chaque lundi');
  assert.equal(poubelle.titre, 'Sortir la poubelle jaune');
  assert.deepEqual(poubelle.recurrence, { f: 'semaine', n: 1, jours: [1], mode: 'fixe' });
  assert.equal(poubelle.echeance, aujourdhui);
  assert.deepEqual(lire('Arroser les plantes tous les 3 jours').recurrence, { f: 'jour', n: 3, mode: 'fixe' });
  const r = lire('Acheter des piles #maison @tho');
  assert.equal(r.titre, 'Acheter des piles');
  assert.equal(r.categorie_id, 1);
  assert.deepEqual(r.pour_ids, [7]);
  assert.deepEqual(lire('Goûter @claire @léo @claire').pour_ids, [4, 9]);
  assert.equal(lire('Acheter du pain').categorie_id, 3);
});

test('a title without anything to read stays as it is', () => {
  const r = lire('Réparer la poignée de la salle de bain');
  assert.equal(r.titre, 'Réparer la poignée de la salle de bain');
  assert.equal(r.quand, undefined);
  assert.equal(lire('#inconnue Ranger').titre, '#inconnue Ranger');
  assert.equal(lire('Lire 2 heures').heure, undefined);
  // Not a day: nothing is recognised, the title keeps it.
  assert.equal(lire('Payer le 31/04').quand, undefined);
  assert.equal(lire('Fête le 30 février').titre, 'Fête le 30 février');
});
