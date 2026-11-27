# Nos tâches

Family task list (Node ≥ 22.13, no runtime dependency, SQLite via `node:sqlite`), one of the family's sites: mounted
by the family portal (repository `portail-famille`) under `/taches/`, reached over Tailscale Serve from one home PC;
runs alone (`npm start`) for development. User-facing text (UI, README, commits) is in French.

- Same socle as the gifts site (`famille-listedenoel`): `base.js` (versioned migrations, backups), `site.js` (mount
  contract: `creerSite`, `PUBLIC`, `traiter`, `synchroniserFamille`, `listerPersonnes`), `server.js` (alone). The
  contract is shared by every site: change it only through the projet's decisions (DECISIONS.md of the Famille group).
- `public/dates.js` (home days, recurrences) and `public/devine.js` (reading the title) are pure modules used by both
  the server and the pages; days are 'YYYY-MM-DD' at home time (Europe/Paris), handled at noon UTC.
- Business rules live in `modele.js`: soft deadlines and undated tasks are never late; categories belong to one member;
  a member who leaves is only marked `parti` (their data stays). A task is for members (table `partages`, role `pour`;
  possibly none, never « everyone ») and only its author, those members and the ones it is shown to (role `voit`) may
  see or act on it: every query of tasks goes through `VISIBLE` / `existante(id, moi)`.
- Design references: the mock-ups of the Maquettes tab (« Directives pour « Nos tâches » », direction A).
- `npm test` must stay green.
