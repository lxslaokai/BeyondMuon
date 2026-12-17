package org.beyondmuon.research;

import android.app.Activity;
import android.content.Intent;
import android.graphics.Insets;
import android.os.Build;
import android.os.Bundle;
import android.net.Uri;
import android.webkit.WebMessage;
import android.webkit.WebMessagePort;
import android.view.Gravity;
import android.view.WindowInsets;
import android.webkit.WebResourceRequest;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.FrameLayout;
import android.widget.TextView;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;

public final class MainActivity extends Activity {
    // Stable private DOM-storage origin. The main document is read from the APK, not fetched.
    private static final String ORIGIN = "https://appassets.androidplatform.net/index.html";
    private WebView page;
    private ResearchPort research;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        FrameLayout frame = new FrameLayout(this);
        frame.setBackgroundColor(getColor(R.color.surface));
        if (Build.VERSION.SDK_INT >= 30) configureInsets(frame);
        setContentView(frame);
        if (WebView.getCurrentWebViewPackage() == null) {
            error(frame, "无法启动系统 WebView，请检查系统组件。");
            return;
        }
        final String html;
        try (InputStream in = getAssets().open("index.html")) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[8192];
            for (int n; (n = in.read(buffer)) != -1;) out.write(buffer, 0, n);
            html = new String(out.toByteArray(), StandardCharsets.UTF_8);
        } catch (IOException e) {
            error(frame, "离线资料读取失败，请核对安装包。");
            return;
        }
        WebView.setWebContentsDebuggingEnabled(false);
        page = new WebView(this);
        page.setBackgroundColor(getColor(R.color.surface));
        WebSettings settings = page.getSettings();
        settings.setBlockNetworkLoads(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setJavaScriptCanOpenWindowsAutomatically(false);
        settings.setSupportMultipleWindows(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_NEVER_ALLOW);
        settings.setDomStorageEnabled(true);
        settings.setJavaScriptEnabled(true);
        // The inline main document can itself be a data: request. Let WebView load it;
        // network access is disabled above and the bundled page has a restrictive CSP.
        page.setWebViewClient(new WebViewClient() {
            @Override public void onPageFinished(WebView v, String url) {
                if (research != null || v != page || url == null || !ORIGIN.equals(url.split("#",2)[0])) return;
                WebMessagePort[] ports = v.createWebMessageChannel();
                research = new ResearchPort(MainActivity.this,ports[0]);
                v.postWebMessage(new WebMessage("bm:research:1",new WebMessagePort[]{ports[1]}),
                        Uri.parse("https://appassets.androidplatform.net"));
            }
            @Override public boolean shouldOverrideUrlLoading(WebView v, WebResourceRequest request) {
                return true;
            }
        });
        frame.addView(page, FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT);
        page.loadDataWithBaseURL(ORIGIN, html, "text/html", "UTF-8", ORIGIN);
        if (Build.VERSION.SDK_INT >= 33) registerBack();
    }

    private void error(FrameLayout frame, String message) {
        TextView text = new TextView(this);
        text.setText(message);
        text.setTextColor(getColor(R.color.brand));
        text.setGravity(Gravity.CENTER);
        frame.addView(text);
    }

    private void configureInsets(FrameLayout frame) {
        getWindow().setDecorFitsSystemWindows(false);
        frame.setOnApplyWindowInsetsListener((view, insets) -> {
            Insets pad = insets.getInsets(WindowInsets.Type.systemBars() | WindowInsets.Type.ime()
                    | WindowInsets.Type.displayCutout());
            view.setPadding(pad.left, pad.top, pad.right, pad.bottom);
            return WindowInsets.CONSUMED;
        });
    }

    private void registerBack() {
        getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                android.window.OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
    }

    private void back() {
        if (page == null) { finish(); return; }
        page.evaluateJavascript("(() => { const d=document.querySelector('dialog[open]');" +
                "if (d) {d.close();return true;}" +
                "if (location.hash && location.hash !== '#home') {history.back();return true;}" +
                "return false; })()", consumed -> {
            if (!"true".equals(consumed) && !isFinishing()) finish();
        });
    }

    @SuppressWarnings("deprecation")
    @Override public void onBackPressed() { back(); }

    @Override protected void onActivityResult(int code,int result,Intent data){
        super.onActivityResult(code,result,data);
        if(research!=null)research.picked(code,result==RESULT_OK&&data!=null?data.getData():null);
    }

    @Override protected void onDestroy() {
        if (research != null) research.close();
        if (page != null) {
            ((FrameLayout)page.getParent()).removeView(page);
            page.destroy();
            page = null;
        }
        super.onDestroy();
    }
}
