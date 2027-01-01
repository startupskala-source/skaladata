// Áudios do funil do Solyn. Grave ou envie cada um na Biblioteca com o nome daqui e rode: node audios-solyn.mjs
// Cada áudio que existir entra no lugar do texto; o que faltar continua em texto. Sem o nome da pessoa, porque a gravação é uma só.
import { explicitar } from './public/quadro.js';
import { DatabaseSync } from 'node:sqlite';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { funilSolyn } from './funil-solyn.mjs';

export const roteiros = [
  ['abre', 'Solyn 1 - Abertura', 'Oi! Tudo bem? Que bom que você quis conhecer o Solyn. É um app de música que olha a hora do seu dia e já sugere o som. Só me confirma uma coisa antes: o seu celular é Android?'],
  ['m1', 'Solyn 2 - Trabalho', 'Ah, então olha que prático. Você abre o Solyn, toca em Trabalho, e a música começa. Sem perder tempo montando playlist. É dar o play e focar. Vou te mandar um vídeo rapidinho para você ver.'],
  ['m2', 'Solyn 3 - Treino', 'Ah, então esse é para você. Toca em Corrida, e a música começa. Guarda o celular no bolso e vai, porque ela continua com a tela apagada. Vou te mandar um vídeo rapidinho para você ver.'],
  ['m3', 'Solyn 4 - Louvor', 'Ah, que coisa boa. Então olha: você toca em Gospel, e o louvor começa. Sem ficar procurando música por música. Vou te mandar um vídeo rapidinho para você ver.'],
  ['m4', 'Solyn 5 - Relaxar', 'Ah, então você vai gostar. Toca em Jazz para desacelerar e liga o temporizador. A música para sozinha, na hora que você escolher. Vou te mandar um vídeo rapidinho para você ver.'],
  ['m5', 'Solyn 6 - Dia todo', 'Legal! O Solyn acompanha o seu dia. Ele olha a hora e já sugere o som. E se você quiser outra coisa, é só buscar pelo nome. Vou te mandar um vídeo rapidinho para você ver.'],
  ['oferta', 'Solyn 7 - Oferta', 'E o melhor: não tem mensalidade. São dezenove e noventa, uma vez só. Você tem sete dias para testar e, se não gostar, eu devolvo o seu dinheiro. Vou deixar tudo escrito aqui embaixo.'],
  ['seguro', 'Solyn 8 - Confiança', 'Olha, você está certo em desconfiar, eu também perguntaria. O Solyn não fica na Play Store, por isso o Android mostra um aviso na hora de instalar. Mas o pagamento é pelo Mercado Pago, você tem sete dias para pedir o dinheiro de volta, e eu te ajudo por aqui.'],
];
const DEPOIMENTO = 'Solyn depoimento';

export function ligarAudios(db) {
  const um = (s, ...a) => db.prepare(s).get(...a), f = um("SELECT * FROM fluxos WHERE nome='Funil do Solyn'"); if (!f) throw new Error('O Funil do Solyn não existe');
  const passos = JSON.parse(f.passos), cobra = passos.find((p) => p.tipo === 'cobrar'), base = { produto_id: cobra?.produto_id, etapa: (n) => um('SELECT id FROM etapas WHERE nome=?', n)?.id, video: passos.find((p) => p.tipo === 'midia')?.arquivo_id };
  const igual = (l) => JSON.stringify(explicitar(l).map(({ x, y, ini, ...p }) => Object.entries(p).sort(([a], [b]) => (a < b ? -1 : 1)))); // arrastar blocos no quadro não conta como edição
  const antes = Object.fromEntries(passos.filter((p) => p.tipo === 'item').map((p) => [p.id.replace(/^som_/, ''), { ref: p.ref, segundos: passos.find((x) => x.id === `ouvir_${p.id}`)?.segundos ?? 6 }]));
  if (igual(funilSolyn({ ...base, audios: antes })) !== igual(passos)) throw new Error('O funil foi editado à mão. Não troquei nada, para não perder o que você escreveu');
  const audios = {}, item = (n) => um("SELECT id,segundos FROM itens WHERE lower(nome) LIKE lower(?)||'%' ORDER BY id DESC LIMIT 1", n), pega = (x) => ({ ref: `i${x.id}`, segundos: Math.min(60, Math.max(4, x.segundos || 8)) });
  for (const [id, nome] of roteiros) { const x = um("SELECT id,segundos FROM itens WHERE tipo='audio' AND lower(nome)=lower(?)", nome); if (x) audios[id] = pega(x); }
  const d = item(DEPOIMENTO); if (d) audios.depoimento = pega(d);
  db.prepare('UPDATE fluxos SET passos=? WHERE id=?').run(JSON.stringify(funilSolyn({ ...base, audios })), f.id);
  return { ligados: Object.keys(audios), faltam: roteiros.filter(([id]) => !audios[id]).map(([, n]) => n) };
}
if (process.argv[1] === fileURLToPath(import.meta.url)) { const db = new DatabaseSync(process.env.SKALA_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'skaladata.db')); db.exec('PRAGMA busy_timeout=4000;PRAGMA foreign_keys=ON'); try { console.log(ligarAudios(db)); } catch (e) { console.log(e.message); } db.close(); }
