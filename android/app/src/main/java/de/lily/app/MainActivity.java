package de.lily.app;

import android.os.Bundle;
import android.os.SystemClock;
import android.view.View;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.core.splashscreen.SplashScreen;
import androidx.core.splashscreen.SplashScreenViewProvider;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.WebViewListener;

public class MainActivity extends BridgeActivity {

    /** So lange bleibt Androids Startbild höchstens stehen, falls die Seite nicht lädt. */
    private static final long SPLASH_MAX_MS = 3000;

    private boolean pageVisible = false;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Androids Startbild bleibt, bis die Seite zu sehen ist. Dort steht dieselbe Lilie an derselben
        // Stelle, deshalb wird hart umgeschaltet statt ausgeblendet.
        long started = SystemClock.uptimeMillis();
        SplashScreen splash = SplashScreen.installSplashScreen(this);
        splash.setKeepOnScreenCondition(() -> !pageVisible && SystemClock.uptimeMillis() - started < SPLASH_MAX_MS);
        splash.setOnExitAnimationListener(SplashScreenViewProvider::remove);

        // Eigene Plugins vor super.onCreate registrieren
        registerPlugin(LocalNetworkPlugin.class);
        registerPlugin(CallServicePlugin.class);
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(AudioRoutePlugin.class);
        registerPlugin(SignInPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
        getBridge().addWebViewListener(new WebViewListener() {
            @Override
            public void onPageCommitVisible(WebView view, String url) {
                pageVisible = true;
            }
        });
    }

    @Override
    public void onWindowFocusChanged(boolean hasFocus) {
        super.onWindowFocusChanged(hasFocus);
        // Auch nach Dialogen und App-Wechseln, denn Android blendet die Tasten dabei wieder ein.
        if (hasFocus) hideButtons();
    }

    /**
     * Blendet die Tasten Zurück, Start und Übersicht aus. Ein Wisch vom unteren Rand holt sie kurz
     * zurück. Bei Gestensteuerung bleibt alles, wie es ist: Dort stört nur ein schmaler Strich, und
     * die Zurück-Geste bräuchte sonst zwei Wischer.
     */
    private void hideButtons() {
        View view = getWindow().getDecorView();
        WindowInsetsCompat insets = ViewCompat.getRootWindowInsets(view);
        if (insets == null || insets.getInsets(WindowInsetsCompat.Type.tappableElement()).bottom == 0) return;
        WindowInsetsControllerCompat bars = WindowCompat.getInsetsController(getWindow(), view);
        bars.setSystemBarsBehavior(WindowInsetsControllerCompat.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        bars.hide(WindowInsetsCompat.Type.navigationBars());
    }
}
