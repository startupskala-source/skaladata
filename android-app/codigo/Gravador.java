package com.skaladata.app;

import android.content.Context;
import android.media.MediaRecorder;
import android.os.Build;
import java.io.File;
import java.io.IOException;
import java.nio.file.Files;

/** Grava voz em OGG/Opus, o formato que o WhatsApp mostra como mensagem de voz. */
final class Gravador {
    private final File arq;
    private final Context ctx;
    private MediaRecorder r;
    private byte[] pronto;
    Gravador(Context c) { ctx = c; arq = new File(c.getCacheDir(), "voz.ogg"); }

    boolean gravando() { return r != null; }

    void comecar() throws IOException {
        cancelar();
        MediaRecorder m = Build.VERSION.SDK_INT >= 31 ? new MediaRecorder(ctx) : new MediaRecorder();
        try {
            m.setAudioSource(MediaRecorder.AudioSource.MIC);
            m.setOutputFormat(MediaRecorder.OutputFormat.OGG); m.setAudioEncoder(MediaRecorder.AudioEncoder.OPUS);
            m.setAudioChannels(1); m.setAudioSamplingRate(48000); m.setAudioEncodingBitRate(32000);
            m.setOutputFile(arq); m.prepare(); m.start(); r = m;
        } catch (IOException | RuntimeException e) { m.release(); arq.delete(); throw new IOException("Não consegui usar o microfone", e); }
    }

    /** Fecha a gravação e guarda o som; depois disso o microfone já está solto. */
    void fechar() {
        if (r == null) return;
        try { r.stop(); pronto = Files.readAllBytes(arq.toPath()); } catch (IOException | RuntimeException e) { pronto = null; /* curta demais: não há som */ }
        r.release(); r = null; arq.delete();
    }
    byte[] pegar() throws IOException {
        fechar(); byte[] b = pronto; pronto = null;
        if (b == null || b.length == 0) throw new IOException("Gravação curta demais");
        return b;
    }
    void cancelar() { fechar(); pronto = null; }
}
