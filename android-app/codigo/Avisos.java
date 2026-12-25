package com.skaladata.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.media.AudioAttributes;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.os.PowerManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;

/** Avisos nativos de venda e as preferências do app. */
final class Avisos {
    static final int FIXO = 1, ENTRAR = 2;
    private static final String COM_SOM = "vendas_som", LIGACAO = "ligacao";
    private static MediaPlayer tocando;
    private static int proximo = 100;
    private static String ultima = "", ultimaDe = "";
    private static long ultimaEm;
    private Avisos() {}

    static SharedPreferences prefs(Context c) { return c.getSharedPreferences("app", Context.MODE_PRIVATE); }
    static String base(Context c) { return prefs(c).getString("base", null); }
    static boolean fundo(Context c) { return prefs(c).getBoolean("fundo", false); }

    private static NotificationManager nm(Context c) {
        NotificationManager m = c.getSystemService(NotificationManager.class);
        for (String velho : new String[] { "vendas", "vendas_caixa", "vendas_aberto", "vendas_topo" }) m.deleteNotificationChannel(velho); // canal antigo: o som de um canal não muda depois de criado
        canal(m, COM_SOM, "Vendas", NotificationManager.IMPORTANCE_HIGH, true);
        canal(m, LIGACAO, "Ligação com o SkalaData", NotificationManager.IMPORTANCE_LOW, false);
        return m;
    }
    private static void canal(NotificationManager m, String id, String nome, int peso, boolean som) {
        NotificationChannel n = new NotificationChannel(id, nome, peso);
        if (som) { n.enableVibration(true); n.setVibrationPattern(new long[] { 0, 180, 90, 180 }); n.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC); }
        n.setSound(null, null); // quem toca é tocar(): alguns celulares ignoram som próprio no canal
        if (id.equals(LIGACAO)) n.setShowBadge(false);
        m.createNotificationChannel(n);
    }
    static boolean permitido(Context c) { return nm(c).areNotificationsEnabled(); }
    /** Falso quando o celular rebaixou o canal: a notificação chega, mas não desce no topo da tela. */
    static boolean topo(Context c) { NotificationChannel n = nm(c).getNotificationChannel(COM_SOM); return n != null && n.getImportance() >= NotificationManager.IMPORTANCE_HIGH; }

    private static Notification.Builder novo(Context c, String canal, String titulo, String texto) {
        Intent i = new Intent(c, MainActivity.class).setAction(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        return new Notification.Builder(c, canal).setSmallIcon(R.drawable.caju_branco).setColor(c.getColor(R.color.verde))
            .setContentTitle(titulo).setContentText(texto).setStyle(new Notification.BigTextStyle().bigText(texto))
            .setContentIntent(PendingIntent.getActivity(c, 0, i, PendingIntent.FLAG_IMMUTABLE));
    }

    /** A página e a ligação em segundo plano podem avisar da mesma venda: a segunda é ignorada. */
    static synchronized void venda(Context c, String titulo, String texto, String de) {
        long agora = System.currentTimeMillis(); String chave = titulo + "\n" + texto;
        if (chave.equals(ultima) && !de.equals(ultimaDe) && agora - ultimaEm < 5000) return;
        ultima = chave; ultimaDe = de; ultimaEm = agora;
        nm(c).notify(proximo++, novo(c, COM_SOM, titulo, texto).setAutoCancel(true).setShowWhen(true).setVisibility(Notification.VISIBILITY_PUBLIC).setCategory(Notification.CATEGORY_MESSAGE).build());
        tocar(c);
    }
    /** Mudo é decisão da pessoa: silencioso, vibrar, não perturbe ou canal silenciado não tocam. */
    static boolean mudo(Context c) {
        AudioManager a = c.getSystemService(AudioManager.class);
        return a.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || a.getStreamVolume(AudioManager.STREAM_NOTIFICATION) == 0;
    }
    private static synchronized void tocar(Context c) {
        NotificationManager m = nm(c); int filtro = m.getCurrentInterruptionFilter(); NotificationChannel n = m.getNotificationChannel(COM_SOM);
        if (mudo(c) || !m.areNotificationsEnabled() || n == null || n.getImportance() < NotificationManager.IMPORTANCE_DEFAULT || (filtro != NotificationManager.INTERRUPTION_FILTER_ALL && filtro != NotificationManager.INTERRUPTION_FILTER_UNKNOWN)) return;
        try {
            if (tocando != null) { tocando.release(); tocando = null; }
            AudioAttributes som = new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION).setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION).build();
            MediaPlayer p = MediaPlayer.create(c.getApplicationContext(), R.raw.caixa, som, c.getSystemService(AudioManager.class).generateAudioSessionId()); if (p == null) return;
            tocando = p; p.setWakeMode(c.getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            p.setOnCompletionListener(x -> { synchronized (Avisos.class) { x.release(); if (tocando == x) tocando = null; } }); p.start();
        } catch (RuntimeException e) { /* sem som, mas a notificação já desceu */ }
    }
    static void entrarDeNovo(Context c) {
        nm(c).notify(ENTRAR, novo(c, COM_SOM, "Entre de novo no SkalaData", "Seu login venceu e os avisos de venda pararam. Toque para entrar.").setAutoCancel(true).build());
    }
    static void entrou(Context c) { nm(c).cancel(ENTRAR); }

    static Notification fixo(Context c, String texto) {
        PendingIntent parar = PendingIntent.getService(c, 1, new Intent(c, AvisosService.class).setAction(AvisosService.DESLIGAR), PendingIntent.FLAG_IMMUTABLE);
        return novo(c, LIGACAO, "Avisos de venda", texto).setOngoing(true).setOnlyAlertOnce(true).setShowWhen(false)
            .addAction(new Notification.Action.Builder(null, "Desligar", parar).build()).build();
    }
    static void mudarFixo(Context c, String texto) { nm(c).notify(FIXO, fixo(c, texto)); }
}
