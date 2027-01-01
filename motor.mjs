import { acharEmail, comoPagar, pedidoTxt } from './pix.mjs';
// Motor de mensagens: entrada, envio, fluxos e disparos.
const JANELA_24H = 24 * 3600 * 1000;
const MAX_PASSOS = 600;      // trava contra fluxo em loop
const MANDA = new Set(['mensagem', 'pergunta', 'midia', 'item', 'figurinha', 'chave']); // blocos que enviam algo ao cliente
const LEMBRAR = 25e3;        // espera um pouco antes de lembrar: a resposta costuma vir logo depois da figurinha
const PEDIU_SAIDA = /^(sair|parar|pare|stop|cancelar inscri[cç][aã]o|descadastrar)[.!]?$/i;

export const soDigitos = (t) => String(t ?? '').replace(/\D/g, '');
const semAcento = (t) => String(t ?? '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
export const lista = (t) => String(t ?? '').split(',').map((x) => semAcento(x).trim()).filter(Boolean);

// Casa palavra inteira: "oi" não dispara em "depois".
export function contemPalavra(texto, palavras) {
  const alvo = ' ' + semAcento(texto).replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' ';
  return palavras.some((p) => alvo.includes(' ' + p.replace(/[^\p{L}\p{N}]+/gu, ' ').trim() + ' '));
}

// O “bom dia” segue o relógio do cliente em Angola; nos outros países, o do sistema.
const horaDe = (tel) => (/^244\d{9}$/.test(String(tel ?? '')) ? Number(new Intl.DateTimeFormat('pt-PT', { timeZone: 'Africa/Luanda', hour: 'numeric', hourCycle: 'h23' }).format(new Date())) : new Date().getHours());
export function montarTexto(modelo, contato, resposta = '', sorteio = Math.random, hora = horaDe(contato.telefone)) {
  const nome = contato.nome || '', saudacao = hora >= 5 && hora < 12 ? 'Bom dia' : hora >= 12 && hora < 18 ? 'Boa tarde' : 'Boa noite';
  const valores = { nome: nome.split(' ')[0], nome_completo: nome, telefone: contato.telefone, resposta, saudacao };
  // Primeiro as variações {a|b}; os valores entram depois, para o texto do cliente nunca virar comando.
  return String(modelo)
    .replace(/\{([^{}]*\|[^{}]*)\}/g, (_, o) => { const p = o.split('|'); return p[Math.floor(sorteio() * p.length)]; })
    .replace(/\{(\w+)\}/g, (tudo, k) => (Object.hasOwn(valores, k) ? valores[k] : tudo));
}

// Figurinha, só emoji ou só risada não respondem pergunta nenhuma: o fluxo continua esperando.
export function soReacao(texto, rotulo = null) {
  if (rotulo === 'figurinha' && (!texto || /^\[figurinha\]/.test(texto))) return true;
  const t = semAcento(texto).replace(/[^\p{L}\p{N}]+/gu, '');
  return !t || /^(k{2,}|(ha|he|hi|hua|rs)+h?s?)$/.test(t);
}
// Toda vez que a conversa sai do robô, o cliente fica sabendo.
export const SUPORTE = 'Certo! Vou te passar para o nosso *suporte* 🙋 É só aguardar aqui mesmo, que já te respondem.';
const PEDE_EMAIL = {
  primeira: 'Boa! 🧡 Para gerar o seu Pix, me manda o seu *melhor e-mail*?',
  faltou: 'Quase! 😅 Acho que faltou um pedacinho. Me manda o e-mail completo, assim: *nome@gmail.com*',
  porque: 'Só falta o seu *e-mail* 🧡 O Mercado Pago pede para gerar o Pix.\n\nÉ só escrever aqui, assim: *nome@gmail.com*',
};

// Fluxo montado no quadro: cada bloco diz para onde vai em "prox" ('' = termina ali). Sem "prox", vale a ordem da lista.
// Uma volta sem pergunta nem espera mandaria centenas de mensagens de uma vez: devolve o bloco onde isso acontece.
export function voltaSemPausa(passos) {
  const por = new Map(passos.map((p) => [p.id, p])), visto = new Map();
  const vai = (p) => (typeof p.prox !== 'string' || ['pergunta', 'espera', 'humano', 'fim'].includes(p.tipo) ? [] : ['condicao', 'tem_etiqueta', 'sorteio'].includes(p.tipo) ? [p.entao, p.senao] : [p.prox]).map((x) => por.get(x)).filter(Boolean);
  const olhar = (p) => { visto.set(p.id, 1); for (const x of vai(p)) if (visto.get(x.id) === 1) return x; else if (!visto.has(x.id)) { const r = olhar(x); if (r) return r; } visto.set(p.id, 2); return null; };
  for (const p of passos) if (!visto.has(p.id)) { const r = olhar(p); if (r) return r; }
  return null;
}

// Como a mensagem do cliente precisa bater com as palavras do fluxo.
export function casa(regra, texto, palavras) {
  const limpo = (t) => semAcento(t).replace(/[^\p{L}\p{N}]+/gu, ' ').trim(), alvo = limpo(texto);
  if (regra === 'igual') return palavras.some((p) => limpo(p) && alvo === limpo(p));
  if (regra === 'comeca') return palavras.some((p) => limpo(p) && (alvo + ' ').startsWith(limpo(p) + ' '));
  return contemPalavra(texto, palavras);
}

export function criarMotor(db, { avisar = () => {}, buscar = fetch, agora = Date.now, sortear = Math.random, canal = null, lerArquivo = () => null, rastreio = null, linkPagamento = null, pix = null, cobrindo = () => [], versaoGraph = 'v26.0' } = {}) {
  const um = (sql, ...a) => db.prepare(sql).get(...a);
  const todos = (sql, ...a) => db.prepare(sql).all(...a);
  const rodar = (sql, ...a) => db.prepare(sql).run(...a);
  const ocupadas = new Set(), jaTemFluxo = new Set();

  function acharConversa(contatoId, conexaoId) {
    rodar('INSERT OR IGNORE INTO conversas(contato_id,conexao_id,ultima_em) VALUES(?,?,?)', contatoId, conexaoId, agora());
    return um('SELECT * FROM conversas WHERE contato_id=? AND conexao_id=?', contatoId, conexaoId);
  }

  async function chamarCloud(conexao, contato, texto, modelo) {
    const corpo = { messaging_product: 'whatsapp', to: contato.telefone };
    if (modelo) Object.assign(corpo, { type: 'template', template: { name: modelo.nome, language: { code: modelo.idioma } } });
    else Object.assign(corpo, { type: 'text', text: { body: texto, preview_url: true } });
    const r = await buscar(`https://graph.facebook.com/${versaoGraph}/${encodeURIComponent(conexao.phone_id)}/messages`, {
      method: 'POST', signal: AbortSignal.timeout(20000),
      headers: { authorization: `Bearer ${conexao.token}`, 'content-type': 'application/json' },
      body: JSON.stringify(corpo),
    });
    const j = await r.json().catch(() => ({}));
    if (!r.ok) throw new Error(j.error?.message || `A Meta respondeu ${r.status}`);
    return j.messages?.[0]?.id ?? null;
  }

  const rotulo = (mime, figurinha) => figurinha ? '[figurinha]' : `[${{ image: 'imagem', video: 'vídeo', audio: 'áudio' }[String(mime).split('/')[0]] ?? 'documento'}]`;
  async function enviar(conversaId, texto, origem, modelo = null, arquivoId = null, jeito = {}) {
    const conversa = um('SELECT * FROM conversas WHERE id=?', conversaId);
    if (!conversa) throw new Error('Conversa não encontrada');
    const conexao = um('SELECT * FROM conexoes WHERE id=?', conversa.conexao_id);
    const contato = um('SELECT * FROM contatos WHERE id=?', conversa.contato_id);
    const lido = arquivoId ? lerArquivo(arquivoId) : null, midia = lido && { ...lido, ...jeito };
    const visivel = modelo ? `[modelo ${modelo.nome}] ${texto}` : texto || (midia ? rotulo(midia.mime, midia.figurinha) : '');
    // Grava antes de enviar: o aviso de "entregue" pode chegar antes da resposta do envio.
    const externo = conexao.tipo === 'qr' && canal ? await canal.novoId(conexao.id) : null;
    const id = Number(rodar("INSERT INTO mensagens(conversa_id,direcao,texto,status,externo_id,origem,arquivo_id,criado) VALUES(?,'saida',?,'enviando',?,?,?,?)", conversaId, visivel, externo, origem, midia ? arquivoId : null, agora()).lastInsertRowid);
    let erro = null;
    try {
      if (!conexao.ativo) throw new Error('Conexão desligada');
      if (arquivoId && !midia) throw new Error('O arquivo não existe mais');
      if (conexao.tipo === 'qr') {
        if (!canal) throw new Error('WhatsApp desconectado');
        const r = await canal.enviar(conexao.id, { telefone: contato.telefone, jid: conversa.jid, externoId: externo, texto, midia, copiar: jeito?.copiar });
        if (r.jid !== conversa.jid) rodar('UPDATE conversas SET jid=? WHERE id=?', r.jid, conversaId);
      }
      if (conexao.tipo === 'cloud') {
        if (midia) throw new Error('Pela API oficial ainda só dá para enviar texto');
        if (!modelo && (!conversa.ultima_entrada || agora() - conversa.ultima_entrada > JANELA_24H))
          throw new Error('Passou de 24 h da última mensagem do cliente: use um modelo aprovado pela Meta');
        rodar('UPDATE mensagens SET externo_id=? WHERE id=?', await chamarCloud(conexao, contato, texto, modelo), id);
      }
      rodar("UPDATE mensagens SET status='enviada' WHERE id=? AND status='enviando'", id);
    } catch (e) { erro = e.message; rodar("UPDATE mensagens SET status='falhou', erro=? WHERE id=?", erro, id); }
    rodar('UPDATE conversas SET ultima=?, ultima_em=? WHERE id=?', visivel.slice(0, 120), agora(), conversaId);
    avisar('conversa', conversaId);
    return { id, status: erro ? 'falhou' : 'enviada', erro };
  }

  const pararFluxos = (conversaId) =>
    rodar("UPDATE execucoes SET estado='parado' WHERE conversa_id=? AND estado IN('rodando','aguardando')", conversaId);

  // "r12" é uma mensagem pronta; "i5" é um áudio, mídia ou documento da Biblioteca.
  function acharItem(ref) {
    const [, t, id] = /^([ri])(\d+)$/.exec(String(ref ?? '')) ?? []; if (!t) return null;
    if (t === 'r') { const x = um('SELECT * FROM respostas WHERE id=?', Number(id)); return x && { nome: x.atalho, texto: x.texto, arquivo_id: null, jeito: {}, sinal: 'composing' }; }
    const x = um('SELECT * FROM itens WHERE id=?', Number(id)); return x && { nome: x.nome, texto: x.tipo === 'audio' ? '' : x.texto, arquivo_id: x.arquivo_id, jeito: { voz: !!x.voz, unica: !!x.unica }, sinal: x.tipo === 'audio' && x.voz ? 'recording' : 'composing' };
  }
  async function mandarItem(conversaId, ref, usuarioId) {
    const x = acharItem(ref); if (!x) throw new Error('Esse item não está mais na Biblioteca');
    const contato = um('SELECT c.* FROM contatos c JOIN conversas v ON v.contato_id=c.id WHERE v.id=?', conversaId);
    return atenderPessoa(conversaId, montarTexto(x.texto, contato), usuarioId, x.arquivo_id, x.jeito);
  }

  async function iniciarFluxo(fluxoId, conversaId, atraso = 0) {
    const passos = JSON.parse(um('SELECT passos FROM fluxos WHERE id=?', fluxoId)?.passos ?? '[]');
    if (!passos.length) throw new Error('Esse fluxo ainda não tem passos');
    pararFluxos(conversaId);
    const id = Number(rodar("INSERT INTO execucoes(fluxo_id,conversa_id,passo,estado,retomar_em,criado) VALUES(?,?,?,'rodando',?,?)",
      fluxoId, conversaId, passos[0].id, agora() + atraso * 1000, agora()).lastInsertRowid); avisar('conversa', conversaId);
    await continuar(id);
    return id;
  }

  async function continuar(execId) {
    if (ocupadas.has(execId)) return;
    ocupadas.add(execId);
    try {
      for (;;) {
        const ex = um('SELECT * FROM execucoes WHERE id=?', execId);
        if (!ex || ex.estado !== 'rodando' || ex.retomar_em > agora()) return;
        const fluxo = um('SELECT * FROM fluxos WHERE id=?', ex.fluxo_id);
        const passos = JSON.parse(fluxo.passos);
        const i = passos.findIndex((p) => p.id === ex.passo);
        const fim = (estado) => { rodar("UPDATE execucoes SET estado=? WHERE id=? AND estado='rodando'", estado, execId); avisar('fluxos'); avisar('conversa', ex.conversa_id); };
        if (i < 0) return fim('concluido');
        if (ex.total >= MAX_PASSOS) return fim('parado');
        const p = passos[i];
        const quadro = typeof p.prox === 'string', seguinte = quadro ? p.prox || null : passos[i + 1]?.id ?? null;
        const conversa = um('SELECT * FROM conversas WHERE id=?', ex.conversa_id);
        const contato = um('SELECT * FROM contatos WHERE id=?', conversa.contato_id);
        const ir = (passo, quando = agora(), estado = 'rodando') =>
          rodar("UPDATE execucoes SET passo=?, retomar_em=?, estado=?, total=total+1, sinal=NULL, cutuca_em=NULL, cutucoes=0 WHERE id=? AND estado='rodando'", passo, quando, estado, execId);

        const item = p.tipo === 'item' ? acharItem(p.ref) : null;
        if (p.tipo === 'item' && !item) { ir(seguinte); continue; } // apagado da Biblioteca: segue o funil
        const antes = MANDA.has(p.tipo) ? Number(p.antes) || 0 : 0;
        if (antes > 0 && ex.sinal !== `p:${p.id}`) { // espera quieto e, no fim, mostra "digitando" ou "gravando"
          const quieto = p.quieto ? antes : Math.max(0, antes - 15), marcar = (s, seg) => rodar("UPDATE execucoes SET sinal=?, retomar_em=? WHERE id=? AND estado='rodando'", s, agora() + seg * 1000, execId);
          if (quieto && ex.sinal !== `e:${p.id}`) { marcar(p.quieto ? `p:${p.id}` : `e:${p.id}`, quieto); return; }
          const voz = p.tipo === 'midia' && lerArquivo(p.arquivo_id)?.mime === 'audio/ogg';
          if (canal?.presenca && um('SELECT tipo FROM conexoes WHERE id=?', conversa.conexao_id).tipo === 'qr') await canal.presenca(conversa.conexao_id, conversa.jid, item?.sinal ?? (voz ? 'recording' : 'composing')).catch(() => {}); // enfeite: se falhar, a mensagem vai do mesmo jeito
          marcar(`p:${p.id}`, antes - quieto); return;
        }

        if (MANDA.has(p.tipo)) {
          if (canal && um('SELECT tipo FROM conexoes WHERE id=?', conversa.conexao_id).tipo === 'qr' && canal.estado(conversa.conexao_id).estado === 'caiu') { // espera voltar
            rodar("UPDATE execucoes SET retomar_em=? WHERE id=? AND estado='rodando'", agora() + 15e3, execId); return;
          }
          const r = await enviar(conversa.id, montarTexto((item ? item.texto : p.texto) ?? '', contato, ex.resposta), 'fluxo', null, item ? item.arquivo_id : ['midia', 'figurinha'].includes(p.tipo) ? p.arquivo_id : null, item?.jeito ?? (p.tipo === 'figurinha' ? { figurinha: lerArquivo(p.arquivo_id)?.mime === 'image/webp' } : p.tipo === 'chave' ? { copiar: { botao: 'Copiar chave Pix', codigo: String(p.chave).trim() } } : {}));
          if (r.status === 'falhou') return fim('parado');
          if (p.tipo === 'chave') await enviar(conversa.id, String(p.chave).trim(), 'fluxo'); // a chave sozinha, para quem não vê o botão
          ir(seguinte, agora(), p.tipo === 'pergunta' ? 'aguardando' : 'rodando');
          const limite = p.tipo === 'pergunta' ? Number(p.limite) || 0 : 0;
          rodar('UPDATE execucoes SET vence_em=?, vence_passo=?, sinal=? WHERE id=?', limite > 0 ? agora() + limite * 6e4 : null, limite > 0 ? p.semresposta || (quadro ? null : seguinte) : null, p.tipo === 'pergunta' ? `q:${p.id}` : null, execId);
        } else if (p.tipo === 'espera') {
          const de = Math.max(1, Number(p.segundos) || 1), ate = Math.max(de, Number(p.ate) || 0); // com "até", sorteia um tempo entre os dois
          ir(seguinte, agora() + Math.round((de + sortear() * (ate - de)) * 1000));
        } else if (p.tipo === 'condicao') {
          ir((contemPalavra(ex.resposta, lista(p.palavras)) ? p.entao : p.senao) || seguinte);
        } else if (p.tipo === 'tem_etiqueta') {
          ir((um('SELECT 1 FROM contato_etiquetas WHERE contato_id=? AND etiqueta_id=?', contato.id, Number(p.etiqueta_id) || 0) ? p.entao : p.senao) || seguinte);
        } else if (p.tipo === 'sorteio') {
          ir((sortear() * 100 < Number(p.chance ?? 50) ? p.entao : p.senao) || seguinte);
        } else if (p.tipo === 'etiqueta') {
          if (um('SELECT 1 FROM etiquetas WHERE id=?', Number(p.etiqueta_id)))
            rodar('INSERT OR IGNORE INTO contato_etiquetas VALUES(?,?)', contato.id, Number(p.etiqueta_id));
          avisar('contatos');
          ir(seguinte);
        } else if (p.tipo === 'venda') {
          registrarVenda(contato.id, Number(p.produto_id), 'pendente', conversa.conexao_id); ir(seguinte);
        } else if (p.tipo === 'cobrar') {
          if (pix?.ligado() && !contato.email) { // o Pix precisa do e-mail de quem paga: pega da última resposta ou pergunta uma vez
            const achou = acharEmail(ex.resposta), perguntou = ex.sinal === `email:${p.id}`;
            if (achou) {
              rodar('UPDATE contatos SET email=? WHERE id=?', achou, contato.id); contato.email = achou; avisar('contatos');
              if (perguntou && rodar("UPDATE conversas SET status='aberta' WHERE id=? AND status='humano'", conversa.id).changes) avisar('conversa', conversa.id);
            } else if (perguntou) { // respondeu outra coisa: tira a dúvida ou lembra, mas nunca desiste do e-mail
              const t = semAcento(ex.resposta), tentou = /@|arroba|gmail|hotmail|outlook|yahoo|icloud/.test(t), semEmail = /\b(nao (tenho|uso)|sem) (um |nenhum )?e-?\s?mail/.test(t);
              const fala = tentou ? PEDE_EMAIL.faltou : null, sobreEmail = !semEmail && /\be-?\s?mail/.test(t); // "meu e-mail é": o endereço vem na próxima
              const desvio = !fala && !sobreEmail && (p.desvios ?? []).find(([palavras, passo]) => contemPalavra(ex.resposta, lista(palavras)) && passos.some((x) => x.id === passo));
              if (desvio) { ir(desvio[1]); continue; }
              const cansou = ex.cutucoes >= 3; // já lembrou bastante: chama uma pessoa, mas o e-mail ainda gera o Pix se chegar
              rodar("UPDATE execucoes SET estado='aguardando', total=total+1, vence_em=?, vence_passo=NULL, cutuca_em=?, cutucoes=cutucoes+? WHERE id=? AND estado='rodando'", agora() + 7 * 864e5, fala || cansou ? null : agora() + LEMBRAR, fala && !cansou ? 1 : 0, execId);
              if (cansou) { // avisa uma vez só
                if (rodar("UPDATE conversas SET status='humano' WHERE id=? AND status<>'humano'", conversa.id).changes) { avisar('conversa', conversa.id); await enviar(conversa.id, `${SUPORTE}\n\nSe quiser continuar com o Pix, é só me mandar o seu *e-mail* que eu gero na hora 🧡`, 'fluxo'); }
              }
              else if (fala) await enviar(conversa.id, fala, 'fluxo');
              return;
            } else {
              const q = await enviar(conversa.id, PEDE_EMAIL.primeira, 'fluxo'); if (q.status === 'falhou') return fim('parado');
              rodar("UPDATE execucoes SET estado='aguardando', sinal=?, total=total+1, vence_em=?, vence_passo=NULL WHERE id=? AND estado='rodando'", `email:${p.id}`, agora() + 7 * 864e5, execId); return;
            }
          }
          const r = await cobrar(conversa.id, Number(p.produto_id), montarTexto(p.texto ?? '', contato, ex.resposta), 'fluxo').catch((e) => ({ status: 'falhou', erro: e.message }));
          if (r.status === 'falhou') { // sem link não dá para vender: uma pessoa assume
            rodar("UPDATE conversas SET status='humano' WHERE id=?", conversa.id); avisar('conversa', conversa.id); console.error('link de pagamento:', r.erro); fim('parado'); await enviar(conversa.id, SUPORTE, 'fluxo'); return;
          }
          ir(seguinte);
        } else if (p.tipo === 'etapa') {
          if (um('SELECT 1 FROM etapas WHERE id=?', Number(p.etapa_id)))
            rodar('UPDATE contatos SET etapa_id=? WHERE id=?', Number(p.etapa_id), contato.id);
          avisar('contatos'); ir(seguinte);
        } else if (p.tipo === 'humano') {
          rodar("UPDATE conversas SET status='humano' WHERE id=?", conversa.id);
          avisar('conversa', conversa.id);
          return fim('concluido');
        } else return fim('concluido');
      }
    } finally { ocupadas.delete(execId); }
  }

  // Ordem de valor: nome editado aqui > agenda do celular > nome do perfil > número.
  function nomear(conexaoId, lista) {
    const gravar = db.prepare('INSERT INTO wa_nomes VALUES(?,?,?,?) ON CONFLICT(conexao_id,chave) DO UPDATE SET nome=excluded.nome, agenda=excluded.agenda WHERE excluded.agenda>=wa_nomes.agenda');
    const mudar = db.prepare("UPDATE contatos SET nome=?, nome_de=? WHERE (telefone=? OR id IN(SELECT contato_id FROM conversas WHERE jid=? AND conexao_id=?)) AND COALESCE(nome_de,'')<>'manual' AND (?=1 OR nome=telefone OR nome_de='perfil')");
    let n = 0; db.exec('BEGIN');
    try {
      for (const x of lista) for (const k of x.chaves) { gravar.run(conexaoId, k, x.nome, x.agenda ? 1 : 0); n += Number(mudar.run(x.nome, x.agenda ? 'agenda' : 'perfil', k, k, conexaoId, x.agenda ? 1 : 0).changes); }
      if (lista.some((x) => x.agenda)) rodar('UPDATE conexoes SET agenda_em=? WHERE id=?', agora(), conexaoId);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    if (n) avisar('conversas');
  }
  function usarNomeSalvo(conexaoId, contato, jid) {
    const s = um('SELECT nome,agenda FROM wa_nomes WHERE conexao_id=? AND chave IN(?,?) ORDER BY agenda DESC LIMIT 1', conexaoId, contato.telefone, jid ?? '');
    if (s && contato.nome_de !== 'manual' && (s.agenda || contato.nome === contato.telefone)) rodar('UPDATE contatos SET nome=?, nome_de=? WHERE id=?', s.nome, s.agenda ? 'agenda' : 'perfil', contato.id);
  }

  async function receber({ conexaoId, telefone, nome, texto, externoId = null, anuncio = null, jid = null, rotulo: rot = null, baixar = null, deMim = false, antiga = false, quando = 0 }) {
    const hora = antiga && quando ? quando : agora();
    telefone = soDigitos(telefone);
    if (jid) {
      const dono = um('SELECT c.* FROM conversas v JOIN contatos c ON c.id=v.contato_id WHERE v.jid=? AND v.conexao_id=?', jid, conexaoId);
      if (!telefone) telefone = dono?.telefone ?? soDigitos(jid.split('@')[0]); // número escondido pelo WhatsApp
      else if (dono && dono.telefone !== telefone) rodar('UPDATE OR IGNORE contatos SET telefone=? WHERE id=?', telefone, dono.id);
    }
    if (telefone.length < 8) throw new Error('Telefone inválido');
    if (externoId && um('SELECT 1 FROM mensagens WHERE externo_id=?', externoId)) return null; // a Meta reenvia webhooks
    let campanhaId = null;
    if (anuncio?.id) {
      rodar('INSERT OR IGNORE INTO campanhas(nome,anuncio_id) VALUES(?,?)', anuncio.titulo || `Anúncio ${anuncio.id}`, String(anuncio.id));
      campanhaId = um('SELECT id FROM campanhas WHERE anuncio_id=?', String(anuncio.id)).id;
    }
    // Veio pelo link rastreado: o código na mensagem diz de qual anúncio.
    const clique = deMim ? null : rastreio?.achar(texto, um('SELECT id FROM contatos WHERE telefone=?', telefone)?.id ?? null) ?? null; campanhaId ??= clique?.campanha ?? null;
    const etapa = um('SELECT id FROM etapas ORDER BY ordem,id LIMIT 1')?.id ?? null;
    const criado = rodar('INSERT OR IGNORE INTO contatos(nome,telefone,etapa_id,consentimento,campanha_id,ctwa_clid,criado) VALUES(?,?,?,0,?,?,?)',
      nome || telefone, telefone, etapa, campanhaId, anuncio?.clid ?? null, agora()).changes > 0;
    const contato = um('SELECT * FROM contatos WHERE telefone=?', telefone);
    if (!criado && campanhaId) rodar('UPDATE contatos SET campanha_id=?, ctwa_clid=? WHERE id=?', campanhaId, anuncio?.clid ?? null, contato.id);
    if (clique) rastreio.usar(clique, contato.id);
    const conversa = acharConversa(contato.id, conexaoId);
    // Contato antigo que veio por um anúncio passa a ser lead: entra no CRM e o robô pode atender.
    if (campanhaId && contato.importado) {
      rodar('UPDATE contatos SET importado=0, etapa_id=COALESCE(etapa_id,?), criado=? WHERE id=?', etapa, agora(), contato.id);
      rodar("UPDATE conversas SET status='aberta' WHERE id=?", conversa.id); conversa.status = 'aberta'; conversa.ultima_entrada = null;
    }
    if (jid && conversa.jid !== jid) rodar('UPDATE conversas SET jid=? WHERE id=?', jid, conversa.id);
    if (nome && contato.nome === contato.telefone) rodar("UPDATE contatos SET nome=?, nome_de='perfil' WHERE id=?", nome, contato.id);
    usarNomeSalvo(conexaoId, um('SELECT * FROM contatos WHERE id=?', contato.id), jid);
    let arquivo = null;
    if (baixar) { try { arquivo = await baixar(); } catch (e) { console.error('mídia recebida:', e.message); } }
    if (rot && !texto) texto = `[${rot}]${arquivo ? '' : ' veja no celular'}`;
    if (deMim) { // a pessoa respondeu pelo celular: o robô sai de cena
      if (rodar("INSERT OR IGNORE INTO mensagens(conversa_id,direcao,texto,status,externo_id,origem,arquivo_id,criado) VALUES(?,'saida',?,'enviada',?,'celular',?,?)", conversa.id, texto, externoId, arquivo, hora).changes) {
        pararFluxos(conversa.id);
        rodar("UPDATE conversas SET ultima=?, ultima_em=?, nao_lidas=0, status='humano' WHERE id=?", texto.slice(0, 120), agora(), conversa.id);
        avisar('conversa', conversa.id);
      }
      return conversa.id;
    }
    const primeira = !conversa.ultima_entrada;
    rodar("INSERT INTO mensagens(conversa_id,direcao,texto,status,externo_id,origem,arquivo_id,criado) VALUES(?,'entrada',?,'recebida',?,'cliente',?,?)", conversa.id, texto, externoId, arquivo, hora);
    rodar("UPDATE conversas SET nao_lidas=nao_lidas+1, ultima=?, ultima_em=?, ultima_entrada=?, status=CASE WHEN status='fechada' THEN 'aberta' ELSE status END WHERE id=?",
      texto.slice(0, 120), agora(), agora(), conversa.id);
    avisar('conversa', conversa.id);

    if (PEDIU_SAIDA.test(texto.trim())) {
      pararFluxos(conversa.id);
      rodar('UPDATE contatos SET consentimento=0 WHERE id=?', contato.id);
      rodar("UPDATE disparo_itens SET status='pulado', erro='Pediu para sair' WHERE contato_id=? AND status='fila'", contato.id);
      rodar("DELETE FROM agendadas WHERE status='fila' AND conversa_id IN(SELECT id FROM conversas WHERE contato_id=?)", contato.id);
      await enviar(conversa.id, 'Tudo certo, você não vai mais receber nossas mensagens de divulgação.', 'sistema');
      return conversa.id;
    }
    if (antiga) return conversa.id; // chegou enquanto estava desligado: mostra, mas o robô não responde atrasado
    const esperando = um("SELECT * FROM execucoes WHERE conversa_id=? AND estado='aguardando' ORDER BY id DESC", conversa.id);
    if (esperando && soReacao(texto, rot)) { // não gasta a resposta: se nada vier em seguida, o fluxo lembra a pessoa
      if (esperando.cutucoes < (esperando.sinal?.startsWith('email:') ? 3 : 1)) rodar("UPDATE execucoes SET cutuca_em=? WHERE id=? AND estado='aguardando'", agora() + LEMBRAR, esperando.id);
      return conversa.id;
    }
    if (esperando) {
      rodar("UPDATE execucoes SET estado='rodando', resposta=?, retomar_em=?, vence_em=NULL, cutuca_em=NULL WHERE id=?", texto, agora(), esperando.id);
      await continuar(esperando.id);
      return conversa.id;
    }
    if (um("SELECT 1 FROM execucoes WHERE conversa_id=? AND estado='rodando'", conversa.id)) return conversa.id;
    const comPessoa = conversa.status === 'humano'; // você assumiu: o robô só entra se o cliente mandar exatamente a palavra-chave
    // "uma vez por cliente": quem já passou pelo funil não recebe tudo de novo
    // número reserva no lugar do que caiu: atende com os fluxos dele, e quem parou no meio pode recomeçar por aqui
    const cobre = cobrindo(conexaoId), ativos = todos(`SELECT * FROM fluxos f WHERE ativo=1 AND (conexao_id IS NULL OR conexao_id=?${' OR conexao_id=?'.repeat(cobre.length)}) AND NOT(uma_vez=1 AND EXISTS(SELECT 1 FROM execucoes e JOIN conversas v ON v.id=e.conversa_id WHERE e.fluxo_id=f.id AND ${cobre.length ? 'v.id' : 'v.contato_id'}=?)) ORDER BY id`, conexaoId, ...cobre, cobre.length ? conversa.id : contato.id);
    const fluxo = ativos.find((f) => f.gatilho === 'palavra' && (!comPessoa || f.regra === 'igual') && casa(f.regra, texto, lista(f.palavras)))
      ?? (primeira && !comPessoa ? ativos.find((f) => f.gatilho === 'primeira') : null);
    if (fluxo && comPessoa) rodar("UPDATE conversas SET status='aberta' WHERE id=?", conversa.id);
    if (fluxo) await iniciarFluxo(fluxo.id, conversa.id, fluxo.atraso);
    return conversa.id;
  }

  // Venda iniciada e venda aprovada são a mesma linha: a pendente vira paga, sem contar em dobro.
  function registrarVenda(contatoId, produtoId, status, conexaoId) {
    const p = um('SELECT * FROM produtos WHERE id=?', produtoId || 0); if (!p) return false;
    const c = um('SELECT campanha_id FROM contatos WHERE id=?', contatoId), pend = um("SELECT id FROM vendas WHERE contato_id=? AND produto_id=? AND status='pendente' ORDER BY id DESC", contatoId, p.id);
    if (status === 'pendente' && pend) return false;
    if (status === 'paga' && pend) rodar("UPDATE vendas SET status='paga' WHERE id=?", pend.id);
    else {
      if (status === 'paga' && um("SELECT 1 FROM vendas WHERE contato_id=? AND produto_id=? AND status='paga' AND criado>?", contatoId, p.id, agora() - 864e5)) return false; // a plataforma reenvia avisos
      rodar('INSERT INTO vendas(contato_id,produto_id,campanha_id,conexao_id,valor,moeda,status,criado) VALUES(?,?,?,?,?,?,?,?)', contatoId, p.id, c?.campanha_id ?? null, conexaoId, p.preco, p.moeda, status, agora());
    }
    const pago = status === 'paga' && um("SELECT id FROM etapas WHERE nome='Pago'"); if (pago) rodar('UPDATE contatos SET etapa_id=? WHERE id=?', pago.id, contatoId);
    avisar('vendas'); return true;
  }

  // Webhook de venda (Kirvano, Cakto, Hotmart...): cada plataforma usa um formato, então procuramos os campos.
  async function gancho(g, dados) {
    const bruto = JSON.stringify(dados);
    if (g.filtro && !semAcento(bruto).includes(semAcento(g.filtro))) return { ignorado: 'filtro' };
    const procurar = (o, re, nivel = 0) => {
      if (!o || typeof o !== 'object' || nivel > 6) return null;
      for (const [k, v] of Object.entries(o)) if (re.test(k) && ['string', 'number'].includes(typeof v) && String(v).trim()) return String(v).trim();
      const filhos = Object.entries(o).sort(([a], [b]) => Number(/buyer|customer|client|comprador/i.test(b)) - Number(/buyer|customer|client|comprador/i.test(a)));
      for (const [, v] of filhos) { const x = procurar(v, re, nivel + 1); if (x) return x; }
      return null;
    };
    let tel = soDigitos(procurar(dados, /^(phone|telefone|celular|mobile|whatsapp|phone_?number|mobile_?phone|checkout_?phone|cellphone)$/i));
    if (tel.length < 8) return { ignorado: 'sem telefone' };
    if (tel.length <= 11 && !(g.ddi !== '55' && tel.startsWith(g.ddi))) tel = g.ddi + tel;
    const base = [dados?.customer, dados?.buyer, dados?.data?.customer, dados?.data?.buyer, dados?.cliente].find((x) => x && typeof x === 'object') ?? dados;
    const nome = procurar(base, /^(full_?name|name|nome|first_?name)$/i) ?? tel;
    rodar('INSERT OR IGNORE INTO contatos(nome,telefone,etapa_id,criado) VALUES(?,?,?,?)', nome, tel, um('SELECT id FROM etapas ORDER BY ordem,id LIMIT 1')?.id ?? null, agora());
    const conversa = acharConversa(um('SELECT id FROM contatos WHERE telefone=?', tel).id, g.conexao_id);
    const venda = g.registrar && g.produto_id ? registrarVenda(conversa.contato_id, g.produto_id, g.registrar, g.conexao_id) : false;
    if (venda && g.registrar === 'paga') jaTemFluxo.add(conversa.contato_id); // o webhook já escolheu o fluxo desta venda
    try { await iniciarFluxo(g.fluxo_id, conversa.id); } catch (e) { return { conversa: conversa.id, venda, erroFluxo: e.message }; }
    return { conversa: conversa.id, venda };
  }

  // Conversas que já existiam no celular: aparecem para ler e responder, mas ficam fora do CRM, das métricas e do robô.
  function importar(conexaoId, lista) {
    db.exec('BEGIN');
    try {
      for (const x of lista) {
        if (x.telefone.length < 8 || !x.msgs.length) continue;
        let c = um('SELECT * FROM contatos WHERE telefone=?', x.telefone) ?? um('SELECT c.* FROM conversas v JOIN contatos c ON c.id=v.contato_id WHERE v.jid=? AND v.conexao_id=?', x.jid, conexaoId);
        if (!c) { rodar('INSERT INTO contatos(nome,telefone,importado,criado) VALUES(?,?,1,?)', x.nome || x.telefone, x.telefone, x.msgs[0].quando); c = um('SELECT * FROM contatos WHERE telefone=?', x.telefone); }
        else if (x.nome && c.nome === c.telefone) rodar('UPDATE contatos SET nome=? WHERE id=?', x.nome, c.id);
        const nova = rodar("INSERT OR IGNORE INTO conversas(contato_id,conexao_id,jid,status,nao_lidas,ultima_em) VALUES(?,?,?,'humano',?,0)", c.id, conexaoId, x.jid, x.naoLidas).changes > 0;
        const v = um('SELECT * FROM conversas WHERE contato_id=? AND conexao_id=?', c.id, conexaoId);
        if (!nova && !v.jid) rodar('UPDATE conversas SET jid=? WHERE id=?', x.jid, v.id);
        for (const m of x.msgs) rodar("INSERT OR IGNORE INTO mensagens(conversa_id,direcao,texto,status,externo_id,origem,criado) VALUES(?,?,?,?,?,'historico',?)", v.id, m.deMim ? 'saida' : 'entrada', m.texto, m.deMim ? 'enviada' : 'recebida', m.id, m.quando);
        usarNomeSalvo(conexaoId, um('SELECT * FROM contatos WHERE id=?', c.id), x.jid);
        const u = x.msgs.at(-1), ent = x.msgs.findLast((m) => !m.deMim);
        if (u.quando >= v.ultima_em) rodar('UPDATE conversas SET ultima=?, ultima_em=? WHERE id=?', u.texto.slice(0, 120), u.quando, v.id);
        if (ent) rodar('UPDATE conversas SET ultima_entrada=MAX(COALESCE(ultima_entrada,0),?) WHERE id=?', ent.quando, v.id);
      }
      rodar('UPDATE conexoes SET historico_em=? WHERE id=?', agora(), conexaoId);
      db.exec('COMMIT');
    } catch (e) { db.exec('ROLLBACK'); throw e; }
    avisar('conversas');
  }

  // Só etiqueta colocada por uma pessoa inicia fluxo: etiqueta posta por fluxo não chama outro, para não virar roda sem fim.
  async function recebeuEtiqueta(contatoId, etiquetaId) {
    const f = um(`SELECT * FROM fluxos f WHERE ativo=1 AND gatilho='etiqueta' AND palavras=? AND EXISTS(SELECT 1 FROM conversas y WHERE y.contato_id=? AND (f.conexao_id IS NULL OR f.conexao_id=y.conexao_id)) AND NOT(uma_vez=1 AND EXISTS(SELECT 1 FROM execucoes e JOIN conversas x ON x.id=e.conversa_id WHERE e.fluxo_id=f.id AND x.contato_id=?)) ORDER BY id LIMIT 1`, String(etiquetaId), contatoId, contatoId);
    if (!f) return false;
    const v = um('SELECT id FROM conversas WHERE contato_id=? AND (? IS NULL OR conexao_id=?) ORDER BY ultima_em DESC LIMIT 1', contatoId, f.conexao_id, f.conexao_id);
    await iniciarFluxo(f.id, v.id); return true;
  }
  // Venda aprovada: começa o fluxo do produto; sem um só dele, o que vale para qualquer produto.
  const fluxoDaVenda = (venda) => um(`SELECT f.id,v.id conversa FROM fluxos f JOIN conversas v ON v.contato_id=? AND (f.conexao_id IS NULL OR f.conexao_id=v.conexao_id)
      WHERE f.ativo=1 AND f.gatilho='venda' AND f.palavras IN('',?) AND NOT(f.uma_vez=1 AND EXISTS(SELECT 1 FROM execucoes e JOIN conversas x ON x.id=e.conversa_id WHERE e.fluxo_id=f.id AND x.contato_id=v.contato_id))
      ORDER BY f.palavras='', f.id, v.conexao_id IS ? DESC, v.ultima_em DESC LIMIT 1`, venda.contato_id, String(venda.produto_id ?? ''), venda.conexao_id);
  // Pix caiu: para os lembretes e confirma. Se há um fluxo de "venda aprovada", quem responde é ele.
  async function pixPago(venda, conversaId) {
    if (!conversaId || !um('SELECT 1 FROM conversas WHERE id=?', conversaId) || fluxoDaVenda(venda)) return;
    rodar("UPDATE conversas SET status='humano' WHERE id=?", conversaId); const p = um('SELECT nome FROM produtos WHERE id=?', venda.produto_id);
    await enviar(conversaId, `${montarTexto('🎉 *Pagamento confirmado, {nome}!*', um('SELECT * FROM contatos WHERE id=?', venda.contato_id))}\n\n${p ? `${pedidoTxt(p.nome, venda.valor)}\n\n` : ''}Obrigado pela confiança! 🧡\nJá vou te mandar o acesso por aqui.`, 'sistema');
  }
  async function vendeu(venda) {
    if (!venda.contato_id || jaTemFluxo.delete(venda.contato_id)) return false;
    const f = fluxoDaVenda(venda);
    if (!f) return false;
    await iniciarFluxo(f.id, f.conversa); return true;
  }

  // Manda o link de pagamento e deixa a venda aguardando.
  async function cobrar(conversaId, produtoId, texto, origem = 'atendente') {
    if (pix?.ligado()) { // a primeira mensagem leva o botão de copiar; o código vai também em texto, para quem não vê o botão
      const v = um('SELECT v.*,c.email FROM conversas v JOIN contatos c ON c.id=v.contato_id WHERE v.id=?', conversaId), x = await pix.gerar({ conversaId, contatoId: v.contato_id, produtoId, email: v.email });
      registrarVenda(v.contato_id, produtoId, 'pendente', v.conexao_id); const pend = um("SELECT id FROM vendas WHERE contato_id=? AND produto_id=? AND status='pendente' AND pag_pedido IS NULL ORDER BY id DESC", v.contato_id, produtoId); if (pend) pix.ligarVenda(x.id, pend.id);
      const como = comoPagar(um('SELECT nome FROM produtos WHERE id=?', produtoId).nome, x.valor);
      const r = await enviar(conversaId, texto.includes('{link}') ? texto.replaceAll('{link}', () => como) : `${texto}\n\n${como}`.trim(), origem, null, null, { copiar: { botao: 'Copiar código Pix', codigo: x.codigo } });
      return r.status === 'falhou' ? r : enviar(conversaId, x.codigo, origem);
    }
    if (!linkPagamento) throw new Error('Os pagamentos não estão ligados');
    const v = um('SELECT * FROM conversas WHERE id=?', conversaId), l = linkPagamento(produtoId, conversaId);
    const r = await enviar(conversaId, texto.includes('{link}') ? texto.replaceAll('{link}', l) : `${texto}\n\n${l}`.trim(), origem);
    if (r.status !== 'falhou') registrarVenda(v.contato_id, produtoId, 'pendente', v.conexao_id);
    return r;
  }

  async function atenderPessoa(conversaId, texto, usuarioId, arquivoId = null, jeito = {}) {
    pararFluxos(conversaId); // quando a pessoa assume, o robô para
    rodar("UPDATE conversas SET status='humano', atendente_id=?, nao_lidas=0 WHERE id=?", usuarioId, conversaId);
    return enviar(conversaId, texto, 'atendente', null, arquivoId, jeito);
  }

  function criarDisparo(d) {
    const filtros = ['c.consentimento=1'], args = [];
    if (d.etiqueta_id) { filtros.push('EXISTS(SELECT 1 FROM contato_etiquetas x WHERE x.contato_id=c.id AND x.etiqueta_id=?)'); args.push(d.etiqueta_id); }
    if (d.etapa_id) { filtros.push('c.etapa_id=?'); args.push(d.etapa_id); }
    const alvos = todos(`SELECT c.id FROM contatos c WHERE ${filtros.join(' AND ')}`, ...args);
    if (!alvos.length) throw new Error('Nenhum contato com autorização nesse filtro');
    db.exec('BEGIN');
    try {
      const id = Number(rodar("INSERT INTO disparos(nome,conexao_id,texto,modelo,idioma,etiqueta_id,etapa_id,intervalo,arquivo_id,status,criado) VALUES(?,?,?,?,?,?,?,?,?,'pausado',?)",
        d.nome, d.conexao_id, d.texto, d.modelo || '', d.idioma || 'pt_BR', d.etiqueta_id || null, d.etapa_id || null, Math.max(um('SELECT tipo FROM conexoes WHERE id=?', d.conexao_id).tipo === 'qr' ? 15 : 5, d.intervalo || 30), d.arquivo_id || null, agora()).lastInsertRowid);
      for (const a of alvos) rodar('INSERT INTO disparo_itens(disparo_id,contato_id) VALUES(?,?)', id, a.id);
      db.exec('COMMIT');
      return { id, total: alvos.length };
    } catch (e) { db.exec('ROLLBACK'); throw e; }
  }

  async function passoDisparo(d) {
    const item = um("SELECT * FROM disparo_itens WHERE disparo_id=? AND status='fila' ORDER BY id LIMIT 1", d.id);
    if (!item) { rodar("UPDATE disparos SET status='concluido' WHERE id=?", d.id); avisar('disparos'); return; }
    const x = um('SELECT * FROM conexoes WHERE id=?', d.conexao_id);
    if (x.tipo === 'qr') {
      const e = canal?.estado(x.id) ?? { estado: 'desligado' };
      const parar = (aviso) => { rodar("UPDATE disparos SET status='pausado', aviso=? WHERE id=?", aviso, d.id); avisar('disparos'); };
      const adiar = (aviso, ate) => { rodar('UPDATE disparos SET proximo_em=?, aviso=? WHERE id=?', ate, aviso, d.id); avisar('disparos'); };
      if (e.trava) return parar('O WhatsApp restringiu novas conversas neste número. Não insista: espere a restrição acabar.');
      if (e.estado === 'desligado') return parar(e.erro || 'WhatsApp desconectado. Leia o QR em Conexões.');
      if (e.estado !== 'conectado') return adiar('Esperando o WhatsApp reconectar', agora() + 15e3);
      const dia = Math.floor((agora() - 3 * 3600e3) / 864e5) * 864e5 + 3 * 3600e3;
      const hoje = um("SELECT COUNT(*) n FROM mensagens m JOIN conversas v ON v.id=m.conversa_id WHERE v.conexao_id=? AND m.origem='disparo' AND m.criado>=?", x.id, dia).n;
      if (hoje >= x.limite_dia) return adiar(`Limite de ${x.limite_dia} por dia atingido. Continua amanhã às 9h.`, dia + 864e5 + 9 * 3600e3);
    }
    rodar('UPDATE disparos SET proximo_em=?, aviso=NULL WHERE id=?', agora() + d.intervalo * 1000, d.id);
    const contato = um('SELECT * FROM contatos WHERE id=?', item.contato_id);
    if (!contato.consentimento) rodar("UPDATE disparo_itens SET status='pulado', erro='Sem autorização' WHERE id=?", item.id);
    else {
      rodar("UPDATE disparo_itens SET status='enviando' WHERE id=?", item.id); // se cair no meio, não envia em dobro
      const conversa = acharConversa(contato.id, d.conexao_id);
      const r = await enviar(conversa.id, montarTexto(d.texto, contato), 'disparo', d.modelo ? { nome: d.modelo, idioma: d.idioma } : null, d.arquivo_id);
      rodar('UPDATE disparo_itens SET status=?, erro=? WHERE id=?', r.status, r.erro, item.id);
      const ult = todos("SELECT status FROM disparo_itens WHERE disparo_id=? AND status IN('enviada','falhou') ORDER BY id DESC LIMIT 5", d.id);
      if (ult.length === 5 && ult.every((i) => i.status === 'falhou')) rodar("UPDATE disparos SET status='pausado', aviso='Parei depois de 5 falhas seguidas. Confira os números e a conexão.' WHERE id=?", d.id);
    }
    avisar('disparos');
  }

  async function passoAgendada(a) {
    const fim = (status, erro) => { rodar('UPDATE agendadas SET status=?, erro=? WHERE id=?', status, erro, a.id); avisar('agendadas'); };
    const v = um('SELECT v.*,x.tipo FROM conversas v JOIN conexoes x ON x.id=v.conexao_id WHERE v.id=?', a.conversa_id);
    if (agora() - a.quando > 6 * 3600e3) return fim('falhou', 'O ScalaBot estava desligado nessa hora');
    if (v.tipo === 'qr' && canal?.estado(v.conexao_id).estado === 'caiu') return; // espera voltar
    rodar("UPDATE agendadas SET status='enviando' WHERE id=?", a.id); // se cair no meio, não envia em dobro
    if (a.fluxo_id) { try { await iniciarFluxo(a.fluxo_id, v.id); return fim('enviada', null); } catch (x) { return fim('falhou', x.message); } }
    const x = a.ref ? acharItem(a.ref) : null; if (a.ref && !x) return fim('falhou', 'Esse item não está mais na Biblioteca');
    const e = await enviar(v.id, montarTexto(x ? x.texto : a.texto, um('SELECT * FROM contatos WHERE id=?', v.contato_id)), 'atendente', null, x?.arquivo_id ?? null, x?.jeito);
    fim(e.status, e.erro);
  }

  // A pessoa mandou figurinha (ou algo que não responde) e parou por aí.
  async function cutucar(ex) {
    const v = um('SELECT v.*,x.tipo FROM conversas v JOIN conexoes x ON x.id=v.conexao_id WHERE v.id=?', ex.conversa_id), marcar = (em, n) => rodar("UPDATE execucoes SET cutuca_em=?, cutucoes=cutucoes+? WHERE id=? AND estado='aguardando'", em, n, ex.id).changes;
    if (v.tipo === 'qr' && canal?.estado(v.conexao_id).estado === 'caiu') return marcar(agora() + 15e3, 0); // espera voltar
    if (ex.sinal?.startsWith('email:')) { if (marcar(null, 1)) await enviar(v.id, PEDE_EMAIL.porque, 'fluxo'); return; }
    const passos = JSON.parse(um('SELECT passos FROM fluxos WHERE id=?', ex.fluxo_id).passos), i = passos.findIndex((p) => p.id === ex.passo), p = ex.sinal?.startsWith('q:') ? passos.find((x) => x.id === ex.sinal.slice(2)) : passos[(i < 0 ? passos.length : i) - 1];
    if (!String(p?.texto ?? '').includes('?')) return marcar(null, 0); // recado sem pergunta: não precisa cobrar resposta
    if (marcar(null, 1)) await enviar(v.id, 'Haha 😄 Me responde *por escrito* aqui, que eu já continuo com você!', 'fluxo');
  }

  let girando = false;
  async function girar() {
    if (girando) return;
    girando = true;
    try {
      rodar("UPDATE execucoes SET estado='rodando', passo=vence_passo, resposta='', retomar_em=?, vence_em=NULL, cutuca_em=NULL WHERE estado='aguardando' AND vence_em<=?", agora(), agora()); // ninguém respondeu no prazo
      for (const e of todos("SELECT * FROM execucoes WHERE estado='aguardando' AND cutuca_em<=?", agora()))
        await cutucar(e).catch((x) => console.error('lembrete', e.id, x.message));
      for (const e of todos("SELECT id FROM execucoes WHERE estado='rodando' AND retomar_em<=?", agora()))
        await continuar(e.id).catch((x) => console.error('fluxo', e.id, x.message));
      for (const a of todos("SELECT * FROM agendadas WHERE status='fila' AND quando<=? ORDER BY quando LIMIT 5", agora()))
        await passoAgendada(a).catch((x) => console.error('agendada', a.id, x.message));
      for (const d of todos("SELECT * FROM disparos WHERE status='rodando' AND proximo_em<=?", agora()))
        await passoDisparo(d).catch((x) => console.error('disparo', d.id, x.message));
    } finally { girando = false; }
  }

  return { acharItem, mandarItem, vendeu, pixPago, cobrar, recebeuEtiqueta, gancho, nomear, importar, receber, enviar, atenderPessoa, iniciarFluxo, pararFluxos, criarDisparo, girar, acharConversa };
}
