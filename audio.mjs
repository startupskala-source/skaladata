// O navegador grava voz em WebM; o WhatsApp só aceita mensagem de voz em OGG. O som (Opus) é o mesmo: troca só a embalagem.
const TABELA = Array.from({ length: 256 }, (_, i) => { let r = i << 24; for (let k = 0; k < 8; k++) r = r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1; return r >>> 0; });
const crc = (b) => { let c = 0; for (const x of b) c = ((c << 8) ^ TABELA[((c >>> 24) ^ x) & 255]) >>> 0; return c; };
const ABRIR = new Set([0x18538067, 0x1f43b675, 0x1654ae6b, 0xae, 0xa0]);

function pacotes(b) {
  const l = []; let cab = null, p = 0;
  const vint = (tirar) => {
    const p0 = b[p]; if (!p0) throw new Error('Áudio gravado inválido');
    const n = Math.clz32(p0) - 23; if (p + n > b.length) throw new Error('Áudio gravado incompleto');
    let v = tirar ? p0 & (0xff >> n) : p0, uns = (p0 & (0xff >> n)) === (0xff >> n);
    for (let i = 1; i < n; i++) { v = v * 256 + b[p + i]; uns &&= b[p + i] === 255; }
    p += n; return tirar && uns ? -1 : v;
  };
  while (p < b.length) {
    const id = vint(false), tam = vint(true);
    if (ABRIR.has(id)) continue;
    if (tam < 0) throw new Error('Áudio gravado inválido');
    const d = b.subarray(p, p + tam); p += tam;
    if (id === 0x63a2) cab = d;
    if ((id === 0xa3 || id === 0xa1) && d.length > 4) { if (d[3] & 0x06) throw new Error('Formato de áudio não aceito'); l.push(d.subarray((d[0] & 0x80 ? 1 : 2) + 3)); }
  }
  if (!cab || cab.subarray(0, 8).toString() !== 'OpusHead' || !l.length) throw new Error('Não encontrei som na gravação');
  return { cab, l };
}
export function duracao(p) { // amostras a 48 kHz, pela regra do RFC 6716
  const c = p[0] >> 3, q = [480, 960, 1920, 2880], t = c < 12 ? q[c & 3] : c < 16 ? [480, 960][c & 1] : [120, 240, 480, 960][c & 3];
  return t * ([1, 2, 2][p[0] & 3] ?? (p[1] & 63));
}
export function webmParaOgg(webm) {
  const { cab, l } = pacotes(webm), paginas = [], serie = 0x534b4c41; let seq = 0;
  const pagina = (ps, granulo, tipo) => {
    const seg = ps.flatMap((x) => [...Array(Math.floor(x.length / 255)).fill(255), x.length % 255]), h = Buffer.alloc(27 + seg.length);
    h.write('OggS'); h[5] = tipo; h.writeBigUInt64LE(BigInt(granulo), 6); h.writeUInt32LE(serie, 14); h.writeUInt32LE(seq++, 18); h[26] = seg.length; Buffer.from(seg).copy(h, 27);
    const t = Buffer.concat([h, ...ps]); t.writeUInt32LE(crc(t), 22); paginas.push(t);
  };
  pagina([cab], 0, 2);
  const v = Buffer.from('SkalaData'), tags = Buffer.alloc(16 + v.length); tags.write('OpusTags'); tags.writeUInt32LE(v.length, 8); v.copy(tags, 12); pagina([tags], 0, 0);
  let g = cab.readUInt16LE(10), lote = [], n = 0;
  l.forEach((x, i) => { const s = Math.floor(x.length / 255) + 1; if (n + s > 200) { pagina(lote, g, 0); lote = []; n = 0; } lote.push(x); n += s; g += duracao(x); if (i === l.length - 1) pagina(lote, g, 4); });
  return Buffer.concat(paginas);
}
