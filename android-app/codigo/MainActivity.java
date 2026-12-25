package com.skaladata.app;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.ActivityNotFoundException;
import android.content.ContentValues;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.Insets;
import android.net.Uri;
import android.net.http.SslError;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.Message;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.View;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.inputmethod.InputMethodManager;
import android.webkit.CookieManager;
import android.webkit.JsResult;
import android.webkit.MimeTypeMap;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.SslErrorHandler;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.TextView;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import androidx.webkit.JavaScriptReplyProxy;
import androidx.webkit.WebViewCompat;
import androidx.webkit.WebViewFeature;
import java.io.ByteArrayInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Locale;
import java.util.function.Consumer;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

public class MainActivity extends Activity {
    static volatile boolean visivel;
    private static final int ARQUIVO = 10, MICROFONE = 11, AVISAR = 12;
    private static final String OPCOES = "com.skaladata.app.OPCOES";

    private String base;
    private WebView web, webVisor;
    private View carregando, telaEndereco, telaErro, visor;
    private FrameLayout telaCheia;
    private WebChromeClient.CustomViewCallback fecharCheia;
    private ValueCallback<Uri[]> escolha;
    private Consumer<Boolean> resposta;
    private JavaScriptReplyProxy pagina;
    private Gravador gravador;
    private boolean paginaBoa, falhou, conferindo;

    @Override protected void onCreate(Bundle salvo) {
        super.onCreate(salvo);
        setContentView(R.layout.tela);
        carregando = findViewById(R.id.tela_carregando); telaEndereco = findViewById(R.id.tela_endereco); telaErro = findViewById(R.id.tela_erro);
        visor = findViewById(R.id.visor); telaCheia = findViewById(R.id.tela_cheia); gravador = new Gravador(this);
        margens();
        if (Build.VERSION.SDK_INT >= 33) getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::voltar);
        findViewById(R.id.bt_conectar).setOnClickListener(v -> conectar());
        ((EditText) findViewById(R.id.campo_endereco)).setOnEditorActionListener((v, a, e) -> { conectar(); return true; });
        findViewById(R.id.bt_cancelar).setOnClickListener(v -> { teclado(false); telaEndereco.setVisibility(View.GONE); });
        findViewById(R.id.bt_tentar).setOnClickListener(v -> { carregando.setVisibility(View.VISIBLE); telaErro.setVisibility(View.GONE); conferir(); });
        findViewById(R.id.bt_trocar).setOnClickListener(v -> pedirEndereco());
        findViewById(R.id.bt_fechar).setOnClickListener(v -> fecharVisor());

        base = Avisos.base(this);
        if (base == null) { pedirEndereco(); return; }
        criarWeb();
        carregando.setVisibility(View.VISIBLE);
        if (salvo == null || web.restoreState(salvo) == null) web.loadUrl(base + "/");
        if (salvo == null) atalho(getIntent());
        AvisosService.acertar(this);
    }

    /** O sistema desenha por baixo das barras; aqui a tela inteira respeita barras, recorte da câmera e teclado. */
    private void margens() {
        if (Build.VERSION.SDK_INT >= 30) getWindow().setDecorFitsSystemWindows(false);
        findViewById(R.id.raiz).setOnApplyWindowInsetsListener((v, i) -> {
            if (Build.VERSION.SDK_INT >= 30) {
                Insets b = i.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.displayCutout() | WindowInsets.Type.ime());
                v.setPadding(b.left, b.top, b.right, b.bottom);
                return WindowInsets.CONSUMED;
            }
            v.setPadding(i.getSystemWindowInsetLeft(), i.getSystemWindowInsetTop(), i.getSystemWindowInsetRight(), i.getSystemWindowInsetBottom());
            return i.consumeSystemWindowInsets();
        });
    }

    @Override protected void onNewIntent(Intent i) { super.onNewIntent(i); atalho(i); }
    private void atalho(Intent i) { if (i != null && OPCOES.equals(i.getAction()) && base != null) opcoes(); }
    @Override protected void onStart() { super.onStart(); visivel = true; }
    @Override protected void onResume() {
        super.onResume();
        if (web == null) return;
        dizer("permissao", "valor", Avisos.permitido(this) ? "granted" : "default");
        if (paginaBoa || telaErro.getVisibility() == View.VISIBLE) conferir();
    }
    @Override protected void onStop() {
        super.onStop(); visivel = false; CookieManager.getInstance().flush();
        // Fora da tela o Android corta o microfone: encerra e deixa o que já foi gravado como anexo.
        if (gravador.gravando()) { gravador.fechar(); dizer("pausar", null, null); }
    }
    @Override protected void onSaveInstanceState(Bundle s) { super.onSaveInstanceState(s); if (web != null && paginaBoa) web.saveState(s); }
    @Override protected void onDestroy() {
        gravador.cancelar(); fecharVisor();
        if (web != null) { ((ViewGroup) web.getParent()).removeView(web); web.destroy(); web = null; }
        super.onDestroy();
    }

    // ---- endereço ----
    private void pedirEndereco() {
        carregando.setVisibility(View.GONE); telaEndereco.setVisibility(View.VISIBLE);
        findViewById(R.id.erro_endereco).setVisibility(View.GONE);
        findViewById(R.id.bt_cancelar).setVisibility(base == null ? View.GONE : View.VISIBLE);
        if (base != null) ((EditText) findViewById(R.id.campo_endereco)).setText(base);
    }
    private void conectar() {
        TextView erro = findViewById(R.id.erro_endereco); TextView botao = findViewById(R.id.bt_conectar);
        if (!botao.isEnabled()) return;
        String novo;
        try { novo = Endereco.normalizar(((EditText) findViewById(R.id.campo_endereco)).getText().toString()); }
        catch (Endereco.Invalido e) { erro.setText(e.getMessage()); erro.setVisibility(View.VISIBLE); return; }
        teclado(false); erro.setVisibility(View.GONE); botao.setEnabled(false); botao.setText("Procurando…");
        new Thread(() -> {
            String motivo = Endereco.testar(novo);
            runOnUiThread(() -> {
                if (isDestroyed()) return;
                botao.setEnabled(true); botao.setText("Conectar");
                if (motivo != null) { erro.setText(motivo); erro.setVisibility(View.VISIBLE); return; }
                Avisos.prefs(this).edit().putString("base", novo).commit();
                stopService(new Intent(this, AvisosService.class)); // recomeça já no endereço novo
                startActivity(Intent.makeRestartActivityTask(getComponentName()));
            });
        }).start();
    }
    private void teclado(boolean mostrar) { if (!mostrar) getSystemService(InputMethodManager.class).hideSoftInputFromWindow(telaEndereco.getWindowToken(), 0); }

    // ---- conexão ----
    private void erro(String motivo) {
        ((TextView) findViewById(R.id.texto_erro)).setText(motivo + "\n\n" + base);
        carregando.setVisibility(View.GONE); telaErro.setVisibility(View.VISIBLE); teclado(false);
    }
    /** Testa de verdade antes de assustar: duas tentativas. Se a página estava boa, ela continua aberta por baixo. */
    private void conferir() {
        if (conferindo) return; conferindo = true;
        new Thread(() -> {
            String m = Endereco.testar(base);
            if (m != null) { try { Thread.sleep(1500); } catch (InterruptedException e) { /* segue */ } m = Endereco.testar(base); }
            String motivo = m;
            runOnUiThread(() -> {
                conferindo = false; if (isDestroyed() || web == null) return;
                if (motivo != null) { erro(motivo); return; }
                if (paginaBoa) { telaErro.setVisibility(View.GONE); carregando.setVisibility(View.GONE); }
                else { carregando.setVisibility(View.VISIBLE); telaErro.setVisibility(View.GONE); if (web.getUrl() == null || !Endereco.mesmaOrigem(Uri.parse(web.getUrl()), base)) web.loadUrl(base + "/"); else web.reload(); }
            });
        }).start();
    }

    // ---- página ----
    @SuppressLint("SetJavaScriptEnabled")
    private void criarWeb() {
        web = new WebView(this);
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0) WebView.setWebContentsDebuggingEnabled(true);
        ajustar(web);
        web.getSettings().setSupportMultipleWindows(true);
        web.setWebViewClient(new Cliente() {
            @Override public void onPageStarted(WebView v, String u, Bitmap b) { falhou = false; gravador.cancelar(); }
            @Override public void onPageFinished(WebView v, String u) {
                if (falhou) return;
                paginaBoa = true; carregando.setVisibility(View.GONE); telaErro.setVisibility(View.GONE);
                CookieManager.getInstance().flush(); AvisosService.acertar(MainActivity.this); // o login pode ter mudado
                preparar();
            }
            @Override void caiu(String motivo) { falhou = true; paginaBoa = false; erro(motivo); }
        });
        web.setWebChromeClient(new Chrome());
        if (WebViewFeature.isFeatureSupported(WebViewFeature.WEB_MESSAGE_LISTENER) && WebViewFeature.isFeatureSupported(WebViewFeature.DOCUMENT_START_SCRIPT)) {
            WebViewCompat.addWebMessageListener(web, "SkalaNativo", Collections.singleton(base), (v, m, origem, principal, r) -> { if (principal) { pagina = r; chegou(m.getData(), r); } });
            try (InputStream i = getAssets().open("ponte.js")) {
                byte[] b = new byte[i.available()]; int n = 0, l; while (n < b.length && (l = i.read(b, n, b.length - n)) > 0) n += l;
                WebViewCompat.addDocumentStartJavaScript(web, new String(b, 0, n, StandardCharsets.UTF_8).replace("__PERMISSAO__", Avisos.permitido(this) ? "granted" : "default"), Collections.singleton(base));
            } catch (IOException e) { throw new IllegalStateException(e); }
        } else avisar("Atualize o “Android System WebView” na Play Store para gravar voz e receber avisos.");
        ((ViewGroup) findViewById(R.id.lugar_web)).addView(web, -1, -1);
    }
    @SuppressLint("SetJavaScriptEnabled")
    private void ajustar(WebView w) {
        WebSettings s = w.getSettings();
        s.setJavaScriptEnabled(true); s.setDomStorageEnabled(true); s.setMediaPlaybackRequiresUserGesture(false);
        s.setAllowFileAccess(false); s.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        w.setOverScrollMode(View.OVER_SCROLL_NEVER); w.setBackgroundColor(getColor(R.color.preto));
        w.setDownloadListener((url, ua, disp, mime, tam) -> { if (!url.startsWith("blob:")) baixar(Uri.parse(url)); });
    }

    private abstract class Cliente extends WebViewClient {
        abstract void caiu(String motivo);
        @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest r) {
            if (Endereco.mesmaOrigem(r.getUrl(), base)) return false;
            if (r.isForMainFrame()) abrirFora(r.getUrl());
            return true;
        }
        @Override public WebResourceResponse shouldInterceptRequest(WebView v, WebResourceRequest r) {
            Uri u = r.getUrl();
            if ("http".equalsIgnoreCase(u.getScheme()) && !Endereco.local(u.getHost())) return new WebResourceResponse("text/plain", "utf-8", 403, "Bloqueado", null, new ByteArrayInputStream(new byte[0]));
            return null;
        }
        @Override public void onReceivedError(WebView v, WebResourceRequest r, WebResourceError e) {
            if (r.isForMainFrame()) caiu("O SkalaData não respondeu. Confira se ele está aberto no computador e se o celular está no mesmo Wi-Fi.");
        }
        @Override public void onReceivedHttpError(WebView v, WebResourceRequest r, WebResourceResponse e) {
            if (r.isForMainFrame()) caiu("O endereço respondeu com erro " + e.getStatusCode() + ".");
        }
        @Override public void onReceivedSslError(WebView v, SslErrorHandler h, SslError e) { h.cancel(); caiu("O certificado de segurança desse endereço não é válido. Por segurança, não vou abrir."); }
        @Override public boolean onRenderProcessGone(WebView v, RenderProcessGoneDetail d) { startActivity(Intent.makeRestartActivityTask(getComponentName())); return true; }
    }

    private class Chrome extends WebChromeClient {
        @Override public boolean onShowFileChooser(WebView v, ValueCallback<Uri[]> r, FileChooserParams p) {
            if (escolha != null) escolha.onReceiveValue(null);
            escolha = r;
            List<String> tipos = new ArrayList<>();
            for (String grupo : p.getAcceptTypes()) for (String t : grupo.split(",")) {
                t = t.trim().toLowerCase(Locale.ROOT); if (t.isEmpty()) continue;
                if (t.contains("/")) { tipos.add(t); continue; }
                String m = MimeTypeMap.getSingleton().getMimeTypeFromExtension(t.replaceFirst("^\\.", "")); if (m != null && !tipos.contains(m)) tipos.add(m);
                if (t.equals(".m4a")) Collections.addAll(tipos, "audio/mp4", "audio/x-m4a");
                if (t.equals(".ogg")) Collections.addAll(tipos, "audio/ogg", "application/ogg");
            }
            Intent i = new Intent(Intent.ACTION_GET_CONTENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
            if (!tipos.isEmpty()) i.putExtra(Intent.EXTRA_MIME_TYPES, tipos.toArray(new String[0]));
            if (p.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE) i.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, true);
            try { startActivityForResult(i, ARQUIVO); } catch (ActivityNotFoundException e) { escolha = null; avisar("Não achei um app de arquivos neste celular"); return false; }
            return true;
        }
        /** target="_blank": arquivo do próprio sistema abre no visor; o resto vai para o navegador. */
        @Override public boolean onCreateWindow(WebView v, boolean dialogo, boolean gesto, Message m) {
            if (!gesto) return false;
            WebView t = new WebView(MainActivity.this);
            t.setWebViewClient(new WebViewClient() {
                private boolean foi;
                private void ir(WebView w, Uri u) { if (foi) return; foi = true; w.stopLoading(); if (web != null) web.post(w::destroy); if (Endereco.mesmaOrigem(u, base)) abrirVisor(u); else abrirFora(u); }
                @Override public boolean shouldOverrideUrlLoading(WebView w, WebResourceRequest r) { ir(w, r.getUrl()); return true; }
                @Override public void onPageStarted(WebView w, String u, Bitmap b) { if (!u.startsWith("about:")) ir(w, Uri.parse(u)); }
            });
            ((WebView.WebViewTransport) m.obj).setWebView(t); m.sendToTarget(); return true;
        }
        @Override public void onShowCustomView(View v, CustomViewCallback c) {
            if (fecharCheia != null) { c.onCustomViewHidden(); return; }
            fecharCheia = c; telaCheia.addView(v, -1, -1); telaCheia.setVisibility(View.VISIBLE);
        }
        @Override public void onHideCustomView() { telaCheia.removeAllViews(); telaCheia.setVisibility(View.GONE); if (fecharCheia != null) { fecharCheia.onCustomViewHidden(); fecharCheia = null; } }
        @Override public boolean onJsAlert(WebView v, String u, String m, JsResult r) { return perguntar(m, r, false); }
        @Override public boolean onJsConfirm(WebView v, String u, String m, JsResult r) { return perguntar(m, r, true); }
        private boolean perguntar(String m, JsResult r, boolean nao) {
            AlertDialog.Builder b = new AlertDialog.Builder(MainActivity.this).setMessage(m).setPositiveButton("OK", (d, x) -> r.confirm()).setOnCancelListener(d -> r.cancel());
            if (nao) b.setNegativeButton("Cancelar", (d, x) -> r.cancel());
            b.show(); return true;
        }
    }

    private void abrirFora(Uri u) {
        String e = u.getScheme() == null ? "" : u.getScheme().toLowerCase(Locale.ROOT);
        if (!e.matches("https?|mailto|tel|whatsapp")) return;
        try { startActivity(new Intent(Intent.ACTION_VIEW, u).addCategory(Intent.CATEGORY_BROWSABLE)); } catch (ActivityNotFoundException x) { avisar("Nenhum app neste celular abre esse link"); }
    }

    // ---- visor de foto e página ----
    private void abrirVisor(Uri u) {
        fecharVisor();
        webVisor = new WebView(this); ajustar(webVisor);
        WebSettings s = webVisor.getSettings(); s.setBuiltInZoomControls(true); s.setDisplayZoomControls(false); s.setUseWideViewPort(true); s.setLoadWithOverviewMode(true);
        webVisor.setWebViewClient(new Cliente() { @Override void caiu(String motivo) { fecharVisor(); avisar("Não consegui abrir"); } });
        boolean arquivo = String.valueOf(u.getPath()).startsWith("/api/arquivos/");
        findViewById(R.id.bt_baixar).setVisibility(arquivo ? View.VISIBLE : View.GONE);
        findViewById(R.id.bt_baixar).setOnClickListener(v -> baixar(u));
        ((ViewGroup) findViewById(R.id.lugar_visor)).addView(webVisor, -1, -1);
        visor.setVisibility(View.VISIBLE); webVisor.loadUrl(u.toString());
    }
    private void fecharVisor() {
        if (webVisor == null) return;
        ((ViewGroup) webVisor.getParent()).removeView(webVisor); webVisor.destroy(); webVisor = null; visor.setVisibility(View.GONE);
    }

    // ---- voltar ----
    @SuppressLint("GestureBackNavigation") @Override public void onBackPressed() { voltar(); } // Android 12 ou mais antigo
    private void voltar() {
        if (fecharCheia != null) { fecharCheia.onCustomViewHidden(); return; }
        if (webVisor != null) { if (webVisor.canGoBack()) webVisor.goBack(); else fecharVisor(); return; }
        if (telaEndereco.getVisibility() == View.VISIBLE && base != null) { telaEndereco.setVisibility(View.GONE); return; }
        if (web == null || telaErro.getVisibility() == View.VISIBLE || !paginaBoa) { moveTaskToBack(true); return; }
        // Primeiro fecha a janela ou o menu aberto na página; depois volta no histórico; no começo, sai.
        web.evaluateJavascript("(()=>{const d=document.querySelector('dialog[open]');if(!d){const v=document.querySelector('.skala-menu .skala-veu');if(v)v.click();return !!v}const b=d.querySelector('[data-a=fechar],[data-a=fecharqr]');if(b)b.click();else d.close();return true})()", r -> {
            if ("true".equals(r) || web == null) return;
            if (web.canGoBack()) web.goBack(); else moveTaskToBack(true);
        });
    }

    // ---- recados da página ----
    private void dizer(String tipo, String k, String v) {
        if (pagina == null) return;
        try { JSONObject j = new JSONObject().put("tipo", tipo); if (k != null) j.put(k, v); pagina.postMessage(j.toString()); } catch (JSONException | RuntimeException e) { /* página já trocou */ }
    }
    private void responder(JavaScriptReplyProxy p, int id, String k, Object v) {
        try { p.postMessage(new JSONObject().put("id", id).put(k, v).toString()); } catch (JSONException | RuntimeException e) { /* página já trocou */ }
    }
    private void chegou(String dados, JavaScriptReplyProxy p) {
        try {
            JSONObject m = new JSONObject(dados); int id = m.optInt("id");
            switch (m.getString("tipo")) {
                case "microfone": pedir(Manifest.permission.RECORD_AUDIO, MICROFONE, "Para gravar voz, libere o microfone do SkalaData nas configurações do celular.", ok -> responder(p, id, "ok", ok)); break;
                case "gravar":
                    if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) { responder(p, id, "erro", "Libere o microfone"); break; }
                    try { gravador.comecar(); responder(p, id, "ok", true); } catch (IOException e) { avisar(e.getMessage()); responder(p, id, "erro", e.getMessage()); } break;
                case "parar": try { responder(p, id, "dados", Base64.encodeToString(gravador.pegar(), Base64.NO_WRAP)); } catch (IOException e) { responder(p, id, "erro", e.getMessage()); } break;
                case "permissaoAviso": pedirAviso(ok -> { responder(p, id, "valor", ok ? "granted" : "denied"); if (ok) ligarTudo(); }); break;
                case "aviso": Avisos.venda(this, m.getString("titulo"), m.optString("texto"), "pagina"); break;
                case "salvar": salvarPlanilha(m.getString("nome"), m.optString("mime"), m.getString("dados")); break;
                case "semrede": conferir(); break;
                case "opcoes": opcoes(); break;
                default:
            }
        } catch (JSONException e) { /* recado que não conheço */ }
    }

    // ---- permissões ----
    private void pedir(String qual, int codigo, String seNegado, Consumer<Boolean> r) {
        if (checkSelfPermission(qual) == PackageManager.PERMISSION_GRANTED) { r.accept(true); return; }
        if (resposta != null) { r.accept(false); return; }
        resposta = ok -> {
            if (!ok && !shouldShowRequestPermissionRationale(qual)) new AlertDialog.Builder(this).setMessage(seNegado).setNegativeButton("Agora não", null)
                .setPositiveButton("Abrir configurações", (d, x) -> startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, Uri.fromParts("package", getPackageName(), null)))).show();
            r.accept(ok);
        };
        requestPermissions(new String[] { qual }, codigo);
    }
    private void pedirAviso(Consumer<Boolean> r) {
        String t = "Para ver os avisos de venda, libere as notificações do SkalaData nas configurações do celular.";
        if (Build.VERSION.SDK_INT >= 33) pedir(Manifest.permission.POST_NOTIFICATIONS, AVISAR, t, ok -> r.accept(ok && Avisos.permitido(this)));
        else { if (!Avisos.permitido(this)) avisar(t); r.accept(Avisos.permitido(this)); }
    }
    @Override public void onRequestPermissionsResult(int c, String[] p, int[] g) {
        super.onRequestPermissionsResult(c, p, g); Consumer<Boolean> r = resposta; resposta = null;
        if (r != null) r.accept(g.length > 0 && g[0] == PackageManager.PERMISSION_GRANTED);
    }

    @Override protected void onActivityResult(int c, int s, Intent d) {
        super.onActivityResult(c, s, d);
        if (c != ARQUIVO || escolha == null) return;
        escolha.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(s, d)); escolha = null;
    }

    // ---- opções do app ----
    private void opcoes() {
        boolean on = Avisos.fundo(this);
        new AlertDialog.Builder(this).setTitle("Opções do app").setItems(new String[] {
            on ? "Avisar com o app fechado: ligado (toque para desligar)" : "Avisar com o app fechado: desligado (toque para ligar)",
            "Testar notificação no topo da tela", "Ajustes de notificação do celular",
            "Trocar endereço (" + base.replaceFirst("^https?://", "") + ")" }, (d, q) -> {
                if (q == 1) { testarTopo(); return; }
                if (q == 2) { ajustesAviso(); return; }
                if (q == 3) { pedirEndereco(); return; }
                if (on) { fundo(false); return; }
                new AlertDialog.Builder(this).setTitle("Avisar com o app fechado")
                    .setMessage("O app fica ligado ao seu SkalaData e avisa a cada venda. Enquanto isso, o Android mostra um aviso fixo na barra.\n\nSó funciona se o celular alcançar o SkalaData: no http de casa, só dentro do seu Wi-Fi. Alguns celulares fecham apps parados; se os avisos falharem, deixe a bateria do SkalaData em “Sem restrições”.")
                    .setNegativeButton("Agora não", null).setPositiveButton("Ligar", (x, y) -> pedirAviso(ok -> { if (ok) ligarTudo(); })).show();
            }).setNegativeButton("Fechar", null).show();
    }
    /** Na primeira vez depois do login: deixa a venda descer no topo da tela, com som, mesmo com o app fechado. */
    private void preparar() {
        String k = CookieManager.getInstance().getCookie(base);
        if (k == null || !k.contains("skala=") || Avisos.prefs(this).getBoolean("preparou", false) || isFinishing() || !visivel) return;
        Avisos.prefs(this).edit().putBoolean("preparou", true).apply();
        new AlertDialog.Builder(this).setTitle("Receber as vendas no topo da tela?")
            .setMessage("A cada venda, desce uma notificação com som de caixa, mesmo com o app fechado ou com você em outro app.\n\nToque em Ativar e permita o que o celular perguntar.")
            .setNegativeButton("Agora não", null).setPositiveButton("Ativar", (d, x) -> pedirAviso(ok -> { if (ok) { dizer("permissao", "valor", "granted"); ligarTudo(); } })).show();
    }
    private void ligarTudo() {
        if (!Avisos.fundo(this)) fundo(true);
        semEconomia();
    }
    /** Com a tela apagada, o Android corta a rede de quem está na economia de bateria. */
    @SuppressLint("BatteryLife")
    private void semEconomia() {
        if (getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(getPackageName())) return;
        try { startActivity(new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS, Uri.fromParts("package", getPackageName(), null))); } catch (RuntimeException e) { /* celular sem essa tela */ }
    }
    private void ajustesAviso() { startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName())); }
    /** Não depende do sistema: prova que o celular mostra. Cinco segundos dão tempo de sair para a tela inicial. */
    private void testarTopo() {
        pedirAviso(ok -> {
            if (!ok) return;
            if (!Avisos.topo(this)) { new AlertDialog.Builder(this).setTitle("O celular está segurando o aviso").setMessage("As notificações de venda estão em modo silencioso. Abra os ajustes, toque em Vendas e escolha com som e pop-up na tela.").setNegativeButton("Agora não", null).setPositiveButton("Abrir ajustes", (d, x) -> ajustesAviso()).show(); return; }
            if (Avisos.mudo(this)) { new AlertDialog.Builder(this).setTitle("Seu celular está sem som").setMessage("Ele está no silencioso, no vibrar ou com o volume de notificação no zero. A venda desce, mas sem som.").setNegativeButton("Testar assim mesmo", (d, x) -> mandarTeste()).setPositiveButton("Abrir ajustes de som", (d, x) -> startActivity(new Intent(Settings.ACTION_SOUND_SETTINGS))).show(); return; }
            mandarTeste();
        });
    }
    private void mandarTeste() {
            avisar("Vá para a tela inicial. Chega em 5 segundos.");
            android.content.Context c = getApplicationContext(); new Handler(Looper.getMainLooper()).postDelayed(() -> Avisos.venda(c, "🤑 Venda aprovada: R$ 27,90", "Boa, chefe! As notificações estão funcionando.", "teste"), 5000);
    }
    private void fundo(boolean ligar) { Avisos.prefs(this).edit().putBoolean("fundo", ligar).commit(); AvisosService.acertar(this); avisar(ligar ? "Avisos com o app fechado ligados" : "Avisos com o app fechado desligados"); }

    // ---- downloads (pasta Downloads do celular) ----
    private void baixar(Uri u) {
        if (!Endereco.mesmaOrigem(u, base)) { abrirFora(u); return; }
        avisar("Baixando…");
        new Thread(() -> {
            HttpURLConnection c = null;
            try {
                c = Endereco.ligar(u.toString(), 10000, 30000);
                String k = CookieManager.getInstance().getCookie(base); if (k != null) c.setRequestProperty("Cookie", k);
                if (c.getResponseCode() != 200) throw new IOException("erro " + c.getResponseCode());
                String nome = null, disp = c.getHeaderField("Content-Disposition"), mime = c.getContentType();
                if (disp != null) { Matcher m = Pattern.compile("(?i)filename\\*=UTF-8''([^;]+)").matcher(disp); if (m.find()) nome = Uri.decode(m.group(1)); }
                try (InputStream i = c.getInputStream()) { guardar(nome == null ? u.getLastPathSegment() : nome, mime == null ? "" : mime.split(";")[0].trim(), i, c.getContentLengthLong()); }
            } catch (IOException | RuntimeException e) { runOnUiThread(() -> avisar("Não consegui baixar o arquivo")); }
            finally { if (c != null) c.disconnect(); }
        }).start();
    }
    private void salvarPlanilha(String nome, String mime, String dados) {
        new Thread(() -> {
            try { byte[] b = Base64.decode(dados, Base64.DEFAULT); guardar(nome, mime, new ByteArrayInputStream(b), b.length); }
            catch (IOException | RuntimeException e) { runOnUiThread(() -> avisar("Não consegui salvar o arquivo")); }
        }).start();
    }
    private void guardar(String nome, String mime, InputStream dados, long tamanho) throws IOException {
        nome = nome.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]", "-").replaceFirst("^\\.+", "").trim();
        if (nome.isEmpty()) nome = "arquivo"; if (nome.length() > 120) nome = nome.substring(nome.length() - 120);
        int ponto = nome.lastIndexOf('.'); String porExt = ponto < 0 ? null : MimeTypeMap.getSingleton().getMimeTypeFromExtension(nome.substring(ponto + 1).toLowerCase(Locale.ROOT));
        if (ponto < 0 && MimeTypeMap.getSingleton().getExtensionFromMimeType(mime) != null) nome += "." + MimeTypeMap.getSingleton().getExtensionFromMimeType(mime);
        String tipo = porExt != null ? porExt : mime.isEmpty() ? "application/octet-stream" : mime;
        ContentValues v = new ContentValues(); v.put(MediaStore.MediaColumns.DISPLAY_NAME, nome); v.put(MediaStore.MediaColumns.MIME_TYPE, tipo); v.put(MediaStore.MediaColumns.IS_PENDING, 1);
        Uri u = getContentResolver().insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, v); if (u == null) throw new IOException("sem espaço");
        try (OutputStream o = getContentResolver().openOutputStream(u)) {
            byte[] b = new byte[65536]; long n = 0; int l; while ((l = dados.read(b)) > 0) { o.write(b, 0, l); n += l; }
            if (tamanho >= 0 && n != tamanho) throw new IOException("incompleto");
        } catch (IOException | RuntimeException e) { getContentResolver().delete(u, null, null); throw e; }
        v.clear(); v.put(MediaStore.MediaColumns.IS_PENDING, 0); getContentResolver().update(u, v, null, null);
        String final_ = nome;
        runOnUiThread(() -> {
            if (isFinishing() || isDestroyed() || !visivel) { avisar("Salvo em Downloads: " + final_); return; }
            new AlertDialog.Builder(this).setTitle("Salvo em Downloads").setMessage(final_).setNegativeButton("Fechar", null).setPositiveButton("Abrir", (d, x) -> {
                try { startActivity(new Intent(Intent.ACTION_VIEW).setDataAndType(u, tipo).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)); } catch (ActivityNotFoundException e) { avisar("Nenhum app neste celular abre esse arquivo"); }
            }).show();
        });
    }
    private void avisar(String t) { Toast.makeText(getApplicationContext(), t, Toast.LENGTH_LONG).show(); }
}
