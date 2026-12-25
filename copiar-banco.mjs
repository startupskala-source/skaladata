// Cópia diária do banco, com o sistema ligado. Guarda as 7 mais novas em <pasta do banco>/copias-diarias.
import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, readdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const banco = process.env.SKALA_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'skaladata.db'), pasta = join(dirname(banco), 'copias-diarias');
mkdirSync(pasta, { recursive: true, mode: 0o700 });
const alvo = join(pasta, `skaladata-${new Date().toISOString().slice(0, 10)}.db`); rmSync(alvo, { force: true });
const db = new DatabaseSync(banco); db.exec('PRAGMA busy_timeout=10000'); db.prepare('VACUUM INTO ?').run(alvo); db.close();
for (const f of readdirSync(pasta).filter((x) => /^skaladata-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().reverse().slice(7)) rmSync(join(pasta, f));
console.log('Cópia feita:', alvo);
