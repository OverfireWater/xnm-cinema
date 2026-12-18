package org.xnm.cinema;

import android.app.*;
import android.content.*;
import android.graphics.Color;
import android.net.Uri;
import android.os.*;
import android.provider.MediaStore;
import android.util.Log;
import android.view.*;
import android.webkit.*;
import android.widget.*;
import java.io.*;
import java.util.ArrayList;

public final class MainActivity extends Activity {
    private static final int PICK = 1, SAVE = 2;
    // 线上站点直接承担加解密接口与流媒体转发；断网时回退到内置静态资源。
    private static final String REMOTE_HOME = "https://xnm.gzykzy.top/";
    private FrameLayout root;
    private WebView web;
    private View fullscreen;
    private WebChromeClient.CustomViewCallback exit;
    private ValueCallback<Uri[]> chooser;
    private String pendingFile;
    private String wasLoaded = "";

    @Override public void onCreate(Bundle state) {
        super.onCreate(state);
        root = new FrameLayout(this);
        root.setBackgroundColor(Color.BLACK);
        root.setFitsSystemWindows(true);
        web = new WebView(this);
        root.addView(web);
        setContentView(root);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setMixedContentMode(WebSettings.MIXED_CONTENT_COMPATIBILITY_MODE);
        settings.setUserAgentString(settings.getUserAgentString() + " XNMMobile");
        LocalAssets local = new LocalAssets(getAssets());
        web.setWebViewClient(new WebViewClient() {
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return local.serve(request);
            }
            @Override public void onReceivedError(WebView view, WebResourceRequest request, WebResourceError error) {
                if (request.isForMainFrame() && !REMOTE_HOME.equals(wasLoaded)) {
                    wasLoaded = REMOTE_HOME;
                    view.loadUrl(LocalAssets.HOME);
                }
            }
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                if (!request.isForMainFrame() || !request.hasGesture()) return true;
                Uri uri = request.getUrl();
                if ("xnm".equals(uri.getScheme()) && "pip".equals(uri.getHost())) {
                    try {
                        if (!enterPictureInPictureMode(new PictureInPictureParams.Builder()
                                .setAspectRatio(new android.util.Rational(16,9)).build())) toast("设备未开启画中画");
                    } catch (RuntimeException ex) { toast("设备不支持画中画"); }
                } else if ("xnm".equals(uri.getScheme()) && "share".equals(uri.getHost())) {
                    String text = uri.getQueryParameter("text");
                    if(text != null && text.length() <= 4096) startActivity(Intent.createChooser(
                            new Intent(Intent.ACTION_SEND).setType("text/plain").putExtra(Intent.EXTRA_TEXT,text),"分享影片"));
                } else if ("https".equals(uri.getScheme()) && java.util.Arrays.asList("creativecommons.org","images.nasa.gov","www.bilibili.com","v.youku.com","v.qq.com","so.iqiyi.com","commons.wikimedia.org").contains(uri.getHost())) {
                    try {startActivity(new Intent(Intent.ACTION_VIEW,uri));} catch(ActivityNotFoundException e){toast("未安装浏览器");}
                } else download(uri);
                return true;
            }
        });
        web.setDownloadListener((url, agent, disposition, mime, size) -> download(Uri.parse(url)));
        web.setWebChromeClient(new WebChromeClient() {
            @Override public boolean onConsoleMessage(ConsoleMessage message) {
                if (message.messageLevel() == ConsoleMessage.MessageLevel.ERROR)
                    Log.e("XNMMobile", message.message() + " line " + message.lineNumber());
                return true;
            }
            @Override public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chooser != null) chooser.onReceiveValue(null);
                chooser = callback;
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
                boolean video = String.join(",", params.getAcceptTypes()).contains("video/");
                intent.setType(video ? "video/*" : "*/*");
                intent.putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                try { startActivityForResult(intent, PICK); }
                catch (ActivityNotFoundException e) { chooser = null; callback.onReceiveValue(null); toast("未找到文件选择器"); }
                return true;
            }
            @Override public void onShowCustomView(View view, CustomViewCallback callback) {
                if (fullscreen != null) { callback.onCustomViewHidden(); return; }
                fullscreen = view;
                exit = callback;
                root.setFitsSystemWindows(false);
                web.setVisibility(View.GONE);
                root.addView(view, -1, -1);
                root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_FULLSCREEN | View.SYSTEM_UI_FLAG_HIDE_NAVIGATION | View.SYSTEM_UI_FLAG_IMMERSIVE_STICKY);
            }
            @Override public void onHideCustomView() { closeFullscreen(); }
        });
        web.loadUrl(REMOTE_HOME);
    }

    private void closeFullscreen() {
        if (fullscreen == null) return;
        root.removeView(fullscreen);
        fullscreen = null;
        root.setSystemUiVisibility(View.SYSTEM_UI_FLAG_VISIBLE);
        root.setFitsSystemWindows(true);
        root.requestApplyInsets();
        web.setVisibility(View.VISIBLE);
        exit.onCustomViewHidden();
        exit = null;
    }

    @Override public void onBackPressed() {
        if (fullscreen != null) { closeFullscreen(); return; }
        web.evaluateJavascript("(()=>{if(window.xnmBack)return !!window.xnmBack();" +
                "const close=[...document.querySelectorAll('.ant-modal-close,.ant-drawer-close')].reverse().find(e=>e.offsetWidth);" +
                "if(close)close.click();return !!close})()", result -> {
            if (!"true".equals(result)) {
                if (web.canGoBack()) web.goBack(); else finish();
            }
        });
    }

    private void toast(String text) { runOnUiThread(() -> Toast.makeText(this, text, Toast.LENGTH_SHORT).show()); }

    private void download(Uri uri) {
        try {
            if (LocalAssets.local(uri)) {
                String file = LocalAssets.path(uri);
                if (!file.startsWith("media/") || !file.endsWith(".mp4")) throw new IllegalArgumentException();
                if (Build.VERSION.SDK_INT >= 29) copyVideo(file, null);
                else {
                    pendingFile = file;
                    startActivityForResult(new Intent(Intent.ACTION_CREATE_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE)
                            .setType("video/mp4").putExtra(Intent.EXTRA_TITLE, uri.getLastPathSegment()), SAVE);
                }
            } else if ("https".equals(uri.getScheme()) || "http".equals(uri.getScheme())) {
                String name = URLUtil.guessFileName(uri.toString(), null, "video/mp4").replaceAll("[^\\p{L}\\p{N}._-]", "_");
                DownloadManager.Request request = new DownloadManager.Request(uri).setTitle(name)
                        .setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
                if (Build.VERSION.SDK_INT >= 29)
                    request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, System.currentTimeMillis() + "-" + name);
                getSystemService(DownloadManager.class).enqueue(request);
                toast("已加入系统下载");
            } else toast("请使用视频直链下载");
        } catch (RuntimeException e) { toast("下载失败，请检查链接或系统下载服务"); }
    }

    private void copyVideo(String file, Uri destination) {
        new Thread(() -> {
            ContentResolver resolver = getContentResolver();
            Uri target = destination;
            ContentValues info = new ContentValues();
            try {
                if (destination == null && Build.VERSION.SDK_INT >= 29) {
                    info.put(MediaStore.MediaColumns.DISPLAY_NAME, new File(file).getName());
                    info.put(MediaStore.MediaColumns.MIME_TYPE, "video/mp4");
                    info.put(MediaStore.MediaColumns.IS_PENDING, 1);
                    target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, info);
                }
                if (target == null) throw new IOException();
                try (InputStream in = getAssets().open(file); OutputStream out = resolver.openOutputStream(target)) {
                    if (out == null) throw new IOException();
                    byte[] buffer = new byte[65536];
                    int count;
                    while ((count = in.read(buffer)) != -1) out.write(buffer, 0, count);
                }
                if (destination == null && Build.VERSION.SDK_INT >= 29) {
                    info.clear();
                    info.put(MediaStore.MediaColumns.IS_PENDING, 0);
                    resolver.update(target, info, null, null);
                }
                toast("视频已保存");
            } catch (IOException | RuntimeException e) {
                toast("视频保存失败");
                if (destination == null && target != null) resolver.delete(target, null, null);
            }
        }, "save-video").start();
    }

    @Override protected void onActivityResult(int code, int result, Intent data) {
        super.onActivityResult(code, result, data);
        boolean ok = result == RESULT_OK && data != null;
        if (code == PICK && chooser != null) {
            ArrayList<Uri> files = new ArrayList<>();
            if (ok && data.getClipData() != null) {
                ClipData clip = data.getClipData();
                for (int i = 0; i < clip.getItemCount(); i++) files.add(clip.getItemAt(i).getUri());
            } else if (ok) files.add(data.getData());
            files.removeIf(uri -> uri == null || !"content".equals(uri.getScheme()));
            chooser.onReceiveValue(files.isEmpty() ? null : files.toArray(new Uri[0]));
            chooser = null;
        } else if (code == SAVE && pendingFile != null) {
            if (ok && data.getData() != null) copyVideo(pendingFile, data.getData());
            pendingFile = null;
        }
    }
    @Override public void onPictureInPictureModeChanged(boolean pip, android.content.res.Configuration config) {
        super.onPictureInPictureModeChanged(pip, config);
        if(pip) web.onResume();
        web.evaluateJavascript("document.documentElement.classList.toggle('android-pip'," + pip + ")",null);
    }
    @Override protected void onPause() { if(!isInPictureInPictureMode()) web.onPause(); super.onPause(); }
    @Override protected void onResume() { super.onResume(); web.onResume(); }
    @Override protected void onDestroy() {
        if (chooser != null) chooser.onReceiveValue(null);
        closeFullscreen();
        root.removeView(web);
        web.destroy();
        super.onDestroy();
    }
}
