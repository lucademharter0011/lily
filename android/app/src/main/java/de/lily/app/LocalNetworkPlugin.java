package de.lily.app;

import android.content.pm.PackageManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Ab Android 17 braucht eine App die Erlaubnis "Geräte im lokalen Netzwerk",
 * um einen Server im WLAN (oder den PC aus dem Emulator) zu erreichen.
 * Die Web-App fragt sie nur an, wenn die Server-Adresse im lokalen Netz liegt.
 */
@CapacitorPlugin(
    name = "LocalNetwork",
    permissions = { @Permission(alias = LocalNetworkPlugin.ALIAS, strings = { LocalNetworkPlugin.PERMISSION }) }
)
public class LocalNetworkPlugin extends Plugin {

    static final String ALIAS = "localNetwork";
    static final String PERMISSION = "android.permission.ACCESS_LOCAL_NETWORK";

    /** Ältere Android-Versionen kennen die Berechtigung nicht – dort ist nichts zu tun. */
    private boolean needed() {
        try {
            getContext().getPackageManager().getPermissionInfo(PERMISSION, 0);
            return true;
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    private boolean granted() {
        return !needed() || getPermissionState(ALIAS) == PermissionState.GRANTED;
    }

    @PluginMethod
    public void check(PluginCall call) {
        answer(call, granted());
    }

    @PluginMethod
    public void request(PluginCall call) {
        if (granted()) {
            answer(call, true);
            return;
        }
        requestPermissionForAlias(ALIAS, call, "onPermissionResult");
    }

    @PermissionCallback
    private void onPermissionResult(PluginCall call) {
        answer(call, granted());
    }

    private void answer(PluginCall call, boolean ok) {
        JSObject result = new JSObject();
        result.put("granted", ok);
        call.resolve(result);
    }
}
