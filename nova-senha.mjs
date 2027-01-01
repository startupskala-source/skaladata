// Define uma senha nova para quem esqueceu a antiga. Só roda em quem já tem acesso à máquina do sistema.
// Uso: node nova-senha.mjs (no servidor: docker exec -it skaladata node nova-senha.mjs)
import { DatabaseSync } from 'node:sqlite'; import { dirname, join } from 'node:path'; import { fileURLToPath } from 'node:url'; import { cifrar } from './server.mjs';
const banco = process.env.SKALA_DB || join(dirname(fileURLToPath(import.meta.url)), 'data', 'skaladata.db');
const simples = (x) => x.toLowerCase().replace(/[^a-z0-9]/g, '');
export function trocar(db, senha, repete) {
  const u = db.prepare("SELECT id,email FROM usuarios WHERE papel='admin' ORDER BY id LIMIT 1").get(); if (!u) return 'O sistema ainda não tem dono.';
  if (senha.length < 10) return 'A senha precisa de pelo menos 10 caracteres.'; if (simples(senha) === simples(u.email)) return 'A senha não pode ser igual ao usuário.'; if (senha !== repete) return 'As duas senhas não são iguais.';
  db.prepare('UPDATE usuarios SET senha=? WHERE id=?').run(cifrar(senha), u.id); db.prepare('DELETE FROM sessoes WHERE usuario_id=?').run(u.id); return '';
}
const perguntar = (txt) => new Promise((ok) => { // o que é digitado não aparece na tela
  process.stdout.write(txt); let v = ''; const i = process.stdin; i.setRawMode?.(true); i.setEncoding('utf8'); i.resume();
  const ler = (d) => { for (const c of d) { if (c === '\r' || c === '\n') { i.off('data', ler); i.setRawMode?.(false); i.pause(); process.stdout.write('\n'); return ok(v); } if (c === '\u0003') process.exit(1); if (c === '\u007f' || c === '\b') { if (v) { v = v.slice(0, -1); process.stdout.write('\b \b'); } } else if (c >= ' ') { v += c; process.stdout.write('*'); } } };
  i.on('data', ler);
});
if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const db = new DatabaseSync(banco); db.exec('PRAGMA busy_timeout=5000'); console.log('\nSenha nova do SkalaData (10 ou mais caracteres). Ela aparece como ****.\n');
  for (let n = 0; n < 5; n++) { const erro = trocar(db, await perguntar('Senha nova: '), await perguntar('Repita a senha: ')); if (!erro) { console.log('\nPronto! Senha trocada. Agora entre no SkalaData com ela.\n'); process.exit(0); } console.log(`\n${erro} Tente de novo.\n`); }
  process.exit(1);
}
