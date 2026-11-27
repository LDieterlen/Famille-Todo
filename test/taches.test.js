import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import * as m from '../modele.js';

m.ouvrir(mkdtempSync(path.join(tmpdir(), 'taches-')));
let maintenant = { jour: '2026-11-23', heure: '08:00' }; // a Monday
m.horloge.maintenant = () => maintenant;
beforeEach(() => { maintenant = { jour: '2026-11-23', heure: '08:00' }; });

const claire = m.creerPersonne({ nom: 'Claire', couleur: '#b3362f', connexion: true }).id;
const thomas = m.creerPersonne({ nom: 'Thomas', couleur: '#2f7fa8', connexion: true }).id;
const leo = m.creerPersonne({ nom: 'Léo', couleur: '#4a9b77' }).id;
const categorie = (moi, nom) => m.resumeCategories(moi).miennes.find(c => c.nom === nom).id;
const groupe = (id, moi = claire) => m.taches(moi, { faites: true }).find(t => t.id === id)?.groupe;

test('each member starts with categories of their own', () => {
  const { miennes } = m.resumeCategories(claire);
  assert.deepEqual(miennes.map(c => c.nom), ['Maison', 'Papiers', 'Enfants', 'Travail', 'Santé', 'Courses']);
  assert.ok(miennes.every(c => c.proprietaire_id === claire));
  assert.equal(m.profilConnecte(leo), null);
});

test('without a date by default; a soft deadline is never late, it waits to be sorted', () => {
  const sans = m.creerTache({ titre: 'Réparer la poignée' }, claire);
  assert.equal(sans.quand, 'aucune');
  assert.equal(sans.groupe, 'sans-date');
  const colis = m.creerTache({ titre: 'Renvoyer le colis', quand: 'semaine' }, claire);
  assert.equal(colis.echeance, '2026-11-29');
  assert.equal(colis.groupe, 'semaine');
  maintenant = { jour: '2026-12-01', heure: '09:00' };
  assert.equal(groupe(colis.id), 'a-trier');
  assert.ok(m.taches(claire).find(t => t.id === colis.id).a_revoir);
  assert.ok(!m.accueil(claire).retard.some(t => t.id === colis.id));
});

test('dated tasks: late, today, this week, later', () => {
  const ids = ['2026-11-20', '2026-11-23', '2026-11-29', '2026-11-30']
    .map(echeance => m.creerTache({ titre: echeance, quand: 'date', echeance }, claire).id);
  assert.deepEqual(ids.map(id => groupe(id)), ['retard', 'aujourdhui', 'semaine', 'plus-tard']);
  assert.throws(() => m.creerTache({ titre: 'x', quand: 'date', echeance: '2026-02-30' }, claire), { statut: 400 });
  assert.throws(() => m.creerTache({ titre: ' ' }, claire), { statut: 400 });
});

test('a task without date gets old, and « à revoir » after 30 days; keeping it starts again', () => {
  const t = m.creerTache({ titre: 'Trier les photos' }, thomas);
  maintenant = { jour: '2026-12-24', heure: '10:00' };
  let vue = m.taches(thomas).find(x => x.id === t.id);
  assert.equal(vue.age, 31);
  assert.ok(vue.a_revoir);
  assert.ok(m.aTrier(thomas).some(x => x.id === t.id));
  m.garderSansDate(t.id, thomas, vue.version);
  vue = m.taches(thomas).find(x => x.id === t.id);
  assert.equal(vue.age, 0);
  assert.ok(!vue.a_revoir);
});

test('checking a task: noted with who and when, and undone with « Annuler »', () => {
  const t = m.creerTache({ titre: 'Payer la cantine', quand: 'date', echeance: '2026-11-20', pour_ids: [claire, thomas] }, claire);
  const { realisation, revient } = m.cocher(t.id, thomas, t.version);
  assert.equal(revient, null);
  const faite = m.tache(t.id, claire);
  assert.equal(faite.groupe, 'faite');
  assert.equal(faite.faite_par.nom, 'Thomas');
  assert.equal(faite.historique.length, 1);
  assert.throws(() => m.cocher(t.id, claire), { statut: 409, message: 'Déjà fait par Thomas.' });
  assert.throws(() => m.annulerRealisation(realisation, claire), { statut: 403 });
  m.annulerRealisation(realisation, thomas);
  assert.equal(groupe(t.id), 'retard');
  assert.equal(m.tache(t.id, thomas).historique.length, 0);
});

test('a recurring task comes back instead of leaving, and never piles up', () => {
  const poubelle = m.creerTache({ titre: 'Poubelle', recurrence: { f: 'semaine', n: 1, jours: [1] } }, thomas);
  assert.equal(poubelle.echeance, '2026-11-23');
  maintenant = { jour: '2026-12-08', heure: '20:00' }; // two weeks late, a Tuesday
  const { revient, realisation } = m.cocher(poubelle.id, thomas);
  assert.equal(revient, '2026-12-14');
  assert.equal(m.tache(poubelle.id, thomas).nb_faites, 1);
  m.annulerRealisation(realisation, thomas);
  assert.equal(m.tache(poubelle.id, thomas).echeance, '2026-11-23');
  const hotte = m.creerTache({ titre: 'Filtre de la hotte', recurrence: { f: 'mois', n: 3, mode: 'apres' } }, claire);
  maintenant = { jour: '2026-12-02', heure: '10:00' };
  assert.equal(m.cocher(hotte.id, claire).revient, '2027-03-02');
  const le31 = m.creerTache({ titre: 'Relevé', quand: 'date', echeance: '2027-01-31', recurrence: { f: 'mois', n: 1 } }, claire);
  maintenant = { jour: '2027-01-31', heure: '10:00' };
  assert.equal(m.cocher(le31.id, claire).revient, '2027-02-28');
  maintenant = { jour: '2027-02-28', heure: '10:00' };
  assert.equal(m.cocher(le31.id, claire).revient, '2027-03-31');
  // Moved to the 10th by hand: it now comes back on the 10th.
  m.modifierTache(le31.id, { quand: 'date', echeance: '2027-04-10' }, claire);
  maintenant = { jour: '2027-04-10', heure: '10:00' };
  assert.equal(m.cocher(le31.id, claire).revient, '2027-05-10');
});

test('a change made on a task changed since it was opened is refused, with who did it', () => {
  const t = m.creerTache({ titre: 'Lampe', pour_ids: [thomas] }, claire);
  m.modifierTache(t.id, { note: 'La bleue', version: t.version }, thomas);
  assert.throws(() => m.modifierTache(t.id, { note: 'La rouge', version: t.version }, claire),
    { statut: 409, message: /Thomas vient de modifier/ });
  assert.throws(() => m.supprimerTache(t.id, claire, t.version), { statut: 409 });
  assert.equal(m.tache(t.id, claire).note, 'La bleue');
});

test('my categories only; the one someone else gave a task stays when I edit it', () => {
  const voiture = m.creerCategorie({ nom: 'Voiture', emoji: '🚗', couleur: 'gris' }, thomas);
  assert.throws(() => m.creerTache({ titre: 'x', categorie_id: voiture.id }, claire), { statut: 400 });
  const garage = m.creerTache({ titre: 'Appeler le garage', categorie_id: voiture.id, pour_ids: [thomas, claire] }, thomas);
  const vue = m.modifierTache(garage.id, { note: 'Avant samedi' }, claire);
  assert.equal(vue.categorie.nom, 'Voiture');
  // Seen from Claire: « Chez les autres », a task for her.
  const autre = m.resumeCategories(claire).autres.find(c => c.id === voiture.id);
  assert.deepEqual([autre.a_faire, autre.pour_moi], [1, 1]);
  assert.equal(autre.comme, null);
  // Léo sees none of it.
  assert.equal(m.resumeCategories(leo).autres.find(c => c.id === voiture.id), undefined);
  const reprise = m.reprendreCategorie(voiture.id, claire);
  assert.equal(reprise.proprietaire_id, claire);
  assert.equal(m.resumeCategories(claire).autres.find(c => c.id === voiture.id).comme, reprise.id);
  assert.throws(() => m.reprendreCategorie(voiture.id, claire), { statut: 409 });
  assert.throws(() => m.modifierCategorie(voiture.id, { nom: 'Auto' }, claire), { statut: 403 });
});

test('deleting a category loses nothing: its tasks go where I say', () => {
  const travail = categorie(claire, 'Travail');
  const papiers = categorie(claire, 'Papiers');
  const a = m.creerTache({ titre: 'Planning', categorie_id: travail }, claire);
  const b = m.creerTache({ titre: 'Attestation', categorie_id: travail }, claire);
  m.cocher(b.id, claire);
  assert.throws(() => m.supprimerCategorie(travail, claire, categorie(thomas, 'Papiers')), { statut: 403 });
  m.supprimerCategorie(travail, claire, papiers);
  assert.equal(m.tache(a.id, claire).categorie.nom, 'Papiers');
  assert.equal(m.tache(b.id, claire).categorie.nom, 'Papiers');
  const sante = categorie(claire, 'Santé');
  const c = m.creerTache({ titre: 'Dentiste', categorie_id: sante }, claire);
  m.supprimerCategorie(sante, claire);
  assert.equal(m.tache(c.id, claire).categorie, null);
});

test('my order of categories, all of them and only them', () => {
  const ids = m.resumeCategories(thomas).miennes.map(c => c.id);
  const inverse = [...ids].reverse();
  m.ordonnerCategories(inverse, thomas);
  assert.deepEqual(m.resumeCategories(thomas).miennes.map(c => c.id), inverse);
  assert.throws(() => m.ordonnerCategories(inverse.slice(1), thomas), { statut: 409 });
});

test('a place is noted once and offered again, the most used first', () => {
  const a = m.creerTache({ titre: 'Dentiste', lieu: { nom: 'Cabinet Dr Martin', adresse: '12 rue des Lilas, Vannes' } }, claire);
  const b = m.creerTache({ titre: 'Contrôle', lieu: { nom: 'Cabinet Dr Martin', adresse: '12 rue des Lilas, Vannes' } }, claire);
  assert.equal(a.lieu.id, b.lieu.id);
  m.creerTache({ titre: 'Ordonnance', lieu: { nom: 'Pharmacie du Marché' } }, claire);
  assert.deepEqual(m.lieux('dr mar', claire).map(l => l.nom), ['Cabinet Dr Martin']);
  assert.equal(m.lieux('', claire)[0].nom, 'Cabinet Dr Martin');
  assert.equal(m.lieux('lilas', claire).length, 1);
  // Only the places of the tasks one sees.
  assert.equal(m.lieux('lilas', leo).length, 0);
  assert.throws(() => m.creerTache({ titre: 'Sonde', lieu: { id: a.lieu.id } }, leo), { statut: 400 });
  // Shown to Léo, it is his to use too.
  m.modifierTache(b.id, { visible_ids: [leo] }, claire);
  assert.equal(m.creerTache({ titre: 'Visite', lieu: { id: a.lieu.id } }, leo).lieu.nom, 'Cabinet Dr Martin');
});

test('home: mine first in « À caser »; « Pour moi » leaves out the ones for others only', () => {
  const pourLeo = m.creerTache({ titre: 'Ranger la chambre', pour_ids: [leo] }, claire);
  maintenant = { jour: '2026-11-24', heure: '08:00' };
  const pourMoi = m.creerTache({ titre: 'Vider le grenier' }, claire);
  const caser = m.accueil(claire, 'tous').caser.map(t => t.id);
  assert.ok(caser.indexOf(pourMoi.id) < caser.indexOf(pourLeo.id) || !caser.includes(pourLeo.id));
  const accueil = m.accueil(claire, 'moi');
  assert.ok([...accueil.caser, ...accueil.retard].every(t => t.pour.some(p => p.id === claire)));
});

test('a task is seen only by its author, the people it is for and the ones it is shown to', () => {
  const voit = (id, moi) => m.taches(moi).some(t => t.id === id);
  // Claire gives a task to Thomas: both see it, Léo does not.
  const a = m.creerTache({ titre: 'Changer l’ampoule', pour_ids: [thomas] }, claire);
  assert.deepEqual(a.pour.map(p => p.nom), ['Thomas']);
  assert.deepEqual([voit(a.id, claire), voit(a.id, thomas), voit(a.id, leo)], [true, true, false]);
  assert.throws(() => m.tache(a.id, leo), { statut: 404 });
  assert.throws(() => m.cocher(a.id, leo), { statut: 404 });
  assert.throws(() => m.modifierTache(a.id, { titre: 'x' }, leo), { statut: 404 });
  assert.throws(() => m.supprimerTache(a.id, leo), { statut: 404 });
  // Thomas gives one to Claire and himself, and shows it to Léo: all three see it.
  const b = m.creerTache({ titre: 'Préparer le goûter', pour_ids: [claire, thomas], visible_ids: [leo, thomas] }, thomas);
  assert.deepEqual(b.pour.map(p => p.nom), ['Claire', 'Thomas']);
  assert.deepEqual(b.visible_par.map(p => p.nom), ['Léo']);
  assert.ok([claire, thomas, leo].every(moi => voit(b.id, moi)));
  // Léo sees it, but it is not for him.
  assert.ok(!m.accueil(leo, 'moi').caser.some(t => t.id === b.id));
  assert.ok(!m.aTrier(leo).some(t => t.id === b.id));
  // Done by Thomas: only those who see it see it in « Fait récemment ».
  const c = m.creerTache({ titre: 'Secret', quand: 'date', echeance: '2026-11-23' }, thomas);
  m.cocher(c.id, thomas);
  assert.ok(m.accueil(thomas).fait.some(r => r.tache_id === c.id));
  assert.ok(!m.accueil(claire).fait.some(r => r.tache_id === c.id));
  // Taken off by its author, Léo no longer sees it; the author always does.
  const sans = m.modifierTache(b.id, { pour_ids: [claire], visible_ids: [] }, thomas);
  assert.deepEqual(sans.pour.map(p => p.nom), ['Claire']);
  assert.deepEqual([voit(b.id, thomas), voit(b.id, leo)], [true, false]);
  // Checked by Thomas, then taken away from him: he can no longer undo it.
  const d = m.creerTache({ titre: 'Rendre les livres', pour_ids: [thomas] }, claire);
  const { realisation } = m.cocher(d.id, thomas);
  m.modifierTache(d.id, { pour_ids: [claire] }, claire);
  assert.throws(() => m.annulerRealisation(realisation, thomas), { statut: 404 });
});

test('a task is for members of the family, me by default, or for nobody', () => {
  assert.deepEqual(m.creerTache({ titre: 'Pour moi' }, leo).pour.map(p => p.id), [leo]);
  const vide = m.creerTache({ titre: 'Pour personne', pour_ids: [], visible_ids: [thomas] }, leo);
  assert.deepEqual([vide.pour, vide.visible_par.map(p => p.nom)], [[], ['Thomas']]);
  assert.ok(m.taches(leo).some(t => t.id === vide.id));
  assert.ok(!m.accueil(leo, 'moi').caser.some(t => t.id === vide.id));
  assert.throws(() => m.creerTache({ titre: 'x', pour_ids: [999] }, claire), { statut: 400 });
  assert.throws(() => m.creerTache({ titre: 'x', visible_ids: [999] }, claire), { statut: 400 });
  assert.throws(() => m.creerTache({ titre: 'x', pour_ids: 3 }, claire), { statut: 400 });
  const t = m.creerTache({ titre: 'Pour deux', pour_ids: [thomas, leo] }, claire);
  // Changed without saying who: still for the same people.
  assert.deepEqual(m.modifierTache(t.id, { note: 'Vite' }, thomas).pour.map(p => p.nom), ['Léo', 'Thomas']);
  // Thomas takes himself off but keeps seeing it.
  const apres = m.modifierTache(t.id, { pour_ids: [leo], visible_ids: [thomas] }, thomas);
  assert.deepEqual([apres.pour.map(p => p.nom), apres.visible_par.map(p => p.nom)], [['Léo'], ['Thomas']]);
  assert.ok(m.taches(thomas).some(x => x.id === t.id));
  // Léo takes himself off without staying: he no longer sees it; Claire, its author, still does.
  assert.deepEqual(m.modifierTache(t.id, { pour_ids: [] }, leo).pour, []);
  assert.deepEqual([m.taches(leo).some(x => x.id === t.id), m.taches(claire).some(x => x.id === t.id)], [false, true]);
  assert.deepEqual(m.creerTache({ titre: 'Sans dire', pour_ids: null }, leo).pour.map(p => p.id), [leo]);
});

test('the weekly sorting: on Sundays, or when a task waits too long; skipped until next week', () => {
  maintenant = { jour: '2026-11-29', heure: '10:00' }; // Sunday
  assert.ok(m.accueil(claire).tri.propose);
  m.triFait(claire);
  assert.ok(!m.accueil(claire).tri.propose);
  maintenant = { jour: '2026-11-30', heure: '10:00' }; // the Monday after
  m.creerTache({ titre: 'Vieille chose' }, claire);
  maintenant = { jour: '2027-01-05', heure: '10:00' };
  assert.ok(m.accueil(claire).tri.propose);
});

test('preferences are each member’s own, and checked', () => {
  m.ecrirePreferences(claire, { accueil_pour: 'moi', liste: { tri: 'categorie' } });
  assert.equal(m.preferences(claire).accueil_pour, 'moi');
  assert.equal(m.preferences(thomas).accueil_pour, undefined);
  assert.equal(m.accueil(claire).pour, 'moi');
  assert.throws(() => m.ecrirePreferences(claire, { couleur: 'rouge' }), { statut: 400 });
  assert.throws(() => m.ecrirePreferences(claire, { accueil_pour: 'personne' }), { statut: 400 });
  assert.throws(() => m.ecrirePreferences(claire, { constructor: 1 }), { statut: 400 });
  // Nothing written when one of them is wrong.
  assert.throws(() => m.ecrirePreferences(claire, { accueil_pour: 'tous', toString: 'x' }), { statut: 400 });
  assert.equal(m.preferences(claire).accueil_pour, 'moi');
});
