// Roda antes da página do SkalaData e liga o que ela já usa (voz, avisos, downloads) às funções do celular.
// Assim o front não precisa saber que está dentro do app.
(() => {
  if (window !== window.top || !window.SkalaNativo) return;
  const N = window.SkalaNativo, espera = new Map(); let n = 0, atual = null;
  const dizer = (tipo, d) => N.postMessage(JSON.stringify({ tipo, ...d }));
  const pedir = (tipo, d) => new Promise((ok, no) => { const id = ++n; espera.set(id, [ok, no]); N.postMessage(JSON.stringify({ tipo, id, ...d })); });
  const definir = (o, k, value) => Object.defineProperty(o, k, { value, configurable: true, writable: true });
  N.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.tipo === 'pausar') { atual?.stop(); return; }
    if (m.tipo === 'permissao') { Aviso.permission = m.valor; return; }
    const p = espera.get(m.id); if (!p) return; espera.delete(m.id);
    if (m.erro) p[1](new Error(m.erro)); else p[0](m);
  };
  const emitir = (alvo, tipo, extra) => { const ev = Object.assign(new Event(tipo), extra); alvo.dispatchEvent(ev); alvo['on' + tipo]?.(ev); };

  // ---- voz: http na rede local não libera o microfone para a página; o app grava e devolve em OGG ----
  definir(navigator, 'mediaDevices', {
    getUserMedia: async (c) => {
      if (!c?.audio || c.video) throw new DOMException('Só áudio', 'NotSupportedError');
      if (!(await pedir('microfone')).ok) throw new DOMException('Microfone não liberado', 'NotAllowedError');
      const faixas = [{ kind: 'audio', stop() {} }];
      return { active: true, getTracks: () => faixas, getAudioTracks: () => faixas, getVideoTracks: () => [] };
    },
  });
  definir(window, 'MediaRecorder', class extends EventTarget {
    static isTypeSupported(t) { return /^audio\/ogg\b/.test(t); }
    constructor(stream) { super(); this.stream = stream; this.mimeType = 'audio/ogg;codecs=opus'; this.state = 'inactive'; }
    start() { if (this.state !== 'inactive') return; this.state = 'recording'; atual = this; this.inicio = pedir('gravar'); this.inicio.catch(() => this.stop()); emitir(this, 'start'); }
    async stop() {
      if (this.state !== 'recording') return; this.state = 'inactive'; atual = null;
      let partes = [];
      try { await this.inicio; const b = atob((await pedir('parar')).dados); partes = [Uint8Array.from(b, (x) => x.charCodeAt(0))]; } catch (error) { emitir(this, 'error', { error }); }
      emitir(this, 'dataavailable', { data: new Blob(partes, { type: 'audio/ogg' }) }); emitir(this, 'stop');
    }
  });

  // ---- avisos de venda ----
  class Aviso extends EventTarget {
    static doApp = true;
    static versao = 4; // daqui em diante o som sai da própria notificação
    static permission = '__PERMISSAO__';
    static async requestPermission() { Aviso.permission = (await pedir('permissaoAviso')).valor; return Aviso.permission; }
    constructor(titulo, o = {}) { super(); dizer('aviso', { titulo: String(titulo), texto: String(o.body ?? '') }); }
    close() {}
  }
  definir(window, 'Notification', Aviso);

  // ---- planilhas geradas na própria página (links blob:) ----
  const blobs = new Map(), criar = URL.createObjectURL, soltar = URL.revokeObjectURL;
  URL.createObjectURL = (o) => { const u = criar.call(URL, o); if (o instanceof Blob) blobs.set(u, o); return u; };
  URL.revokeObjectURL = (u) => { blobs.delete(u); soltar.call(URL, u); };
  HTMLAnchorElement.prototype.click = function () {
    const b = this.hasAttribute('download') && blobs.get(this.href); if (!b) { HTMLElement.prototype.click.call(this); return; }
    const l = new FileReader(); l.onload = () => dizer('salvar', { nome: this.download || 'arquivo', mime: b.type.split(';')[0], dados: l.result.split(',')[1] ?? '' }); l.readAsDataURL(b);
  };

  // ---- queda de conexão no meio do uso ----
  const buscar = window.fetch;
  window.fetch = async (...a) => { try { return await buscar.apply(window, a); } catch (x) { if (x instanceof TypeError) dizer('semrede'); throw x; } };

  // ---- menu do celular: botão no canto esquerdo, menu desliza da lateral ----
  const ESTILO = `.skala-topo,.skala-veu{display:none}
@media(max-width:760px){
.skala-topo{display:flex;align-items:center;gap:4px;flex:none;height:52px;padding:0 12px 0 4px;background:#070b09}
.skala-topo img{height:26px;width:auto}
.skala-topo button{position:relative;display:grid;place-items:center;width:48px;height:48px;padding:0;border:0;border-radius:12px;background:none;color:#fff}
.skala-topo button svg{width:24px;height:24px}
.skala-topo button.tem::after{content:"";position:absolute;top:11px;right:9px;width:10px;height:10px;border-radius:50%;background:#5df08f;border:2px solid #070b09}
.skala-veu{display:block;position:fixed;inset:0;z-index:59;background:#000;opacity:0;visibility:hidden;transition:opacity .18s,visibility 0s .18s}
.skala-menu .skala-veu{opacity:.55;visibility:visible;transition:opacity .18s}
#raiz .app .barra{position:fixed;z-index:60;left:0;top:0;bottom:0;width:min(290px,84vw);flex-direction:column;padding:16px 14px;border:0;overflow:auto;transform:translateX(-102%);visibility:hidden;transition:transform .18s ease-out,visibility 0s .18s}
#raiz .app.skala-menu .barra{transform:none;visibility:visible;transition:transform .18s ease-out}
#raiz .app .barra .conta{display:flex!important;justify-content:flex-start;padding:11px;margin-bottom:8px}
#raiz .app .barra .conta div,#raiz .app .barra h4,#raiz .app .barra a span,#raiz .app .barra .fim span{display:block}
#raiz .app .barra a{justify-content:flex-start;padding:12px;margin-bottom:2px}
#raiz .app .barra a .bola{position:static;margin-left:auto}
#raiz .app .barra .fim{display:block;margin-top:auto;padding-top:14px}
#raiz .app .barra .fim button{width:100%;padding:12px}
}`;
  const icone = (d) => `<svg class="i" viewBox="0 0 24 24" aria-hidden="true">${d}</svg>`;
  const menuLateral = (app) => {
    const barra = app.querySelector('.barra'), lista = app.querySelector('#menu');
    const topo = document.createElement('header'), veu = document.createElement('div'); topo.className = 'skala-topo'; veu.className = 'skala-veu';
    topo.innerHTML = `<button type="button" aria-label="Abrir o menu" aria-expanded="false">${icone('<path d="M4 7h16M4 12h16M4 17h16"/>')}</button><img src="/logo.svg" alt="SkalaData">`;
    const b = topo.firstChild, abrir = (on) => { app.classList.toggle('skala-menu', on); b.setAttribute('aria-expanded', on); };
    b.onclick = () => abrir(true); veu.onclick = () => abrir(false);
    barra.addEventListener('click', (ev) => { if (ev.target.closest('a,.fim button')) abrir(false); });
    addEventListener('keydown', (ev) => { if (ev.key === 'Escape') abrir(false); });
    const novas = () => b.classList.toggle('tem', !!lista?.querySelector('.bola')); if (lista) new MutationObserver(novas).observe(lista, { childList: true }); novas();
    app.prepend(topo); app.append(veu);
  };

  // ---- botão "Opções do app" no menu e na tela de entrada ----
  const montar = () => {
    if (document.getElementById('skala-app')) return;
    const fim = document.querySelector('.barra .fim'), form = document.querySelector('.porta form'); if (!fim && !form) return;
    const b = document.createElement('button'); b.type = 'button'; b.id = 'skala-app'; b.onclick = () => dizer('opcoes');
    if (fim) {
      const s = document.createElement('style'); s.textContent = ESTILO; document.head.append(s);
      b.title = 'Opções do app'; b.setAttribute('aria-label', 'Opções do app');
      b.innerHTML = icone('<rect x="6" y="2.5" width="12" height="19" rx="3"/><path d="M10.5 18.5h3"/>') + '<span>Opções do app</span>'; fim.prepend(b); menuLateral(fim.closest('.app'));
    } else {
      b.className = 'b'; b.textContent = 'Trocar endereço do sistema'; Object.assign(b.style, { marginTop: '10px', background: 'transparent', borderColor: '#ffffff3d' }); form.append(b);
    }
  };
  addEventListener('DOMContentLoaded', () => { const r = document.getElementById('raiz'); if (r) new MutationObserver(montar).observe(r, { childList: true }); montar(); });
})();
