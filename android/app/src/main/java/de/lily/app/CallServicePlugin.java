package de.lily.app;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.core.content.ContextCompat;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

/**
 * Startet und stoppt den {@link CallService} aus der Web-App heraus.
 * Beim ersten Anruf fragt es einmal nach der Erlaubnis für Benachrichtigungen,
 * damit „Gespräch läuft“ sichtbar ist (der Dienst läuft auch ohne).
 */
@CapacitorPlugin(
    name = "CallService",
    permissions = { @Permission(alias = CallServicePlugin.NOTIFICATIONS, strings = { "android.permission.POST_NOTIFICATIONS" }) }
)
public class CallServicePlugin extends Plugin {

    static final String NOTIFICATIONS = "notifications";

    /** Läuft gerade ein Gespräch, für das es den Dienst braucht? */
    private boolean inCall;

    @PluginMethod
    public void start(PluginCall call) {
        // Ohne Mikrofon (Demo-Modus) verbietet Android einen Mikrofon-Dienst.
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO) != PackageManager.PERMISSION_GRANTED) {
            call.resolve();
            return;
        }
        inCall = true;
        startService(call.getString("text"));
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && getPermissionState(NOTIFICATIONS) == PermissionState.PROMPT) {
            requestPermissionForAlias(NOTIFICATIONS, call, "afterNotificationPermission");
            return;
        }
        call.resolve();
    }

    @PermissionCallback
    private void afterNotificationPermission(PluginCall call) {
        // Nach dem Erlauben die Benachrichtigung neu zeigen (vorher wurde sie verschluckt),
        // außer das Gespräch ist inzwischen vorbei.
        if (inCall) startService(call.getString("text"));
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        if (inCall) startService(call.getString("text"));
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        inCall = false;
        getContext().stopService(new Intent(getContext(), CallService.class));
        call.resolve();
    }

    private void startService(String text) {
        Intent intent = new Intent(getContext(), CallService.class).putExtra(CallService.EXTRA_TEXT, text);
        try {
            // Bewusst nicht startForegroundService(): Dort beendet Android die ganze App,
            // falls der Dienst danach nicht in den Vordergrund darf.
            getContext().startService(intent);
        } catch (RuntimeException e) {
            // App gerade im Hintergrund – Start nicht erlaubt. Die Web-App versucht es
            // noch einmal, sobald sie wieder sichtbar ist.
        }
    }

    @Override
    protected void handleOnDestroy() {
        getContext().stopService(new Intent(getContext(), CallService.class));
    }
}
