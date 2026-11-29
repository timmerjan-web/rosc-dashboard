// Naamsleutels voor spelers.
// pkey: zonder accenten/hoofdletters, woorden gesorteerd ("Viaene Ilyas" = "Ilyas Viaene"). Zelfde als pkey in index.html.
// hkey: hash van pkey, zodat de koppellijst (aliases.json) geen leesbare namen bevat.
import { createHash } from 'node:crypto';
export const pkey = s => s.normalize('NFD').replace(/[̀-ͯ]/g, '').toLowerCase().replace(/[^a-z]+/g, ' ').trim().split(' ').filter(Boolean).sort().join(' ');
export const hkey = s => createHash('sha256').update('rosc-speler|' + pkey(s)).digest('hex').slice(0, 20);
