package games.azimuth.midnight;

import android.app.Activity;
import android.net.Uri;
import android.os.Bundle;
import android.view.View;
import android.webkit.*;
import java.io.ByteArrayInputStream;
import java.io.IOException;

public final class GameActivity extends Activity {
    private static final String ORIGIN = "game.azimuth.invalid";
    private WebView game;

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        game = new WebView(this);
        game.setBackgroundColor(0xff091a2b);
        setContentView(game);
        WebSettings settings = game.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        game.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return true;
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri uri = request.getUrl();
                String path = uri.getPath();
                if ("https".equals(uri.getScheme()) && ORIGIN.equals(uri.getHost()) && path != null &&
                        path.matches("/(?:assets/)?[A-Za-z0-9_.-]+") && !path.contains("..")) {
                    String mime = MimeTypeMap.getSingleton().getMimeTypeFromExtension(path.substring(path.lastIndexOf('.')+1));
                    if (path.endsWith(".js")) mime = "application/javascript";
                    try {
                        return new WebResourceResponse(mime, path.startsWith("/assets/") ? null : "UTF-8",
                                getAssets().open(path.substring(1)));
                    } catch (IOException ignored) { }
                }
                return new WebResourceResponse("text/plain","UTF-8",404,"Not found",null,new ByteArrayInputStream(new byte[0]));
            }
        });
        game.loadUrl("https://" + ORIGIN + "/index.html");
    }
    @Override public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        if (focused) getWindow().getDecorView().setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN |
                View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
    }
    @Override protected void onPause() {
        game.evaluateJavascript("window.pause?.()",null);
        game.onPause();
        super.onPause();
    }
    @Override protected void onResume() {
        super.onResume();
        game.onResume();
    }
    @Override public void onBackPressed() {
        game.evaluateJavascript("window.gameBack?.()", handled -> {
            if (!"true".equals(handled)) super.onBackPressed();
        });
    }
}
