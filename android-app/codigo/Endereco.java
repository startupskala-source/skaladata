package com.skaladata.app;

import android.net.Uri;
import java.io.IOException;
import java.io.InputStream;
import java.net.ConnectException;
import java.net.HttpURLConnection;
import java.net.SocketTimeoutException;
import java.net.URI;
import java.net.URL;
import java.net.UnknownHostException;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import javax.net.ssl.SSLException;
import org.json.JSONException;
import org.json.JSONObject;

/** Regras do endereço: http só na rede local, https na internet. */
final class Endereco {
    static final class Invalido extends Exception { Invalido(String m) { super(m); } }
    private static final Pattern IP = Pattern.compile("(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})\\.(\\d{1,3})");
    private Endereco() {}

    /** Aceita o que a pessoa digitar e devolve só a origem, ex.: http://192.168.0.10:4390 */
    static String normalizar(String digitado) throws Invalido {
        String t = digitado.trim();
        if (t.isEmpty()) throw new Invalido("Digite o endereço do seu SkalaData.");
        boolean semEsquema = !t.matches("(?i)[a-z][a-z0-9+.-]*://.*");
        URI u;
        try { u = new URI((semEsquema ? "http://" : "") + t); } catch (Exception e) { throw new Invalido("Esse endereço não parece certo. Exemplo: 192.168.0.10:4390"); }
        if (u.getHost() == null || u.getUserInfo() != null || u.getPort() > 65535) throw new Invalido("Esse endereço não parece certo. Exemplo: 192.168.0.10:4390");
        String host = u.getHost().toLowerCase(Locale.ROOT), esquema = u.getScheme().toLowerCase(Locale.ROOT);
        if (semEsquema) esquema = local(host) ? "http" : "https";
        if (!esquema.equals("http") && !esquema.equals("https")) throw new Invalido("Use um endereço que comece com http:// ou https://");
        if (esquema.equals("http") && !local(host)) throw new Invalido("Na internet, o endereço precisa começar com https://. O http:// só é aceito na rede de casa.");
        int porta = u.getPort();
        if (porta < 0 && semEsquema && esquema.equals("http")) porta = 4390; // porta padrão do SkalaData
        if (porta == (esquema.equals("http") ? 80 : 443)) porta = -1;
        return esquema + "://" + host + (porta < 0 ? "" : ":" + porta);
    }

    /** Só faixas privadas (RFC 1918), o próprio aparelho e nomes .local contam como rede local. */
    static boolean local(String host) {
        if (host == null) return false;
        if (host.equals("localhost") || host.endsWith(".local")) return true;
        Matcher m = IP.matcher(host);
        if (!m.matches()) return false;
        int[] n = new int[4];
        for (int i = 0; i < 4; i++) { n[i] = Integer.parseInt(m.group(i + 1)); if (n[i] > 255) return false; }
        return n[0] == 10 || n[0] == 127 || (n[0] == 192 && n[1] == 168) || (n[0] == 172 && n[1] >= 16 && n[1] <= 31) || (n[0] == 169 && n[1] == 254);
    }

    static boolean mesmaOrigem(Uri u, String base) {
        if (u == null || u.getHost() == null || base == null) return false;
        Uri b = Uri.parse(base);
        return b.getScheme().equalsIgnoreCase(u.getScheme()) && b.getHost().equalsIgnoreCase(u.getHost()) && porta(b) == porta(u);
    }
    private static int porta(Uri u) { return u.getPort() >= 0 ? u.getPort() : "https".equalsIgnoreCase(u.getScheme()) ? 443 : 80; }

    /** Nunca segue redirecionamento: ele poderia sair da rede local em http. */
    static HttpURLConnection ligar(String url, int espera, int leitura) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setInstanceFollowRedirects(false); c.setConnectTimeout(espera); c.setReadTimeout(leitura); c.setUseCaches(false);
        return c;
    }

    /** Devolve null se for um SkalaData funcionando, ou o motivo em português. Não chamar na tela principal. */
    static String testar(String base) {
        HttpURLConnection c = null;
        try {
            c = ligar(base + "/api/inicio", 6000, 8000);
            int s = c.getResponseCode();
            if (s >= 300 && s < 400) return "Esse endereço manda para outro lugar. Digite o endereço final do SkalaData" + (base.startsWith("http:") ? ", com https://." : ".");
            if (s >= 500) return "O computador respondeu, mas o SkalaData está com problema (erro " + s + ").";
            if (s != 200) return "Achei um endereço, mas não é o SkalaData.";
            byte[] b = new byte[4096]; int n = 0, l;
            try (InputStream i = c.getInputStream()) { while (n < b.length && (l = i.read(b, n, b.length - n)) > 0) n += l; }
            JSONObject j = new JSONObject(new String(b, 0, n, StandardCharsets.UTF_8));
            return j.has("vazio") && j.has("usuario") ? null : "Achei um endereço, mas não é o SkalaData.";
        } catch (JSONException e) { return "Achei um endereço, mas não é o SkalaData.";
        } catch (UnknownHostException e) { return "Não achei esse endereço. Confira se digitou certo e se o celular está com internet.";
        } catch (SocketTimeoutException e) { return "O endereço não respondeu. Confira se o computador está ligado, se o celular está no mesmo Wi-Fi e se o Windows liberou o SkalaData no firewall.";
        } catch (SSLException e) { return "O certificado de segurança desse endereço não é válido. Por segurança, não vou abrir.";
        } catch (ConnectException e) { return "Não consegui chegar nesse endereço. Confira se o SkalaData está aberto para o celular e se os dois estão no mesmo Wi-Fi.";
        } catch (IOException e) { return "Não consegui chegar nesse endereço. Confira o Wi-Fi e se o SkalaData está aberto.";
        } finally { if (c != null) c.disconnect(); }
    }
}
