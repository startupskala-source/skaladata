import { DatabaseSync } from 'node:sqlite';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';

export function abrirBanco(arquivo) {
  if (arquivo !== ':memory:') mkdirSync(dirname(arquivo), { recursive: true });
  const db = new DatabaseSync(arquivo);
  db.exec(`
  PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
  CREATE TABLE IF NOT EXISTS usuarios(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, email TEXT NOT NULL UNIQUE, senha TEXT NOT NULL, papel TEXT NOT NULL DEFAULT 'atendente', criado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS sessoes(token TEXT PRIMARY KEY, usuario_id INTEGER NOT NULL REFERENCES usuarios(id) ON DELETE CASCADE, expira INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS config(chave TEXT PRIMARY KEY, valor TEXT);
  CREATE TABLE IF NOT EXISTS conexoes(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, tipo TEXT NOT NULL, phone_id TEXT, token TEXT, app_secret TEXT, verify_token TEXT, ativo INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS etapas(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, cor TEXT NOT NULL, ordem INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS etiquetas(id INTEGER PRIMARY KEY, nome TEXT NOT NULL UNIQUE, cor TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS campanhas(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, anuncio_id TEXT UNIQUE);
  CREATE TABLE IF NOT EXISTS gastos(id INTEGER PRIMARY KEY, campanha_id INTEGER NOT NULL REFERENCES campanhas(id) ON DELETE CASCADE, dia TEXT NOT NULL, valor INTEGER NOT NULL, UNIQUE(campanha_id,dia));
  CREATE TABLE IF NOT EXISTS contatos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, telefone TEXT NOT NULL UNIQUE, etapa_id INTEGER REFERENCES etapas(id) ON DELETE SET NULL, consentimento INTEGER NOT NULL DEFAULT 0, notas TEXT DEFAULT '', campanha_id INTEGER REFERENCES campanhas(id) ON DELETE SET NULL, ctwa_clid TEXT, criado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS contato_etiquetas(contato_id INTEGER NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, etiqueta_id INTEGER NOT NULL REFERENCES etiquetas(id) ON DELETE CASCADE, PRIMARY KEY(contato_id,etiqueta_id));
  CREATE TABLE IF NOT EXISTS conversas(id INTEGER PRIMARY KEY, contato_id INTEGER NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, conexao_id INTEGER NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE, nao_lidas INTEGER NOT NULL DEFAULT 0, status TEXT NOT NULL DEFAULT 'aberta', atendente_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL, ultima TEXT DEFAULT '', ultima_em INTEGER NOT NULL, ultima_entrada INTEGER, UNIQUE(contato_id,conexao_id));
  CREATE TABLE IF NOT EXISTS mensagens(id INTEGER PRIMARY KEY, conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, direcao TEXT NOT NULL, texto TEXT NOT NULL, status TEXT NOT NULL, erro TEXT, externo_id TEXT UNIQUE, origem TEXT NOT NULL, criado INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_msg ON mensagens(conversa_id,id);
  CREATE TABLE IF NOT EXISTS respostas(id INTEGER PRIMARY KEY, atalho TEXT NOT NULL UNIQUE, texto TEXT NOT NULL);
  CREATE TABLE IF NOT EXISTS fluxos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, gatilho TEXT NOT NULL DEFAULT 'manual', palavras TEXT DEFAULT '', ativo INTEGER NOT NULL DEFAULT 0, uma_vez INTEGER NOT NULL DEFAULT 1, passos TEXT NOT NULL DEFAULT '[]');
  CREATE TABLE IF NOT EXISTS execucoes(id INTEGER PRIMARY KEY, fluxo_id INTEGER NOT NULL REFERENCES fluxos(id) ON DELETE CASCADE, conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, passo TEXT, estado TEXT NOT NULL, retomar_em INTEGER, resposta TEXT DEFAULT '', total INTEGER NOT NULL DEFAULT 0, criado INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_exec ON execucoes(estado,retomar_em);
  CREATE TABLE IF NOT EXISTS ganchos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, segredo TEXT NOT NULL UNIQUE, fluxo_id INTEGER NOT NULL REFERENCES fluxos(id) ON DELETE CASCADE, conexao_id INTEGER NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE, ddi TEXT NOT NULL DEFAULT '55', filtro TEXT DEFAULT '', recebidos INTEGER NOT NULL DEFAULT 0, ultimo TEXT DEFAULT '');
  CREATE TABLE IF NOT EXISTS disparos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, conexao_id INTEGER NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE, texto TEXT NOT NULL, modelo TEXT DEFAULT '', idioma TEXT DEFAULT 'pt_BR', etiqueta_id INTEGER, etapa_id INTEGER, intervalo INTEGER NOT NULL DEFAULT 20, status TEXT NOT NULL DEFAULT 'pausado', proximo_em INTEGER NOT NULL DEFAULT 0, criado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS disparo_itens(id INTEGER PRIMARY KEY, disparo_id INTEGER NOT NULL REFERENCES disparos(id) ON DELETE CASCADE, contato_id INTEGER NOT NULL REFERENCES contatos(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'fila', erro TEXT, UNIQUE(disparo_id,contato_id));
  CREATE TABLE IF NOT EXISTS entregaveis(id INTEGER PRIMARY KEY, titulo TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, conteudo TEXT NOT NULL DEFAULT '', publicado INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS produtos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, preco INTEGER NOT NULL, moeda TEXT NOT NULL DEFAULT 'BRL', entregavel_id INTEGER REFERENCES entregaveis(id) ON DELETE SET NULL);
  CREATE TABLE IF NOT EXISTS vendas(id INTEGER PRIMARY KEY, contato_id INTEGER REFERENCES contatos(id) ON DELETE SET NULL, produto_id INTEGER REFERENCES produtos(id) ON DELETE SET NULL, campanha_id INTEGER REFERENCES campanhas(id) ON DELETE SET NULL, valor INTEGER NOT NULL, moeda TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'pendente', criado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS arquivos(id TEXT PRIMARY KEY, nome TEXT NOT NULL, mime TEXT NOT NULL, tamanho INTEGER NOT NULL, criado INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS taxas(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, base TEXT NOT NULL, valor INTEGER NOT NULL);
  CREATE TABLE IF NOT EXISTS criativos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, formato TEXT NOT NULL DEFAULT 'video', status TEXT NOT NULL DEFAULT 'ideia', gancho TEXT DEFAULT '', texto TEXT DEFAULT '', link TEXT DEFAULT '', campanha_id INTEGER REFERENCES campanhas(id) ON DELETE SET NULL);
  `);
  // Atualizações para bancos criados por versões anteriores
  if (!db.prepare('PRAGMA table_info(vendas)').all().some((c) => c.name === 'conexao_id'))
    db.exec('ALTER TABLE vendas ADD COLUMN conexao_id INTEGER REFERENCES conexoes(id) ON DELETE SET NULL');
  const coluna = (t, c, tipo) => { if (!db.prepare(`PRAGMA table_info(${t})`).all().some((x) => x.name === c)) db.exec(`ALTER TABLE ${t} ADD COLUMN ${c} ${tipo}`); };
  coluna('conexoes', 'limite_dia', 'INTEGER NOT NULL DEFAULT 100');
  coluna('conversas', 'jid', 'TEXT');
  coluna('contatos', 'importado', 'INTEGER NOT NULL DEFAULT 0');
  coluna('conexoes', 'historico_em', 'INTEGER');
  coluna('conexoes', 'agenda_em', 'INTEGER');
  coluna('campanhas', 'meta_nome', 'TEXT');
  // A venda guarda o câmbio da hora em que foi paga: o lucro antigo não muda quando o dólar mexe.
  coluna('vendas', 'cambio', 'REAL');
  db.exec(`CREATE TRIGGER IF NOT EXISTS venda_cambio_nova AFTER INSERT ON vendas WHEN NEW.status='paga' BEGIN UPDATE vendas SET cambio=(SELECT NULLIF(CAST(valor AS REAL),0) FROM config WHERE chave='cambio_'||NEW.moeda) WHERE id=NEW.id; END;
  CREATE TRIGGER IF NOT EXISTS venda_cambio_mudou AFTER UPDATE OF status,moeda ON vendas WHEN NEW.status='paga' AND (OLD.status<>NEW.status OR OLD.moeda<>NEW.moeda) BEGIN UPDATE vendas SET cambio=(SELECT NULLIF(CAST(valor AS REAL),0) FROM config WHERE chave='cambio_'||NEW.moeda) WHERE id=NEW.id; END`);
  db.exec(`CREATE TABLE IF NOT EXISTS saidas(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, url TEXT NOT NULL, segredo TEXT NOT NULL, eventos TEXT NOT NULL DEFAULT 'venda.aprovada', ativo INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS entregas(id INTEGER PRIMARY KEY, saida_id INTEGER REFERENCES saidas(id) ON DELETE CASCADE, evento TEXT NOT NULL, corpo TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'fila', tentativas INTEGER NOT NULL DEFAULT 0, resposta TEXT, proximo_em INTEGER NOT NULL, criado INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_entregas ON entregas(status,proximo_em);
  CREATE TABLE IF NOT EXISTS vendas_eventos(id INTEGER PRIMARY KEY, venda_id INTEGER NOT NULL, status TEXT NOT NULL);
  CREATE TRIGGER IF NOT EXISTS venda_nova AFTER INSERT ON vendas BEGIN INSERT INTO vendas_eventos(venda_id,status) VALUES(NEW.id,NEW.status); END;
  CREATE TRIGGER IF NOT EXISTS venda_mudou AFTER UPDATE OF status ON vendas WHEN OLD.status<>NEW.status BEGIN INSERT INTO vendas_eventos(venda_id,status) VALUES(NEW.id,NEW.status); END`);
  coluna('ganchos', 'produto_id', 'INTEGER REFERENCES produtos(id) ON DELETE SET NULL');
  coluna('ganchos', 'registrar', "TEXT NOT NULL DEFAULT ''");
  db.exec(`CREATE TABLE IF NOT EXISTS meta_conta(id INTEGER PRIMARY KEY CHECK(id=1), conta TEXT NOT NULL, token TEXT NOT NULL, nome TEXT, moeda TEXT, fuso TEXT, sincronizado_em INTEGER, completo_em INTEGER, tentado_em INTEGER, erro TEXT);
  CREATE TABLE IF NOT EXISTS meta_dias(campanha_id INTEGER NOT NULL REFERENCES campanhas(id) ON DELETE CASCADE, dia TEXT NOT NULL, gasto INTEGER NOT NULL, cliques INTEGER NOT NULL, visitas INTEGER NOT NULL, ics INTEGER NOT NULL, conversas INTEGER NOT NULL, PRIMARY KEY(campanha_id,dia))`);
  coluna('contatos', 'nome_de', 'TEXT');
  coluna('contatos', 'email', 'TEXT');
  coluna('fluxos', 'conexao_id', 'INTEGER REFERENCES conexoes(id) ON DELETE SET NULL'); // vazio = todas
  coluna('fluxos', 'mudado', 'INTEGER');
  coluna('execucoes', 'vence_em', 'INTEGER'); // prazo da pergunta e para onde ir se ninguém responder
  coluna('execucoes', 'vence_passo', 'TEXT');
  coluna('execucoes', 'cutuca_em', 'INTEGER'); // veio figurinha ou algo que não responde: quando lembrar a pessoa, e quantas vezes já lembrou
  coluna('execucoes', 'cutucoes', 'INTEGER NOT NULL DEFAULT 0');
  coluna('execucoes', 'sinal', 'TEXT'); // já mostrou "digitando" ou "gravando" para este passo
  coluna('fluxos', 'funil', 'INTEGER NOT NULL DEFAULT 0'); // 1 = sequência da Biblioteca
  coluna('fluxos', 'regra', "TEXT NOT NULL DEFAULT 'contem'");
  coluna('fluxos', 'atraso', 'INTEGER NOT NULL DEFAULT 0');
  db.exec("CREATE TABLE IF NOT EXISTS itens(id INTEGER PRIMARY KEY, tipo TEXT NOT NULL CHECK(tipo IN('audio','midia','documento')), nome TEXT NOT NULL, arquivo_id TEXT NOT NULL REFERENCES arquivos(id), texto TEXT NOT NULL DEFAULT '', voz INTEGER NOT NULL DEFAULT 0, unica INTEGER NOT NULL DEFAULT 0, favorito INTEGER NOT NULL DEFAULT 0, segundos INTEGER NOT NULL DEFAULT 0)");
  db.exec(`CREATE TABLE IF NOT EXISTS agendadas(id INTEGER PRIMARY KEY, conversa_id INTEGER NOT NULL REFERENCES conversas(id) ON DELETE CASCADE, texto TEXT NOT NULL, quando INTEGER NOT NULL, usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL, status TEXT NOT NULL DEFAULT 'fila', erro TEXT);
  CREATE INDEX IF NOT EXISTS ix_agendadas ON agendadas(status,quando);
  CREATE INDEX IF NOT EXISTS ix_exec_fluxo ON execucoes(fluxo_id);
  UPDATE agendadas SET status='falhou', erro='O SkalaData fechou durante o envio' WHERE status='enviando'`);
  coluna('agendadas', 'ref', 'TEXT'); // item da Biblioteca
  coluna('agendadas', 'fluxo_id', 'INTEGER REFERENCES fluxos(id) ON DELETE CASCADE');
  db.exec(`CREATE TABLE IF NOT EXISTS links(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, numero TEXT NOT NULL, texto TEXT NOT NULL, campanha_id INTEGER REFERENCES campanhas(id) ON DELETE SET NULL, ativo INTEGER NOT NULL DEFAULT 1);
  CREATE TABLE IF NOT EXISTS cliques(id INTEGER PRIMARY KEY, link_id INTEGER NOT NULL REFERENCES links(id) ON DELETE CASCADE, codigo TEXT NOT NULL UNIQUE, fbc TEXT, anuncio_id TEXT, utm_source TEXT, utm_campaign TEXT, utm_content TEXT, ip TEXT, ua TEXT, contato_id INTEGER REFERENCES contatos(id) ON DELETE CASCADE, usado_em INTEGER, criado INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_cliques ON cliques(contato_id,criado);
  CREATE INDEX IF NOT EXISTS ix_cliques_link ON cliques(link_id);
  CREATE TABLE IF NOT EXISTS meta_pixel(id INTEGER PRIMARY KEY CHECK(id=1), pixel TEXT NOT NULL, token TEXT NOT NULL, ligado INTEGER NOT NULL DEFAULT 1, quais TEXT NOT NULL DEFAULT 'anuncio', contato INTEGER NOT NULL DEFAULT 0, parado INTEGER NOT NULL DEFAULT 0, erro TEXT);
  CREATE TABLE IF NOT EXISTS conversoes(id INTEGER PRIMARY KEY, chave TEXT NOT NULL UNIQUE, evento TEXT NOT NULL, venda_id INTEGER REFERENCES vendas(id) ON DELETE CASCADE, contato_id INTEGER REFERENCES contatos(id) ON DELETE CASCADE, status TEXT NOT NULL DEFAULT 'fila', tentativas INTEGER NOT NULL DEFAULT 0, resposta TEXT, quando INTEGER NOT NULL, proximo_em INTEGER NOT NULL)`);
  coluna('produtos', 'pag_oferta', 'TEXT');
  coluna('produtos', 'pag_produto', 'TEXT');
  coluna('produtos', 'pag_nosso', 'INTEGER NOT NULL DEFAULT 0'); // 1 = criado lá pelo SkalaData, que cuida do nome e do preço
  coluna('vendas', 'pag_pedido', 'TEXT');
  coluna('vendas', 'forma', 'TEXT'); // pix ou cartao, quando o provedor informa
  db.exec(`CREATE UNIQUE INDEX IF NOT EXISTS ix_vendas_pag ON vendas(pag_pedido) WHERE pag_pedido IS NOT NULL;
  CREATE TABLE IF NOT EXISTS pagamentos_conta(id INTEGER PRIMARY KEY CHECK(id=1), chave_link TEXT NOT NULL, webhook_id TEXT, webhook_segredo TEXT, webhook_url TEXT, webhook_produtos TEXT, ultimo TEXT, ultimo_em INTEGER, recebidos INTEGER NOT NULL DEFAULT 0);
  CREATE TABLE IF NOT EXISTS saques(id INTEGER PRIMARY KEY, chave TEXT NOT NULL UNIQUE, valor INTEGER NOT NULL, status TEXT NOT NULL, externo_id TEXT, recebido INTEGER, motivo TEXT, usuario_id INTEGER REFERENCES usuarios(id) ON DELETE SET NULL, criado INTEGER NOT NULL)`);
  // Entrega por e-mail: um envio por venda, com um link só do comprador.
  coluna('entregaveis', 'arquivo_id', 'TEXT');
  coluna('produtos', 'entrega_email', 'INTEGER NOT NULL DEFAULT 0');
  coluna('produtos', 'descricao', "TEXT NOT NULL DEFAULT ''");
  coluna('produtos', 'imagem_id', 'TEXT');
  coluna('produtos', 'nome_interno', "TEXT NOT NULL DEFAULT ''"); // só a equipe vê
  db.exec(`CREATE TABLE IF NOT EXISTS envios(id INTEGER PRIMARY KEY, venda_id INTEGER UNIQUE REFERENCES vendas(id) ON DELETE CASCADE, produto_id INTEGER REFERENCES produtos(id) ON DELETE SET NULL, para TEXT NOT NULL, nome TEXT NOT NULL DEFAULT '', token TEXT NOT NULL UNIQUE, status TEXT NOT NULL DEFAULT 'fila', tentativas INTEGER NOT NULL DEFAULT 0, proximo_em INTEGER NOT NULL DEFAULT 0, resposta TEXT, criado INTEGER NOT NULL, enviado_em INTEGER, aberto_em INTEGER, downloads INTEGER NOT NULL DEFAULT 0);
  CREATE INDEX IF NOT EXISTS ix_envios_fila ON envios(status,proximo_em);
  CREATE TABLE IF NOT EXISTS vsl_videos(id INTEGER PRIMARY KEY, nome TEXT NOT NULL, codigo TEXT NOT NULL UNIQUE, duracao INTEGER NOT NULL, site TEXT NOT NULL DEFAULT '');
  CREATE TABLE IF NOT EXISTS vsl_vistas(id INTEGER PRIMARY KEY, video_id INTEGER NOT NULL REFERENCES vsl_videos(id) ON DELETE CASCADE, sessao TEXT NOT NULL UNIQUE, pessoa TEXT NOT NULL, viu TEXT NOT NULL, ouviu TEXT NOT NULL, som_em INTEGER, clique_em INTEGER, fim INTEGER NOT NULL DEFAULT 0, campanha TEXT NOT NULL DEFAULT '', anuncio TEXT NOT NULL DEFAULT '', origem TEXT NOT NULL DEFAULT '', aparelho TEXT NOT NULL DEFAULT '', venda_id INTEGER REFERENCES vendas(id) ON DELETE SET NULL, criado INTEGER NOT NULL, visto_em INTEGER NOT NULL);
  CREATE INDEX IF NOT EXISTS ix_vistas ON vsl_vistas(video_id,criado)`);
  // Contingência: número reserva de cada WhatsApp, histórico de quedas e contas de reserva
  coluna('conexoes', 'numero', 'TEXT');
  coluna('conexoes', 'reserva_id', 'INTEGER REFERENCES conexoes(id) ON DELETE SET NULL');
  db.exec(`CREATE TABLE IF NOT EXISTS quedas(id INTEGER PRIMARY KEY, conexao_id INTEGER REFERENCES conexoes(id) ON DELETE CASCADE, motivo TEXT NOT NULL, inicio INTEGER NOT NULL, fim INTEGER);
  CREATE TABLE IF NOT EXISTS reservas(id INTEGER PRIMARY KEY, tipo TEXT NOT NULL, nome TEXT NOT NULL, situacao TEXT NOT NULL DEFAULT 'pronta', obs TEXT NOT NULL DEFAULT '')`);
  coluna('contatos', 'foto', 'TEXT');
  coluna('contatos', 'foto_em', 'INTEGER');
  db.exec('CREATE TABLE IF NOT EXISTS wa_nomes(conexao_id INTEGER NOT NULL REFERENCES conexoes(id) ON DELETE CASCADE, chave TEXT NOT NULL, nome TEXT NOT NULL, agenda INTEGER NOT NULL, PRIMARY KEY(conexao_id,chave)) WITHOUT ROWID; CREATE INDEX IF NOT EXISTS ix_conv_jid ON conversas(jid)');
  coluna('mensagens', 'arquivo_id', 'TEXT');
  coluna('disparos', 'arquivo_id', 'TEXT');
  coluna('disparos', 'aviso', 'TEXT');
  // O que ficou no meio quando o programa fechou não é reenviado, para ninguém receber em dobro.
  db.exec("UPDATE mensagens SET status='falhou', erro='Interrompida ao fechar o sistema' WHERE status='enviando'; UPDATE disparo_itens SET status='falhou', erro='Interrompido ao fechar o sistema' WHERE status='enviando'");
  const antiga = Number(db.prepare("SELECT valor FROM config WHERE chave='taxa_venda'").get()?.valor) || 0;
  if (antiga) db.prepare("INSERT INTO taxas(nome,base,valor) VALUES('Taxas sobre venda','faturamento',?)").run(Math.round(antiga * 100));
  db.prepare("DELETE FROM config WHERE chave='taxa_venda'").run();
  if (!db.prepare('SELECT 1 FROM etapas').get()) {
    const e = db.prepare('INSERT INTO etapas(nome,cor,ordem) VALUES(?,?,?)');
    [['Novo', '#7c8794'], ['Em conversa', '#2f7f93'], ['Oferta enviada', '#b98a2e'], ['Aguardando pagamento', '#a65d3f'], ['Pago', '#3d8159'], ['Perdido', '#94606b']].forEach(([n, c], i) => e.run(n, c, i));
    db.prepare("INSERT INTO conexoes(nome,tipo) VALUES('Simulador','simulador')").run();
  }
  return db;
}
