// Narração da página de venda. Precisa de ELEVENLABS_CHAVE e ELEVENLABS_VOZ (o código da voz) no .env.
// node --env-file=.env marca/voz.mjs   → grava docs/venda/voz/1.mp3 a 7.mp3 (gasta créditos da conta)
import { mkdirSync, writeFileSync } from 'node:fs';
export const FALAS = [
  'São onze e quarenta e sete da noite. Um cliente viu o seu anúncio e mandou: oi, ainda tem?',
  'Você está dormindo. E para responder todo mundo, teria que pagar alguém acordado a madrugada inteira.',
  'Ou ligar o SkalaData: a plataforma feita para X um no WhatsApp.',
  'Você monta a conversa uma vez, em blocos. Ele segue o seu roteiro: manda o áudio, faz a pergunta e espera a resposta. Se a pessoa some, ele chama de novo.',
  'Quando ela diz que quer, ele cobra na hora. Pagamento confirmado, o produto segue na mesma conversa.',
  'De manhã, você abre o painel e vê quanto vendeu. E quanto sobrou de lucro.',
  'Hoje à noite, alguém vai mandar um oi. Deixe o SkalaData responder.',
];
const { ELEVENLABS_CHAVE: chave, ELEVENLABS_VOZ: voz } = process.env;
if (!chave || !voz) { console.error('Faltam ELEVENLABS_CHAVE e ELEVENLABS_VOZ no .env'); process.exit(1); }
const sons = await Promise.all(FALAS.map(async (text, i) => {
  const r = await fetch(`https://api.elevenlabs.io/v1/text-to-speech/${encodeURIComponent(voz)}?output_format=mp3_44100_128`, { method: 'POST', headers: { 'xi-api-key': chave, 'content-type': 'application/json' }, body: JSON.stringify({ text, model_id: 'eleven_multilingual_v2', previous_text: FALAS[i - 1], next_text: FALAS[i + 1] }) });
  if (!r.ok) throw new Error(`fala ${i + 1}: ${r.status} ${(await r.text()).slice(0, 200)}`);
  return Buffer.from(await r.arrayBuffer());
}));
mkdirSync('docs/venda/voz', { recursive: true }); sons.forEach((b, i) => writeFileSync(`docs/venda/voz/${i + 1}.mp3`, b)); console.log('7 falas gravadas');
