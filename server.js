// The site on its own, without the family portal (development): it then keeps its own family
// and profiles. In the house, it is the portal that serves it, under /taches/.
import http from 'node:http';
import { networkInterfaces } from 'node:os';
import { creerSite } from './site.js';

const PORT = Number(process.env.PORT) || 3000;
const site = creerSite();

const serveur = http.createServer((req, res) => {
  let chemin;
  try {
    chemin = decodeURIComponent(new URL(req.url, 'http://local').pathname);
  } catch {
    res.writeHead(400).end();
    return;
  }
  site.traiter(req, res, chemin);
});

serveur.on('error', e => {
  console.error(e.code === 'EADDRINUSE' ? `Le port ${PORT} est déjà utilisé : choisissez-en un autre avec PORT=…` : e.message);
  process.exit(1);
});

serveur.listen(PORT, '0.0.0.0', () => {
  const adresses = Object.values(networkInterfaces()).flat()
    .filter(i => i?.family === 'IPv4' && !i.internal).map(i => `http://${i.address}:${PORT}`);
  console.log(`Nos tâches : http://localhost:${PORT}`);
  if (adresses.length) console.log(`Depuis un téléphone de la maison : ${adresses.join('  ou  ')}`);
});
