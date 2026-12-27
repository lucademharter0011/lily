package de.lily.app;

import android.media.AudioDeviceInfo;
import android.media.AudioManager;
import android.os.Build;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Ab Android 12 darf ein Gespräch nur mit der Erlaubnis BLUETOOTH_CONNECT über
 * ein Bluetooth-Headset laufen, sonst kommt der Ton aus dem Lautsprecher. Gefragt
 * wird einmal, und nur wenn gerade ein Bluetooth-Gerät für Ton verbunden ist.
 */
@CapacitorPlugin(
    name = "AudioRoute",
    permissions = { @Permission(alias = AudioRoutePlugin.BLUETOOTH, strings = { "android.permission.BLUETOOTH_CONNECT" }) }
)
public class AudioRoutePlugin extends Plugin {

    static final String BLUETOOTH = "bluetooth";

    /** Vor dem Öffnen des Mikrofons aufrufen. */
    @PluginMethod
    public void prepare(PluginCall call) {
        boolean ask = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
            && getPermissionState(BLUETOOTH) == PermissionState.PROMPT
            && bluetoothConnected();
        if (ask) requestPermissionForAlias(BLUETOOTH, call, "afterPermission");
        else call.resolve();
    }

    @PermissionCallback
    private void afterPermission(PluginCall call) {
        call.resolve(); // auch bei „Nein“ weiter, dann eben über den Lautsprecher
    }

    private boolean bluetoothConnected() {
        AudioManager audio = getContext().getSystemService(AudioManager.class);
        for (AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            switch (device.getType()) {
                case AudioDeviceInfo.TYPE_BLUETOOTH_A2DP:
                case AudioDeviceInfo.TYPE_BLUETOOTH_SCO:
                case AudioDeviceInfo.TYPE_BLE_HEADSET:
                    return true;
                default:
                    break;
            }
        }
        return false;
    }
}
