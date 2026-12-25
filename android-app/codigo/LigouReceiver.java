package com.skaladata.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Religa os avisos depois de reiniciar o celular ou atualizar o app, se a pessoa tiver ligado. */
public class LigouReceiver extends BroadcastReceiver {
    @Override public void onReceive(Context c, Intent i) { if (Avisos.fundo(c)) AvisosService.acertar(c); }
}
