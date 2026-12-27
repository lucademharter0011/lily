package de.lily.app;

import android.annotation.SuppressLint;
import android.content.Intent;
import android.net.Uri;
import android.provider.Settings;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * Öffnet die Android-Einstellungen von lily. Hat jemand das Mikrofon zweimal
 * abgelehnt, fragt Android nicht mehr nach – dann geht es nur noch dort.
 */
@CapacitorPlugin(name = "AppSettings")
public class AppSettingsPlugin extends Plugin {

    @PluginMethod
    public void open(PluginCall call) {
        Uri app = Uri.fromParts("package", getContext().getPackageName(), null);
        getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS, app));
        call.resolve();
    }

    /**
     * Kennung für Blockieren und Sperren. Android vergibt sie je App und Gerät, andere
     * Apps sehen eine andere. Sie bleibt nach einer Neuinstallation gleich.
     */
    @SuppressLint("HardwareIds")
    @PluginMethod
    public void deviceId(PluginCall call) {
        String id = Settings.Secure.getString(getContext().getContentResolver(), Settings.Secure.ANDROID_ID);
        call.resolve(new JSObject().put("id", id));
    }
}
