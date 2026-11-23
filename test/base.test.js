import { test } from 'node:test';
import assert from 'node:assert/strict';
import { DatabaseSync } from 'node:sqlite';
import { existsSync, mkdirSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { ouvrirBase, SAUVEGARDES_GARDEES, VERSION } from '../base.js';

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
