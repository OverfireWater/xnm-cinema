package org.xnm.cinema;

import android.content.res.AssetManager;
import android.content.res.AssetFileDescriptor;
import android.net.Uri;
import android.webkit.*;
import java.io.*;
import java.util.*;
import java.util.regex.*;

/** Pin the UI to this APK. Same-origin API calls and streams stay on the network. */
final class LocalAssets {
    static final String HOME = "https://xnm.gzykzy.top/index.html";
    private static final Pattern RANGE = Pattern.compile("bytes=(\\d*)-(\\d*)");
    private final AssetManager assets;
    LocalAssets(AssetManager assets) { this.assets = assets; }

    static boolean local(Uri uri) {
        String path = uri.getPath();
        return "https".equals(uri.getScheme()) && "xnm.gzykzy.top".equals(uri.getAuthority())
                && path != null && (path.equals("/") || path.equals("/index.html") || path.equals("/logo.png")
                || path.equals("/avatar.svg") || path.startsWith("/assets/")
                || path.startsWith("/media/") || path.startsWith("/posters/"));
    }

    static String path(Uri uri) {
        String path = uri.getPath();
        if ("/".equals(path)) return "index.html";
        if (!local(uri) || path.contains(".."))
            throw new IllegalArgumentException();
        return path.substring(1);
    }

    WebResourceResponse serve(WebResourceRequest request) {
        Uri uri = request.getUrl();
        if (!local(uri)) return null;
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        try {
            String file = path(uri);
            String ext = file.substring(file.lastIndexOf('.') + 1);
            String type = "js".equals(ext) ? "application/javascript" : MimeTypeMap.getSingleton().getMimeTypeFromExtension(ext);
            if ("svg".equals(ext)) type = "image/svg+xml";
            if (type == null) type = "application/octet-stream";
            if (!"mp4".equals(ext))
                return new WebResourceResponse(type, null, 200, "OK", headers, assets.open(file));
            long length;
            try (AssetFileDescriptor fd = assets.openFd(file)) { length = fd.getLength(); }
            headers.put("Accept-Ranges", "bytes");
            long first = 0, last = length - 1;
            String range = null;
            for (Map.Entry<String, String> h : request.getRequestHeaders().entrySet())
                if (h.getKey().equalsIgnoreCase("Range")) range = h.getValue();
            if (range != null) {
                Matcher match = RANGE.matcher(range);
                if (!match.matches()) throw new IllegalArgumentException();
                if (match.group(1).isEmpty()) first = Math.max(0, length - Long.parseLong(match.group(2)));
                else {
                    first = Long.parseLong(match.group(1));
                    if (!match.group(2).isEmpty()) last = Math.min(last, Long.parseLong(match.group(2)));
                }
                if (first > last) {
                    headers.put("Content-Range", "bytes */" + length);
                    return new WebResourceResponse(type, null, 416, "Range Not Satisfiable", headers, null);
                }
                headers.put("Content-Range", "bytes " + first + "-" + last + "/" + length);
            }
            // WebView applies the requested offset via InputStream.skip() and adds Content-Length.
            // Keep the stream based at byte zero or seeking will skip the offset twice.
            AssetFileDescriptor fd = assets.openFd(file);
            InputStream stream = new AssetFileDescriptor(fd.getParcelFileDescriptor(), fd.getStartOffset(), last + 1).createInputStream();
            return new WebResourceResponse(type, null, range == null ? 200 : 206,
                    range == null ? "OK" : "Partial Content", headers, stream);
        } catch (IOException | IllegalArgumentException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", headers, null);
        }
    }
}
