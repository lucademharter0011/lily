package de.lily.app;

import android.os.Bundle;
import androidx.activity.EdgeToEdge;
import com.getcapacitor.BridgeActivity;

public class MainActivity extends BridgeActivity {

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        // Eigene Plugins vor super.onCreate registrieren
        registerPlugin(LocalNetworkPlugin.class);
        registerPlugin(CallServicePlugin.class);
        registerPlugin(AppSettingsPlugin.class);
        registerPlugin(AudioRoutePlugin.class);
        registerPlugin(SignInPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);
    }
}
