import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { MIGRATIONS, ouvrirBase, SAUVEGARDES_GARDEES, VERSION } from '../base.js';

const nouveauDossier = () => mkdtempSync(path.join(tmpdir(), 'taches-base-'));
const sauvegardes = dossier => readdirSync(path.join(dossier, 'sauvegardes')).sort();

test('a new database is created at the current version, with nothing to back up', () => {
  const dossier = nouveauDossier();
  const db = ouvrirBase(dossier);
  assert.equal(db.prepare('PRAGMA user_version').get().user_version, VERSION);
  assert.ok(db.prepare(`SELECT 1 FROM sqlite_master WHERE name = 'taches'`).get());
  assert.ok(!existsSync(path.join(dossier, 'sauvegardes')));
  db.close();
});

test('an existing database is backed up once a day, and only the latest backups are kept', () => {
  const dossier = nouveauDossier();
  const db = ouvrirBase(dossier);
  db.exec(`INSERT INTO personnes (nom, couleur) VALUES ('Alice', '#b3362f')`);
  db.close();
  mkdirSync(path.join(dossier, 'sauvegardes'));
  for (let j = 1; j <= 20; j++) writeFileSync(path.join(dossier, 'sauvegardes', `taches-2020-01-${String(j).padStart(2, '0')}.db`), '');
  ouvrirBase(dossier).close();
  ouvrirBase(dossier).close();
  const fichiers = sauvegardes(dossier);
  assert.equal(fichiers.length, SAUVEGARDES_GARDEES);
  assert.ok(!fichiers.includes('taches-2020-01-01.db'));
  const copie = new DatabaseSync(path.join(dossier, 'sauvegardes', fichiers.at(-1)), { readOnly: true });
  assert.equal(copie.prepare('SELECT nom FROM personnes').get().nom, 'Alice');
  copie.close();
});

test('a database from a newer version is refused, untouched', () => {
  const dossier = nouveauDossier();
  const future = new DatabaseSync(path.join(dossier, 'taches.db'));
  future.exec(`PRAGMA user_version = ${VERSION + 1}`);
  future.close();
  assert.throws(() => ouvrirBase(dossier), /version plus récente/);
});

test('version 2: what was for everyone goes to Alexandra and Léandre, what was for someone stays theirs', () => {
  const dossier = nouveauDossier();
  const v1 = new DatabaseSync(path.join(dossier, 'taches.db'));
  v1.exec(`${MIGRATIONS[0]}; PRAGMA user_version = 1;`);
  v1.exec(`
    INSERT INTO personnes (id, nom, couleur, connexion) VALUES
      (1, 'Alexandra', '#b3362f', 1), (2, ' Léandre Dieterlen', '#2f7fa8', 1), (3, 'Léo', '#4a9b77', 0), (4, 'Alexis', '#000000', 1);
    INSERT INTO taches (id, titre, pour_id, auteur_id, cree_le, revue_le) VALUES
      (10, 'Pour tous', NULL, 3, '2026-11-01 08:00', '2026-11-01'),
      (11, 'Pour Léo', 3, 1, '2026-11-01 08:00', '2026-11-01');`);
  v1.close();
  const db = ouvrirBase(dossier);
  const partages = db.prepare('SELECT tache_id, personne_id, role FROM partages ORDER BY tache_id, personne_id').all()
    .map(p => [p.tache_id, p.personne_id, p.role]);
  assert.deepEqual(partages, [[10, 1, 'pour'], [10, 2, 'pour'], [11, 3, 'pour']]);
  assert.ok(sauvegardes(dossier).some(f => f.endsWith(`-avant-version-${VERSION}.db`)));
  db.close();

  // Without them, a task for everyone goes to its author.
  const autre = nouveauDossier();
  const ailleurs = new DatabaseSync(path.join(autre, 'taches.db'));
  ailleurs.exec(`${MIGRATIONS[0]}; PRAGMA user_version = 1;
    INSERT INTO personnes (id, nom, couleur) VALUES (5, 'Claire', '#b3362f');
    INSERT INTO taches (id, titre, auteur_id, cree_le, revue_le) VALUES (20, 'Pour tous', 5, '2026-11-01 08:00', '2026-11-01');`);
  ailleurs.close();
  const db2 = ouvrirBase(autre);
  assert.deepEqual({ ...db2.prepare('SELECT personne_id, role FROM partages WHERE tache_id = 20').get() }, { personne_id: 5, role: 'pour' });
  db2.close();
});
