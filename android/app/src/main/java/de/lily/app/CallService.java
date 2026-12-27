package de.lily.app;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.util.Log;
import androidx.core.app.NotificationCompat;

/**
 * Hält einen laufenden Anruf am Leben, wenn die App in den Hintergrund geht.
 *
 * Ohne diesen Dienst friert Android die App nach kurzer Zeit ein (der Server
 * trennt dann die Verbindung) und schaltet ihr Mikrofon stumm. Solange er läuft,
 * zeigt Android die Benachrichtigung „Gespräch läuft“ – ein Tipp darauf führt
 * zurück in den Anruf.
 */
public class CallService extends Service {

    static final String EXTRA_TEXT = "text";
    private static final String CHANNEL_ID = "calls";
    private static final int NOTIFICATION_ID = 1;
    private static final String TAG = "lily";

    private boolean active;

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String text = intent != null ? intent.getStringExtra(EXTRA_TEXT) : null;
        Notification notification = buildNotification(text != null ? text : "Gespräch läuft");
        if (active) {
            // Nur den Text ändern. Ein zweites startForeground() könnte Android im
            // Hintergrund ablehnen – und damit das laufende Gespräch beenden.
            getSystemService(NotificationManager.class).notify(NOTIFICATION_ID, notification);
            return START_NOT_STICKY;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
            active = true;
        } catch (RuntimeException e) {
            // z. B. wenn die App beim Start schon im Hintergrund war – dann eben ohne
            Log.w(TAG, "Anruf-Dienst konnte nicht starten", e);
            stopSelf();
        }
        return START_NOT_STICKY;
    }

    private Notification buildNotification(String text) {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager.getNotificationChannel(CHANNEL_ID) == null) {
            NotificationChannel channel = new NotificationChannel(CHANNEL_ID, "Laufende Gespräche", NotificationManager.IMPORTANCE_LOW);
            channel.setDescription("Zeigt an, dass ein lily-Gespräch läuft, während die App im Hintergrund ist.");
            channel.setShowBadge(false);
            manager.createNotificationChannel(channel);
        }

        Intent open = new Intent(this, MainActivity.class).setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT);
        PendingIntent contentIntent = PendingIntent.getActivity(this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_lily)
            .setColor(0xFFFF6FA8)
            .setContentTitle("lily")
            .setContentText(text)
            .setContentIntent(contentIntent)
            .setOngoing(true)
            .setSilent(true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE)
            .build();
    }

    @Override
    public void onTaskRemoved(Intent rootIntent) {
        // App aus der Übersicht weggewischt: Gespräch ist vorbei.
        stopSelf();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
