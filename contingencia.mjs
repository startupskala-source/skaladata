// Contingência: percebe quando um WhatsApp cai, passa o atendimento para o número reserva e guarda cópias do banco.
import { DatabaseSync } from 'node:sqlite';
import { access, copyFile, mkdir, readdir, rename, rm, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
const DEMORA = 2 * 60e3;   // queda curta volta sozinha: só vira aviso depois disso
const SUMIU = 5 * 60e3;    // sem sinal por mais que isso: o computador estava desligado ou dormindo
const GRAVE = /bloqueou|desconectado pelo|outro lugar/i;
export const SITUACOES = ['uso', 'pronta', 'problema'], TIPOS_RESERVA = ['anuncios', 'pagina', 'bm', 'dominio', 'chip', 'pagamento', 'outro'];

export function criarContingencia(db, { wa, pasta, agora = Date.now, avisar = () => {}, enviarZap = async () => {} }) {
  const um = (s, ...a) => db.prepare(s).get(...a), todos = (s, ...a) => db.prepare(s).all(...a), rodar = (s, ...a) => db.prepare(s).run(...a);
  const cfg = (k) => um('SELECT valor FROM config WHERE chave=?', k)?.valor ?? '', gravar = (k, v) => rodar('INSERT INTO config VALUES(?,?) ON CONFLICT(chave) DO UPDATE SET valor=excluded.valor', k, String(v));
  const aberta = (id) => um('SELECT * FROM quedas WHERE conexao_id=? AND fim IS NULL', id);
  const vistas = new Set(), desde = new Map();

  // Quem atende no lugar: só vale enquanto a principal está caída e a reserva está no ar.
  function substituto(id) {
    if (!aberta(id)) return null; const r = um("SELECT r.id FROM conexoes c JOIN conexoes r ON r.id=c.reserva_id WHERE c.id=? AND r.ativo=1 AND r.tipo='qr' AND r.id<>c.id", id)?.id;
    return r && wa.estado(r).estado === 'conectado' ? r : null;
  }
  const usar = (id) => substituto(id) ?? id;
  const cobrindo = (id) => todos('SELECT id FROM conexoes WHERE reserva_id=?', id).map((x) => x.id).filter((x) => substituto(x) === id);
  function numeroPara(numero) {
    const c = um("SELECT id FROM conexoes WHERE numero=? AND tipo='qr'", numero), s = c && substituto(c.id);
    return (s && um('SELECT numero FROM conexoes WHERE id=?', s).numero) || numero;
  }

  function contar(titulo, texto, conexaoId) {
    avisar('queda', { titulo, texto }); const para = cfg('aviso_numero'), por = substituto(conexaoId) ?? (aberta(conexaoId) ? null : conexaoId);
    if (para && por) enviarZap(por, para, `*${titulo}*\n${texto}`).catch((e) => console.error('aviso de queda:', e.message));
  }
  function olhar() {
    for (const c of todos("SELECT * FROM conexoes WHERE tipo='qr'")) {
      const e = wa.estado(c.id), q = aberta(c.id);
      if (!c.ativo) { if (q) rodar('UPDATE quedas SET fim=? WHERE id=?', agora(), q.id); vistas.delete(c.id); desde.delete(c.id); continue; }
      if (e.estado === 'conectado') {
        vistas.add(c.id); desde.delete(c.id); if (e.numero && e.numero !== c.numero) rodar('UPDATE conexoes SET numero=? WHERE id=?', e.numero, c.id);
        if (q) { rodar('UPDATE quedas SET fim=? WHERE id=?', agora(), q.id); avisar('conexoes', c.id); contar(`${c.nome} voltou`, 'O WhatsApp conectou de novo e já está atendendo.', c.id); }
        continue;
      }
      const grave = GRAVE.test(e.erro ?? '');
      if (q) { if (grave && q.motivo !== e.erro) rodar('UPDATE quedas SET motivo=? WHERE id=?', e.erro, q.id); continue; }
      if (!vistas.has(c.id) && !wa.temSessao(c.id)) continue; // nunca foi conectada, ou a pessoa desconectou de propósito
      if (!desde.has(c.id)) desde.set(c.id, agora());
      if (!grave && agora() - desde.get(c.id) < DEMORA) continue;
      rodar('INSERT INTO quedas(conexao_id,motivo,inicio) VALUES(?,?,?)', c.id, grave ? e.erro : 'Sem conexão com o WhatsApp', desde.get(c.id));
      const s = substituto(c.id); avisar('conexoes', c.id);
      contar(`${c.nome} caiu`, `${grave ? e.erro : 'Está sem conexão há mais de 2 minutos.'} ${s ? `O número reserva “${um('SELECT nome FROM conexoes WHERE id=?', s).nome}” já está atendendo.` : 'Não há número reserva no ar. Abra Contingência no SkalaData.'}`, c.id);
    }
  }
  const saiu = (id) => { rodar('UPDATE quedas SET fim=? WHERE conexao_id=? AND fim IS NULL', agora(), id); vistas.delete(id); desde.delete(id); };

  let batida = 0;
  function bater() { // se passou tempo demais desde o último sinal, ninguém estava atendendo
    const t = agora(), antes = batida || Number(cfg('contingencia_batida')) || t; if (batida && t - batida < 60e3) return;
    if (t - antes > SUMIU) { rodar('INSERT INTO quedas(conexao_id,motivo,inicio,fim) VALUES(NULL,?,?,?)', 'O computador ou o SkalaData ficou desligado', antes, t); rodar('DELETE FROM quedas WHERE fim<?', t - 90 * 864e5); }
    batida = t; gravar('contingencia_batida', t);
  }
  let ultimo = 0;
  function girar() { if (agora() - ultimo < 3000 && agora() >= ultimo) return; ultimo = agora(); bater(); olhar(); }

  // ---- cópias de segurança ----
  const dia = (t) => { const d = new Date(t); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`; };
  const lerCopia = () => { try { return JSON.parse(cfg('contingencia_copia')); } catch { return null; } };
  const existe = (f) => access(f).then(() => true, () => false);
  let copiando = null;
  function copiar() { return copiando ??= fazer().finally(() => { copiando = null; }); }
  async function fazer() {
    const t = agora(), dir = join(pasta, 'copias-diarias'), nome = `skaladata-${dia(t)}.db`, parte = join(dir, `${nome}.parte`), r = { em: t, ok: false, tamanho: 0, erro: null, extra: null };
    try {
      await mkdir(dir, { recursive: true }); await rm(parte, { force: true }); db.prepare('VACUUM INTO ?').run(parte);
      const c = new DatabaseSync(parte, { readOnly: true }); let bom; try { bom = Object.values(c.prepare('PRAGMA quick_check').get())[0] === 'ok'; } finally { c.close(); } if (!bom) throw new Error('A cópia saiu com defeito');
      await rename(parte, join(dir, nome)); r.tamanho = (await stat(join(dir, nome))).size; r.ok = true;
      for (const f of (await readdir(dir)).filter((x) => /^skaladata-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().reverse().slice(7)) await rm(join(dir, f));
    } catch (e) { r.erro = e.message; }
    const fora = cfg('contingencia_pasta');
    if (fora && r.ok) {
      r.extra = { ok: false, novos: 0, erro: null };
      try {
        if (!await existe(fora)) throw new Error('Não achei a pasta. Se for pen drive ou HD externo, confira se está ligado.');
        const alvo = join(fora, 'SkalaData - copias'), arqs = join(alvo, 'arquivos'); await mkdir(arqs, { recursive: true });
        await copyFile(join(dir, nome), join(alvo, `${nome}.parte`)); await rename(join(alvo, `${nome}.parte`), join(alvo, nome));
        const tem = new Set(await readdir(arqs)); // mídia nunca muda de conteúdo: copia só o que falta
        for (const f of await readdir(join(pasta, 'arquivos')).catch(() => [])) if (!tem.has(f)) { await copyFile(join(pasta, 'arquivos', f), join(arqs, `${f}.parte`)); await rename(join(arqs, `${f}.parte`), join(arqs, f)); r.extra.novos++; }
        for (const f of (await readdir(alvo)).filter((x) => /^skaladata-\d{4}-\d\d-\d\d\.db$/.test(x)).sort().reverse().slice(7)) await rm(join(alvo, f));
        r.extra.ok = true;
      } catch (e) { r.extra.erro = e.code === 'ENOSPC' ? 'Acabou o espaço nessa pasta' : ['EPERM', 'EACCES'].includes(e.code) ? 'O Windows não deixou gravar nessa pasta' : e.message; }
    }
    gravar('contingencia_copia', JSON.stringify(r)); avisar('contingencia'); return r;
  }
  function copiaDoDia() { // uma por dia; se deu errado, tenta de novo em uma hora
    const c = lerCopia(), t = agora(); if (c && dia(c.em) === dia(t) && ((c.ok && (!c.extra || c.extra.ok)) || t - c.em < 36e5)) return; copiar().catch((e) => console.error('cópia de segurança:', e.message));
  }
  async function pastaExtra(p) {
    p = String(p ?? '').trim().replace(/^"|"$/g, ''); if (!p) { gravar('contingencia_pasta', ''); return; }
    if (!isAbsolute(p)) throw new Error('Cole o caminho completo da pasta, como D:\\Copias'); p = resolve(p);
    const s = await stat(p).catch(() => null); if (!s?.isDirectory()) throw new Error('Essa pasta não existe. Crie a pasta e cole o caminho de novo');
    const d = relative(resolve(pasta), p); if (!d || (!d.startsWith('..') && !isAbsolute(d))) throw new Error('Escolha uma pasta fora do SkalaData');
    gravar('contingencia_pasta', p);
  }

  // Quem estava em conversa quando o número caiu. Só clientes: as conversas pessoais do celular ficam de fora.
  const parados = () => todos(`SELECT v.id, v.conexao_id, v.ultima_em, c.nome, c.telefone, EXISTS(SELECT 1 FROM vendas x WHERE x.contato_id=c.id AND x.status='paga' AND x.criado>q.inicio-172800000) pagou, EXISTS(SELECT 1 FROM vendas x WHERE x.contato_id=c.id AND x.status='pendente' AND x.criado>q.inicio-172800000) pendente
    FROM quedas q JOIN conversas v ON v.conexao_id=q.conexao_id JOIN contatos c ON c.id=v.contato_id WHERE q.fim IS NULL AND c.importado=0 AND v.status<>'fechada' AND v.ultima_em>q.inicio-172800000 ORDER BY pagou DESC, pendente DESC, v.ultima_em DESC LIMIT 50`);
  function estado(dono) {
    return { conexoes: todos("SELECT id,nome,numero,ativo,reserva_id FROM conexoes WHERE tipo='qr' ORDER BY id").map((c) => { const e = wa.estado(c.id), q = aberta(c.id), s = substituto(c.id); return { ...c, estado: e.estado, erro: q?.motivo ?? e.erro, caiu: q?.inicio ?? null, atende: s }; }),
      quedas: todos('SELECT q.id,q.motivo,q.inicio,q.fim,c.nome FROM quedas q LEFT JOIN conexoes c ON c.id=q.conexao_id ORDER BY q.inicio DESC LIMIT 15'), parados: parados(), copia: lerCopia(), copiando: !!copiando, avisoZap: !!cfg('aviso_numero'), pasta: dono ? cfg('contingencia_pasta') : '', temPasta: !!cfg('contingencia_pasta') };
  }
  return { girar, usar, cobrindo, numeroPara, substituto, saiu, copiar, copiaDoDia, pastaExtra, estado, aberta };
}
