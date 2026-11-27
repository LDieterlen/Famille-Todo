import { test, after } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import { DatabaseSync } from 'node:sqlite';
import { mkdtempSync, readdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { creerSite, PUBLIC } from '../site.js';
import * as m from '../modele.js';

// The site mounted as the family portal mounts it: under /taches, the profile chosen by the portal.
const PORTAIL = { accueil: '../', famille: '../#/famille' };
const DONNEES = mkdtempSync(path.join(tmpdir(), 'taches-portail-'));
const site = creerSite({ donnees: DONNEES, portail: PORTAIL });
const famille = [
  { id: 4, nom: 'Alice', couleur: '#b3362f', connexion: true },
  { id: 7, nom: 'Bob', couleur: '#2f7fa8', connexion: true, naissance: '1990-06-15', surnom: 'ignoré' },
  { id: 9, nom: 'Léa', couleur: '#4a9b77', naissance: '2018-03-02' },
];

let profil = null;
const serveur = http.createServer((req, res) => {
  const chemin = decodeURIComponent(new URL(req.url, 'http://local').pathname).replace(/^\/taches/, '');
  site.traiter(req, res, chemin, profil);
});
await new Promise(r => serveur.listen(0, '127.0.0.1', r));
after(() => serveur.close());

async function appel(methode, url, corps) {
  const rep = await fetch(`http://127.0.0.1:${serveur.address().port}/taches/${url}`, {
    method: methode,
    headers: corps ? { 'Content-Type': 'application/json' } : {},
    body: corps ? JSON.stringify(corps) : undefined,
  });
  return { statut: rep.status, corps: await rep.json().catch(() => null) };
}

test('a new site knows nobody, then takes the family of the portal with its ids', () => {
  assert.deepEqual(site.listerPersonnes(), []);
  site.synchroniserFamille(famille);
  assert.deepEqual(site.listerPersonnes().map(p => [p.id, p.nom]), [[4, 'Alice'], [7, 'Bob'], [9, 'Léa']]);
  assert.ok(m.resumeCategories(9).miennes.length > 0);
  assert.equal(PUBLIC, path.join(import.meta.dirname, '..', 'public'));
});

test('the session is the profile chosen by the portal, never the cookie', async () => {
  profil = null;
  const session = (await appel('GET', 'api/session')).corps;
  assert.equal(session.moi, null);
  assert.deepEqual(session.portail, PORTAIL);
  assert.equal((await appel('GET', 'api/accueil')).statut, 401);
  profil = 9; // Léa cannot log in
  assert.equal((await appel('GET', 'api/session')).corps.moi, null);
  profil = 4;
  assert.equal((await appel('GET', 'api/session')).corps.moi.nom, 'Alice');
  assert.equal((await appel('GET', 'api/accueil')).statut, 200);
});

test('the family and the profiles are managed from the portal only', async () => {
  profil = 4;
  assert.equal((await appel('POST', 'api/personnes', { nom: 'Intrus', couleur: '#000000' })).statut, 403);
  assert.equal((await appel('PATCH', 'api/personnes/7', { nom: 'Robert' })).statut, 403);
  assert.equal((await appel('DELETE', 'api/personnes/7')).statut, 403);
  assert.equal((await appel('POST', 'api/session', { id: 7 })).statut, 403);
  assert.equal((await appel('GET', 'api/personnes')).corps.length, 3);
});

test('JSON only: a form of another site cannot write here', async () => {
  profil = 4;
  const rep = await fetch(`http://127.0.0.1:${serveur.address().port}/taches/api/taches`, {
    method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: JSON.stringify({ titre: 'Intrus' }),
  });
  assert.equal(rep.status, 415);
  assert.equal((await appel('POST', 'api/taches', { titre: 'Vraie tâche' })).statut, 200);
});

test('the pages are served below the mount point, with relative addresses only, nothing above it', async () => {
  const rep = await fetch(`http://127.0.0.1:${serveur.address().port}/taches/`);
  assert.equal(rep.status, 200);
  const html = await rep.text();
  assert.match(html, /<script type="module" src="app.js">/);
  assert.doesNotMatch(html, /(?:src|href)="\//);
  for (const evasion of ['..%2Fsite.js', 'a%5C..%5C..%5Csite.js', 'C:%5Csite.js']) {
    assert.equal((await appel('GET', evasion)).statut, 404, evasion);
  }
});

test('a member who leaves keeps their tasks and history, and no new task goes to them', async () => {
  profil = 4;
  const { corps: pourLea } = await appel('POST', 'api/taches', { titre: 'Ranger la chambre', pour_ids: [9] });
  const { corps: deLea } = await appel('POST', 'api/taches', { titre: 'Arroser', pour_ids: [9] });
  await appel('POST', `api/taches/${deLea.id}/fait`, {});
  site.synchroniserFamille([famille[0], { ...famille[1], nom: 'Robert' }]);
  assert.deepEqual(site.listerPersonnes().map(p => p.nom), ['Alice', 'Robert']);
  assert.deepEqual(m.tache(pourLea.id, 4).pour.map(p => p.nom), ['Léa']);
  assert.equal(m.tache(deLea.id, 4).faite_par.nom, 'Alice');
  assert.equal((await appel('POST', 'api/taches', { titre: 'Pour Léa', pour_ids: [9] })).statut, 400);
  // Still hers until someone else takes it.
  const { corps: reprise } = await appel('PATCH', `api/taches/${pourLea.id}`, { pour_ids: [9, 7] });
  assert.deepEqual(reprise.pour.map(p => p.nom), ['Léa', 'Robert']);
  assert.ok(readdirSync(path.join(DONNEES, 'sauvegardes')).some(f => f.endsWith('-avant-retrait-9.db')));
  // Back in the family (a portal backup restored): nothing was lost.
  site.synchroniserFamille(famille);
  assert.equal(site.listerPersonnes().length, 3);
  assert.ok(m.resumeCategories(9).miennes.length > 0);
});

test('an empty or broken family is refused, and nothing is lost', () => {
  assert.throws(() => site.synchroniserFamille([]), { statut: 400 });
  assert.throws(() => site.synchroniserFamille([{ nom: 'Sans id', couleur: '#000000' }]), { statut: 400 });
  assert.throws(() => site.synchroniserFamille([{ id: 4, nom: '', couleur: '#000000' }]), { statut: 400 });
  assert.throws(() => site.synchroniserFamille([famille[0], { ...famille[0], nom: 'Alicia' }]), { statut: 400 });
  assert.equal(site.listerPersonnes().length, 3);
});

test('a family failing halfway through is not applied at all', () => {
  const autre = new DatabaseSync(path.join(DONNEES, 'taches.db'));
  autre.exec(`CREATE TRIGGER boum BEFORE INSERT ON personnes WHEN NEW.nom = 'Boum' BEGIN SELECT RAISE(ABORT, 'boum'); END;`);
  assert.throws(() => site.synchroniserFamille([famille[0], { id: 50, nom: 'Boum', couleur: '#000000' }]), /boum/);
  autre.exec('DROP TRIGGER boum');
  autre.close();
  assert.deepEqual(site.listerPersonnes().map(p => p.nom), ['Alice', 'Bob', 'Léa']);
});

test('a write without JSON is refused even with an empty body (a form of another site)', async () => {
  profil = 4;
  const { corps: t } = await appel('POST', 'api/taches', { titre: 'Arroser' });
  const rep = await fetch(`http://127.0.0.1:${serveur.address().port}/taches/api/taches/${t.id}/fait`, { method: 'POST' });
  assert.equal(rep.status, 415);
  assert.equal((await appel('POST', `api/taches/${t.id}/fait`, {})).statut, 200);
});
