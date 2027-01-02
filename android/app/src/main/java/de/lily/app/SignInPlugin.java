package de.lily.app;

import android.app.Activity;
import android.os.CancellationSignal;
import androidx.annotation.NonNull;
import androidx.core.content.ContextCompat;
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialCancellationException;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.credentials.exceptions.NoCredentialException;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.libraries.identity.googleid.GetSignInWithGoogleOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;
import com.google.android.gms.tasks.Task;
import com.google.firebase.FirebaseApp;
import com.google.firebase.FirebaseException;
import com.google.firebase.FirebaseNetworkException;
import com.google.firebase.FirebaseOptions;
import com.google.firebase.FirebaseTooManyRequestsException;
import com.google.firebase.auth.AuthCredential;
import com.google.firebase.auth.AuthResult;
import com.google.firebase.auth.FirebaseAuth;
import com.google.firebase.auth.FirebaseAuthException;
import com.google.firebase.auth.FirebaseUser;
import com.google.firebase.auth.GoogleAuthProvider;
import com.google.firebase.auth.OAuthProvider;
import com.google.firebase.auth.PhoneAuthCredential;
import com.google.firebase.auth.PhoneAuthOptions;
import com.google.firebase.auth.PhoneAuthProvider;
import java.util.Collections;
import java.util.Locale;
import java.util.concurrent.TimeUnit;

/**
 * Anmelden mit Google, Apple oder SMS-Code. Google erlaubt das in einer App nicht im eingebauten
 * Browser. Wie im Web prüft Firebase nur, wer es ist: Der Ausweis geht an den lily-Server,
 * und der Eintrag bei Firebase wird gleich wieder gelöscht.
 */
@CapacitorPlugin(name = "SignIn")
public class SignInPlugin extends Plugin {

    private String verificationId;

    // Die Angaben stehen in values/firebase.xml, sie sind nicht geheim.
    private FirebaseAuth auth() {
        if (FirebaseApp.getApps(getContext()).isEmpty()) {
            FirebaseOptions options = new FirebaseOptions.Builder()
                .setProjectId(getContext().getString(R.string.firebase_project))
                .setApplicationId(getContext().getString(R.string.firebase_app))
                .setApiKey(getContext().getString(R.string.firebase_key))
                .build();
            FirebaseApp.initializeApp(getContext(), options);
        }
        FirebaseAuth auth = FirebaseAuth.getInstance();
        auth.setLanguageCode("de");
        return auth;
    }

    /** Kontoauswahl von Google. Ergebnis: { token, email } */
    @PluginMethod
    public void google(PluginCall call) {
        Activity activity = getActivity();
        GetCredentialRequest request = new GetCredentialRequest.Builder()
            .addCredentialOption(new GetSignInWithGoogleOption.Builder(activity.getString(R.string.google_client)).build())
            .build();
        CredentialManager.create(activity).getCredentialAsync(
            activity,
            request,
            new CancellationSignal(),
            ContextCompat.getMainExecutor(activity),
            new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                @Override
                public void onResult(GetCredentialResponse result) {
                    Credential credential = result.getCredential();
                    if (
                        !(credential instanceof CustomCredential) ||
                        !GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL.equals(credential.getType())
                    ) {
                        call.reject("Unerwartete Antwort von Google", "auth/internal-error");
                        return;
                    }
                    try {
                        String token = GoogleIdTokenCredential.createFrom(credential.getData()).getIdToken();
                        signIn(call, GoogleAuthProvider.getCredential(token, null));
                    } catch (Exception e) {
                        fail(call, e);
                    }
                }

                @Override
                public void onError(@NonNull GetCredentialException e) {
                    fail(call, e);
                }
            }
        );
    }

    /** Öffnet Apples Anmeldung in einem Browserfenster. Ergebnis: { token, email } */
    @PluginMethod
    public void apple(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            try {
                OAuthProvider provider = OAuthProvider.newBuilder("apple.com", auth())
                    .setScopes(Collections.singletonList("email"))
                    .addCustomParameter("locale", "de")
                    .build();
                answer(call, auth().startActivityForSignInWithProvider(getActivity(), provider));
            } catch (Exception e) {
                fail(call, e);
            }
        });
    }

    /** Schickt die SMS. Ergebnis: leer, oder { token, phone }, wenn Google die Nummer ohne Code erkennt. */
    @PluginMethod
    public void sendCode(PluginCall call) {
        String phone = call.getString("phone", "");
        verificationId = null;
        getActivity().runOnUiThread(() -> {
            try {
                PhoneAuthProvider.verifyPhoneNumber(
                    PhoneAuthOptions.newBuilder(auth())
                        .setPhoneNumber(phone)
                        .setTimeout(0L, TimeUnit.SECONDS) // den Code tippt man selbst ein, lily liest keine SMS
                        .setActivity(getActivity())
                        .setCallbacks(new CodeCallbacks(call))
                        .build()
                );
            } catch (Exception e) {
                fail(call, e);
            }
        });
    }

    /** Prüft den Code aus der SMS. Ergebnis: { token, phone } */
    @PluginMethod
    public void confirmCode(PluginCall call) {
        String code = call.getString("code", "");
        if (verificationId == null || code.isEmpty()) {
            call.reject("Kein Code verschickt", "auth/code-expired");
            return;
        }
        signIn(call, PhoneAuthProvider.getCredential(verificationId, code));
    }

    private class CodeCallbacks extends PhoneAuthProvider.OnVerificationStateChangedCallbacks {

        private final PluginCall call;
        private boolean answered = false; // auf jeden Aufruf gibt es genau eine Antwort

        CodeCallbacks(PluginCall call) {
            this.call = call;
        }

        @Override
        public void onCodeSent(@NonNull String id, @NonNull PhoneAuthProvider.ForceResendingToken token) {
            if (answered) return;
            answered = true;
            verificationId = id;
            call.resolve();
        }

        @Override
        public void onVerificationCompleted(@NonNull PhoneAuthCredential credential) {
            if (answered) return;
            answered = true;
            signIn(call, credential);
        }

        @Override
        public void onVerificationFailed(@NonNull FirebaseException e) {
            if (answered) return;
            answered = true;
            fail(call, e);
        }
    }

    private void signIn(PluginCall call, AuthCredential credential) {
        answer(call, auth().signInWithCredential(credential));
    }

    private void answer(PluginCall call, Task<AuthResult> signIn) {
        signIn
            .addOnFailureListener((e) -> fail(call, e))
            .addOnSuccessListener((result) -> {
                FirebaseUser user = result.getUser();
                if (user == null) {
                    call.reject("Kein Nutzer", "auth/internal-error");
                    return;
                }
                user
                    .getIdToken(true)
                    .addOnCompleteListener((task) -> {
                        JSObject proof = new JSObject();
                        if (task.isSuccessful()) {
                            proof.put("token", task.getResult().getToken());
                            proof.put("email", user.getEmail());
                            proof.put("phone", user.getPhoneNumber());
                        }
                        // Der Ausweis gilt auch danach noch kurz, der Eintrag wird nicht mehr gebraucht.
                        user.delete();
                        if (task.isSuccessful()) call.resolve(proof);
                        else fail(call, task.getException());
                    });
            });
    }

    // Dieselben Kennungen wie im Web, dann passen die Texte in public/js/login.js.
    private static void fail(PluginCall call, Exception e) {
        String code = "auth/internal-error";
        if (e instanceof GetCredentialCancellationException) code = "auth/user-cancelled";
        else if (e instanceof NoCredentialException) code = "lily/no-google";
        else if (e instanceof FirebaseTooManyRequestsException) code = "auth/too-many-requests";
        else if (e instanceof FirebaseNetworkException) code = "auth/network-request-failed";
        else if (e instanceof FirebaseAuthException) {
            code = "auth/" + ((FirebaseAuthException) e).getErrorCode().replaceFirst("^ERROR_", "").toLowerCase(Locale.ROOT).replace('_', '-');
        }
        call.reject(e == null || e.getMessage() == null ? "Fehler" : e.getMessage(), code);
    }
}
