package com.skaladata.app;

import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.net.ConnectivityManager;
import android.net.Network;
import android.os.Build;
import android.os.IBinder;
import android.webkit.CookieManager;
import java.io.BufferedReader;
import java.io.IOException;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import org.json.JSONObject;

/**
 * Opcional e desligado de fábrica. Mantém uma única ligação parada com /api/eventos e avisa a cada venda,
 * mesmo com o app fechado. Não fica consultando: só gasta quando chega algo.
 */
public class AvisosService extends Service {
    static final String DESLIGAR = "desligar";
    private final Object sino = new Object();
    private volatile boolean vivo = true;
    private volatile HttpURLConnection atual;
    private Thread linha;
    private boolean chamado;
    private String mostrado = "";
    private volatile String entrada; // login usado na ligação atual
    private Network ultimaRede;
    private ConnectivityManager.NetworkCallback rede;

    static void acertar(Context c) {
        Intent i = new Intent(c, AvisosService.class);
        if (!Avisos.fundo(c) || Avisos.base(c) == null) { c.stopService(i); return; }
        try { c.startForegroundService(i); } catch (RuntimeException e) { /* o Android não deixou iniciar agora; tenta de novo quando o app abrir */ }
    }

    @Override public IBinder onBind(Intent i) { return null; }

    @Override public int onStartCommand(Intent i, int f, int id) {
        String texto = mostrado.isEmpty() ? "Conectando…" : mostrado;
        if (Build.VERSION.SDK_INT >= 34) startForeground(Avisos.FIXO, Avisos.fixo(this, texto), ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        else startForeground(Avisos.FIXO, Avisos.fixo(this, texto));
        if (i != null && DESLIGAR.equals(i.getAction())) Avisos.prefs(this).edit().putBoolean("fundo", false).apply();
        if (!Avisos.fundo(this) || Avisos.base(this) == null) { stopSelf(); return START_NOT_STICKY; }
        if (linha == null) {
            rede = new ConnectivityManager.NetworkCallback() {
                // Trocou de Wi-Fi para dados móveis (ou o contrário): a ligação antiga morre calada, então refaz.
                @Override public void onAvailable(Network n) { if (ultimaRede != null && !ultimaRede.equals(n)) cortar(); ultimaRede = n; chamar(); }
                @Override public void onLost(Network n) { cortar(); }
            };
            getSystemService(ConnectivityManager.class).registerDefaultNetworkCallback(rede);
            linha = new Thread(this::girar, "avisos"); linha.start();
        } else {
            if (atual != null && !java.util.Objects.equals(entrada, CookieManager.getInstance().getCookie(Avisos.base(this)))) cortar(); // saiu ou entrou com outra conta
            chamar();
        }
        return START_STICKY;
    }
    @Override public void onDestroy() {
        vivo = false; chamar(); cortar();
        if (rede != null) getSystemService(ConnectivityManager.class).unregisterNetworkCallback(rede);
    }

    private void chamar() { synchronized (sino) { chamado = true; sino.notifyAll(); } }
    private void cortar() { HttpURLConnection c = atual; if (c != null) new Thread(c::disconnect).start(); }
    private void mostrar(String t) { if (vivo && !t.equals(mostrado)) { mostrado = t; Avisos.mudarFixo(this, t); } }

    private void girar() {
        long espera = 5000; boolean avisouLogin = false;
        while (vivo) {
            synchronized (sino) { chamado = false; }
            String base = Avisos.base(this); int s = 0;
            try {
                // 20 min sem nenhuma linha: refaz a ligação, para não ficar preso numa que morreu calada
                HttpURLConnection c = Endereco.ligar(base + "/api/eventos", 10000, 20 * 60000); atual = c;
                String cookie = CookieManager.getInstance().getCookie(base); entrada = cookie;
                if (cookie != null) c.setRequestProperty("Cookie", cookie);
                c.setRequestProperty("Accept", "text/event-stream"); c.setRequestProperty("Accept-Encoding", "identity");
                s = c.getResponseCode();
                if (s == 200) {
                    mostrar("Ligado. Você será avisado a cada venda."); espera = 5000; avisouLogin = false; Avisos.entrou(this);
                    try (BufferedReader r = new BufferedReader(new InputStreamReader(c.getInputStream(), StandardCharsets.UTF_8))) {
                        String l; while (vivo && (l = r.readLine()) != null) if (l.startsWith("data:")) chegou(l.substring(5));
                    }
                }
            } catch (IOException | RuntimeException e) { /* caiu: tenta de novo abaixo */ }
            finally { HttpURLConnection c = atual; atual = null; if (c != null) c.disconnect(); }
            if (!vivo) return;
            if (s == 401) { mostrar("Parado: entre de novo no SkalaData."); if (!avisouLogin) { avisouLogin = true; Avisos.entrarDeNovo(this); } espera = 15 * 60000; }
            else if (s != 200) mostrar("Sem conexão. Tentando de novo…");
            synchronized (sino) { if (!chamado) try { sino.wait(espera); } catch (InterruptedException e) { return; } }
            if (s != 200 && s != 401) espera = Math.min(Math.max(espera, 5000) * 2, 5 * 60000);
        }
    }

    private void chegou(String dados) {
        try {
            JSONObject m = new JSONObject(dados); if (!"venda".equals(m.optString("tipo"))) return;
            JSONObject v = m.getJSONObject("id");
            Avisos.venda(this, v.getString("titulo") + ": " + v.getString("valor"), v.optString("texto"), "fundo");
        } catch (org.json.JSONException e) { /* linha que não é de venda */ }
    }
}
