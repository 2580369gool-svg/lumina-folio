package com.luminafolio.gallery;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import android.view.Window;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.text.SimpleDateFormat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.Collections;
import java.util.Comparator;
import java.util.Date;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(
    name = "LuminaMedia",
    permissions = {
        @Permission(
            alias = "photos",
            strings = {
                "android.permission.READ_MEDIA_IMAGES",
                "android.permission.READ_MEDIA_VIDEO",
                "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
                "android.permission.ACCESS_MEDIA_LOCATION"
            }
        ),
        @Permission(
            alias = "photosLegacy",
            strings = {
                Manifest.permission.READ_EXTERNAL_STORAGE,
                "android.permission.ACCESS_MEDIA_LOCATION"
            }
        ),
        @Permission(
            alias = "camera",
            strings = { Manifest.permission.CAMERA }
        ),
        @Permission(
            alias = "all",
            strings = {
                "android.permission.READ_MEDIA_IMAGES",
                "android.permission.READ_MEDIA_VIDEO",
                "android.permission.READ_MEDIA_VISUAL_USER_SELECTED",
                "android.permission.ACCESS_MEDIA_LOCATION",
                Manifest.permission.CAMERA
            }
        )
    }
)
public class LuminaMediaPlugin extends Plugin {
    private static final String PREFS_NAME = "lumina_perm_prefs";
    private final ExecutorService ioPool = Executors.newFixedThreadPool(2);
    private final ExecutorService thumbPool = Executors.newFixedThreadPool(4);
    private final AtomicBoolean updateDownloadCancelled = new AtomicBoolean(false);
    private volatile HttpURLConnection activeUpdateConn = null;
    private volatile long lastThumbPruneMs = 0L;

    private SharedPreferences permPrefs() {
        return getContext().getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
    }

    private JSObject buildPermStatus() {
        Context ctx = getContext();
        Activity act = getActivity();
        SharedPreferences prefs = permPrefs();
        boolean hasFullImages;
        boolean hasSelectedOnly = false;
        String primaryPhotoPerm =
            Build.VERSION.SDK_INT >= 33
                ? "android.permission.READ_MEDIA_IMAGES"
                : Manifest.permission.READ_EXTERNAL_STORAGE;

        if (Build.VERSION.SDK_INT >= 33) {
            hasFullImages =
                ContextCompat.checkSelfPermission(ctx, "android.permission.READ_MEDIA_IMAGES") ==
                PackageManager.PERMISSION_GRANTED;
            if (!hasFullImages && Build.VERSION.SDK_INT >= 34) {
                hasSelectedOnly =
                    ContextCompat.checkSelfPermission(ctx, "android.permission.READ_MEDIA_VISUAL_USER_SELECTED") ==
                    PackageManager.PERMISSION_GRANTED;
            }
        } else {
            hasFullImages =
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.READ_EXTERNAL_STORAGE) ==
                PackageManager.PERMISSION_GRANTED;
        }

        boolean hasMediaLoc =
            Build.VERSION.SDK_INT < Build.VERSION_CODES.Q ||
            ContextCompat.checkSelfPermission(ctx, "android.permission.ACCESS_MEDIA_LOCATION") ==
            PackageManager.PERMISSION_GRANTED;

        boolean hasCamera =
            ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) ==
            PackageManager.PERMISSION_GRANTED;

        boolean photosDenied = !hasFullImages && !hasSelectedOnly;
        boolean photosPermDenied =
            photosDenied &&
            prefs.getBoolean("asked_photos", false) &&
            act != null &&
            !ActivityCompat.shouldShowRequestPermissionRationale(act, primaryPhotoPerm);

        boolean cameraPermDenied =
            !hasCamera &&
            prefs.getBoolean("asked_camera", false) &&
            act != null &&
            !ActivityCompat.shouldShowRequestPermissionRationale(act, Manifest.permission.CAMERA);

        JSObject ret = new JSObject();
        ret.put("photos", hasFullImages ? "all" : (hasSelectedOnly ? "limited" : "denied"));
        ret.put("mediaLocation", hasMediaLoc);
        ret.put("camera", hasCamera);
        ret.put("photosPermanentlyDenied", photosPermDenied);
        ret.put("cameraPermanentlyDenied", cameraPermDenied);
        ret.put("isNative", true);
        return ret;
    }

    @PluginMethod
    public void getPermissionsStatus(PluginCall call) {
        call.resolve(buildPermStatus());
    }

    @PluginMethod
    public void requestAppPermissions(PluginCall call) {
        String scope = call.getString("scope", "all");
        SharedPreferences.Editor ed = permPrefs().edit();
        if ("camera".equals(scope)) {
            ed.putBoolean("asked_camera", true).apply();
            requestPermissionForAlias("camera", call, "onPermResult");
        } else if ("photos".equals(scope)) {
            ed.putBoolean("asked_photos", true).apply();
            String alias = Build.VERSION.SDK_INT >= 33 ? "photos" : "photosLegacy";
            requestPermissionForAlias(alias, call, "onPermResult");
        } else {
            ed.putBoolean("asked_photos", true).putBoolean("asked_camera", true).apply();
            if (Build.VERSION.SDK_INT >= 33) {
                requestPermissionForAlias("all", call, "onPermResult");
            } else {
                requestPermissionForAlias("photosLegacy", call, "onPermResult");
            }
        }
    }

    @PermissionCallback
    private void onPermResult(PluginCall call) {
        call.resolve(buildPermStatus());
    }

    @PluginMethod
    public void openSystemPermissionSettings(PluginCall call) {
        try {
            Context ctx = getContext();
            Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.fromParts("package", ctx.getPackageName(), null));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            ctx.startActivity(intent);
            JSObject ok = new JSObject();
            ok.put("opened", true);
            call.resolve(ok);
        } catch (Exception ex) {
            call.reject("Unable to open system settings: " + ex.getMessage());
        }
    }

    @PluginMethod
    public void setSystemBarsAppearance(PluginCall call) {
        String theme = call.getString("theme", "dark");
        boolean isLight = "light".equals(theme);
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> {
                Window window = act.getWindow();
                if (window != null) {
                    window.getDecorView().setBackgroundColor(Color.parseColor(isLight ? "#EEF1F7" : "#06070B"));
                    WindowInsetsControllerCompat controller =
                        WindowCompat.getInsetsController(window, window.getDecorView());
                    if (controller != null) {
                        controller.setAppearanceLightStatusBars(isLight);
                        controller.setAppearanceLightNavigationBars(isLight);
                    }
                }
            });
        }
        JSObject res = new JSObject();
        res.put("applied", true);
        call.resolve(res);
    }

    @PluginMethod
    public void listDevicePhotos(PluginCall call) {
        int limit = Math.max(1, Math.min(500, call.getInt("limit", 300)));
        int offset = Math.max(0, call.getInt("offset", 0));
        String bucketFilter = call.getString("bucketName", "");
        boolean includeThumbnails = Boolean.TRUE.equals(call.getBoolean("includeThumbnails", true));

        ioPool.execute(() -> {
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                File thumbCacheDir = new File(ctx.getCacheDir(), "picker_thumbs");
                boolean thumbDirExists = thumbCacheDir.isDirectory();

                String[] projection = new String[] {
                    MediaStore.Images.Media._ID,
                    MediaStore.Images.Media.DISPLAY_NAME,
                    MediaStore.Images.Media.MIME_TYPE,
                    MediaStore.Images.Media.SIZE,
                    MediaStore.Images.Media.WIDTH,
                    MediaStore.Images.Media.HEIGHT,
                    MediaStore.Images.Media.DATE_TAKEN,
                    MediaStore.Images.Media.DATE_ADDED,
                    MediaStore.Images.Media.BUCKET_DISPLAY_NAME
                };

                String selection = null;
                String[] selectionArgs = null;
                if (bucketFilter != null && !bucketFilter.trim().isEmpty()) {
                    selection = MediaStore.Images.Media.BUCKET_DISPLAY_NAME + " = ?";
                    selectionArgs = new String[] { bucketFilter.trim() };
                }

                JSArray items = new JSArray();
                Set<String> bucketSet = new LinkedHashSet<>();
                int totalCount = 0;

                if (offset == 0) {
                    try (
                        Cursor bucketCursor = resolver.query(
                            MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                            new String[] { MediaStore.Images.Media.BUCKET_DISPLAY_NAME },
                            null,
                            null,
                            MediaStore.Images.Media.DATE_ADDED + " DESC"
                        )
                    ) {
                        if (bucketCursor != null) {
                            int bCol = bucketCursor.getColumnIndex(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);
                            while (bucketCursor.moveToNext()) {
                                if (bCol >= 0) {
                                    String bName = bucketCursor.getString(bCol);
                                    if (bName != null && !bName.trim().isEmpty()) {
                                        bucketSet.add(bName.trim());
                                    }
                                }
                            }
                        }
                    }
                }

                try (
                    Cursor cursor = resolver.query(
                        MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                        projection,
                        selection,
                        selectionArgs,
                        MediaStore.Images.Media.DATE_ADDED + " DESC"
                    )
                ) {
                    if (cursor != null) {
                        totalCount = cursor.getCount();
                        int idCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media._ID);
                        int nameCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DISPLAY_NAME);
                        int mimeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.MIME_TYPE);
                        int sizeCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.SIZE);
                        int wCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.WIDTH);
                        int hCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.HEIGHT);
                        int takenCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_TAKEN);
                        int addedCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.DATE_ADDED);
                        int bucketCol = cursor.getColumnIndexOrThrow(MediaStore.Images.Media.BUCKET_DISPLAY_NAME);

                        if (cursor.moveToPosition(offset)) {
                            int count = 0;
                            do {
                                long id = cursor.getLong(idCol);
                                String idStr = String.valueOf(id);
                                Uri itemUri = ContentUris.withAppendedId(
                                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                                    id
                                );
                                JSObject obj = new JSObject();
                                obj.put("id", idStr);
                                obj.put("contentUri", itemUri.toString());
                                obj.put("displayName", cursor.getString(nameCol));
                                obj.put("mimeType", cursor.getString(mimeCol));
                                obj.put("byteSize", cursor.getLong(sizeCol));
                                obj.put("width", cursor.getInt(wCol));
                                obj.put("height", cursor.getInt(hCol));
                                long taken = cursor.getLong(takenCol);
                                long added = cursor.getLong(addedCol) * 1000L;
                                obj.put("capturedAt", taken > 0 ? taken : added);
                                obj.put("bucketName", cursor.getString(bucketCol));

                                if (thumbDirExists) {
                                    File cachedThumb = new File(thumbCacheDir, "t_" + idStr + ".jpg");
                                    if (cachedThumb.isFile() && cachedThumb.length() > 100) {
                                        obj.put("thumbFileUri", Uri.fromFile(cachedThumb).toString());
                                    }
                                }

                                if (includeThumbnails && !obj.has("thumbFileUri") && Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    try {
                                        Bitmap bmp = resolver.loadThumbnail(itemUri, new Size(200, 200), null);
                                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                                        bmp.compress(Bitmap.CompressFormat.JPEG, 72, bos);
                                        bmp.recycle();
                                        String b64 = Base64.encodeToString(bos.toByteArray(), Base64.NO_WRAP);
                                        obj.put("thumbnailDataUrl", "data:image/jpeg;base64," + b64);
                                    } catch (Exception ignored) {
                                        // Skip thumbnail if undecodable
                                    }
                                }

                                items.put(obj);
                                count++;
                            } while (cursor.moveToNext() && count < limit);
                        }
                    }
                }

                JSArray buckets = new JSArray();
                for (String b : bucketSet) {
                    buckets.put(b);
                }

                JSObject res = new JSObject();
                res.put("items", items);
                res.put("buckets", buckets);
                res.put("totalCount", totalCount);
                res.put("hasMore", (offset + items.length()) < totalCount);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("listDevicePhotos failed: " + ex.getMessage());
            }
        });
    }

    private void prunePickerThumbCacheIfNeeded(File cacheDir) {
        long now = System.currentTimeMillis();
        if (now - lastThumbPruneMs < 300_000L) return;
        lastThumbPruneMs = now;
        try {
            File[] files = cacheDir.listFiles();
            if (files == null || files.length <= 1500) return;
            Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            int toDelete = files.length - 1200;
            for (int i = 0; i < toDelete; i++) {
                if (files[i] != null && files[i].isFile()) {
                    files[i].delete();
                }
            }
        } catch (Exception ignored) {
            // Non-critical cache maintenance
        }
    }

    @PluginMethod
    public void loadDeviceThumbnails(PluginCall call) {
        JSArray reqItems = call.getArray("items");
        if (reqItems == null || reqItems.length() == 0) {
            JSObject empty = new JSObject();
            empty.put("thumbs", new JSObject());
            call.resolve(empty);
            return;
        }

        final List<String[]> pairs = new ArrayList<>();
        int maxCount = Math.min(36, reqItems.length());
        for (int i = 0; i < maxCount; i++) {
            try {
                org.json.JSONObject item = reqItems.getJSONObject(i);
                String id = item.optString("id", "").trim();
                String uri = item.optString("contentUri", "").trim();
                if (!id.isEmpty() && uri.startsWith("content://")) {
                    pairs.add(new String[] { id, uri });
                }
            } catch (Exception ignored) {
                // Skip malformed entry
            }
        }

        if (pairs.isEmpty()) {
            JSObject empty = new JSObject();
            empty.put("thumbs", new JSObject());
            call.resolve(empty);
            return;
        }

        ioPool.execute(() -> {
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                File cacheDir = new File(ctx.getCacheDir(), "picker_thumbs");
                if (!cacheDir.exists()) {
                    cacheDir.mkdirs();
                }

                final Map<String, String> resolvedMap = new ConcurrentHashMap<>();
                List<Future<?>> futures = new ArrayList<>(pairs.size());

                for (final String[] pair : pairs) {
                    final String id = pair[0];
                    final String uriStr = pair[1];
                    final String safeId = id.replaceAll("[^a-zA-Z0-9_-]", "");
                    if (safeId.isEmpty()) continue;

                    futures.add(
                        thumbPool.submit(() -> {
                            File dest = new File(cacheDir, "t_" + safeId + ".jpg");
                            if (dest.isFile() && dest.length() > 100) {
                                resolvedMap.put(id, Uri.fromFile(dest).toString());
                                return;
                            }

                            Bitmap bmp = null;
                            try {
                                Uri uri = Uri.parse(uriStr);
                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    bmp = resolver.loadThumbnail(uri, new Size(180, 180), null);
                                } else {
                                    BitmapFactory.Options opts = new BitmapFactory.Options();
                                    opts.inSampleSize = 8;
                                    try (InputStream in = resolver.openInputStream(uri)) {
                                        if (in != null) bmp = BitmapFactory.decodeStream(in, null, opts);
                                    }
                                }
                                if (bmp == null) return;

                                File tmp = new File(cacheDir, "t_" + safeId + "_" + Thread.currentThread().getId() + ".tmp");
                                try (FileOutputStream fos = new FileOutputStream(tmp)) {
                                    bmp.compress(Bitmap.CompressFormat.JPEG, 72, fos);
                                    fos.flush();
                                }
                                if (!tmp.renameTo(dest)) {
                                    if (!dest.isFile()) {
                                        tmp.delete();
                                        return;
                                    }
                                    tmp.delete();
                                }
                                if (dest.isFile() && dest.length() > 100) {
                                    resolvedMap.put(id, Uri.fromFile(dest).toString());
                                }
                            } catch (Exception ignored) {
                                // Skip unreadable media gracefully
                            } finally {
                                if (bmp != null && !bmp.isRecycled()) {
                                    bmp.recycle();
                                }
                            }
                        })
                    );
                }

                for (Future<?> f : futures) {
                    try {
                        f.get();
                    } catch (Exception ignored) {
                        // Continue remaining thumbnails
                    }
                }

                prunePickerThumbCacheIfNeeded(cacheDir);

                JSObject thumbsObj = new JSObject();
                for (Map.Entry<String, String> e : resolvedMap.entrySet()) {
                    thumbsObj.put(e.getKey(), e.getValue());
                }
                JSObject res = new JSObject();
                res.put("thumbs", thumbsObj);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("loadDeviceThumbnails failed: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void copyUriToPrivateOriginal(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        String photoId = call.getString("photoId", "");
        String ext = call.getString("ext", "jpg");
        if (uriStr == null || uriStr.isEmpty() || photoId == null || photoId.isEmpty()) {
            call.reject("Missing contentUri or photoId");
            return;
        }
        String safeExt = ext.replaceAll("[^a-zA-Z0-9]", "");
        if (safeExt.isEmpty()) safeExt = "jpg";
        String safeId = photoId.replaceAll("[^a-zA-Z0-9_-]", "");
        if (safeId.isEmpty()) safeId = "photo_" + System.currentTimeMillis();
        final String relPath = "originals/" + safeId + "." + safeExt;

        ioPool.execute(() -> {
            File destFile = null;
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                Uri sourceUri = Uri.parse(uriStr);
                if (!"content".equals(sourceUri.getScheme())) {
                    call.reject("Invalid URI scheme: only content:// URIs are permitted");
                    return;
                }
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    boolean hasLoc =
                        ContextCompat.checkSelfPermission(ctx, "android.permission.ACCESS_MEDIA_LOCATION") ==
                        PackageManager.PERMISSION_GRANTED;
                    if (hasLoc) {
                        try {
                            sourceUri = MediaStore.setRequireOriginal(sourceUri);
                        } catch (Exception ignored) {
                            sourceUri = Uri.parse(uriStr);
                        }
                    }
                }

                destFile = new File(ctx.getFilesDir(), relPath);
                File parent = destFile.getParentFile();
                if (parent != null && !parent.exists()) {
                    parent.mkdirs();
                }

                long totalWritten = 0;
                try (
                    InputStream in = resolver.openInputStream(sourceUri);
                    FileOutputStream out = new FileOutputStream(destFile)
                ) {
                    if (in == null) {
                        destFile.delete();
                        call.reject("Unable to open InputStream for URI");
                        return;
                    }
                    byte[] buf = new byte[65536];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                        totalWritten += read;
                    }
                    out.flush();
                }

                JSObject res = new JSObject();
                res.put("originalPath", relPath);
                res.put("byteSize", totalWritten);
                call.resolve(res);
            } catch (Exception ex) {
                if (destFile != null && destFile.exists()) {
                    destFile.delete();
                }
                call.reject("copyUriToPrivateOriginal failed: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void captureWithCamera(PluginCall call) {
        Context ctx = getContext();
        if (ContextCompat.checkSelfPermission(ctx, Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            requestPermissionForAlias("camera", call, "onCameraPermForCapture");
            return;
        }
        launchCameraCapture(call);
    }

    @PermissionCallback
    private void onCameraPermForCapture(PluginCall call) {
        if (
            ContextCompat.checkSelfPermission(getContext(), Manifest.permission.CAMERA) !=
            PackageManager.PERMISSION_GRANTED
        ) {
            call.reject("未授予相机权限，无法调起拍摄");
            return;
        }
        launchCameraCapture(call);
    }

    private Uri resolveReadableSourceUri(Context ctx, String uriStr) {
        Uri sourceUri = Uri.parse(uriStr);
        if (!"content".equals(sourceUri.getScheme())) {
            throw new IllegalArgumentException("Invalid URI scheme: only content:// URIs are permitted");
        }
        try {
            ctx.getContentResolver().takePersistableUriPermission(
                sourceUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (Exception ignored) {
            // MediaStore URIs rely on READ_MEDIA_IMAGES rather than SAF persistable grants
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            boolean hasLoc =
                ContextCompat.checkSelfPermission(ctx, "android.permission.ACCESS_MEDIA_LOCATION") ==
                PackageManager.PERMISSION_GRANTED;
            if (hasLoc) {
                try {
                    return MediaStore.setRequireOriginal(sourceUri);
                } catch (Exception ignored) {
                    return sourceUri;
                }
            }
        }
        return sourceUri;
    }

    private static Double parseRationalOrDouble(String raw) {
        if (raw == null || raw.trim().isEmpty()) return null;
        String s = raw.trim();
        try {
            if (s.contains("/")) {
                String[] parts = s.split("/");
                if (parts.length == 2) {
                    double num = Double.parseDouble(parts[0].trim());
                    double den = Double.parseDouble(parts[1].trim());
                    if (den != 0) return num / den;
                }
                return null;
            }
            return Double.parseDouble(s);
        } catch (Exception ex) {
            return null;
        }
    }

    private static String formatExposureFromSeconds(Double sec) {
        if (sec == null || sec <= 0 || Double.isNaN(sec) || Double.isInfinite(sec)) return null;
        if (sec >= 1.0) {
            return String.format(Locale.US, "%.1fs", sec).replace(".0s", "s");
        }
        long denom = Math.round(1.0 / sec);
        if (denom <= 1) return String.format(Locale.US, "%.2fs", sec);
        return "1/" + denom + "s";
    }

    private static int findEmbeddedMp4Start(byte[] tail, int validLen) {
        if (tail == null || validLen < 16) return -1;
        // Scan for ISO BMFF 'ftyp' box header (size >= 16, size <= remaining)
        for (int i = 4; i <= validLen - 12; i++) {
            if (
                tail[i] == 'f' &&
                tail[i + 1] == 't' &&
                tail[i + 2] == 'y' &&
                tail[i + 3] == 'p'
            ) {
                int boxStart = i - 4;
                long boxSize =
                    ((tail[boxStart] & 0xFFL) << 24) |
                    ((tail[boxStart + 1] & 0xFFL) << 16) |
                    ((tail[boxStart + 2] & 0xFFL) << 8) |
                    (tail[boxStart + 3] & 0xFFL);
                int remaining = validLen - boxStart;
                if (boxSize >= 16 && boxSize <= remaining && remaining >= 64 * 1024) {
                    String brand = new String(tail, i + 4, 4);
                    if (
                        brand.startsWith("mp4") ||
                        brand.startsWith("iso") ||
                        brand.startsWith("M4V") ||
                        brand.startsWith("qt") ||
                        brand.startsWith("avc") ||
                        brand.startsWith("3gp")
                    ) {
                        return boxStart;
                    }
                }
            }
        }
        return -1;
    }

    private static byte[] readStreamTail(InputStream in, int maxTailBytes, long[] totalBytesOut) throws Exception {
        byte[] ring = new byte[maxTailBytes];
        int writePos = 0;
        long total = 0;
        byte[] buf = new byte[65536];
        int read;
        while ((read = in.read(buf)) != -1) {
            total += read;
            int offset = 0;
            int left = read;
            if (left >= maxTailBytes) {
                System.arraycopy(buf, left - maxTailBytes, ring, 0, maxTailBytes);
                writePos = 0;
                continue;
            }
            while (left > 0) {
                int space = maxTailBytes - writePos;
                int toCopy = Math.min(space, left);
                System.arraycopy(buf, offset, ring, writePos, toCopy);
                writePos = (writePos + toCopy) % maxTailBytes;
                offset += toCopy;
                left -= toCopy;
            }
        }
        totalBytesOut[0] = total;
        int actualLen = (int) Math.min(total, maxTailBytes);
        byte[] out = new byte[actualLen];
        if (total <= maxTailBytes) {
            System.arraycopy(ring, 0, out, 0, actualLen);
        } else {
            int firstPart = maxTailBytes - writePos;
            System.arraycopy(ring, writePos, out, 0, firstPart);
            System.arraycopy(ring, 0, out, firstPart, writePos);
        }
        return out;
    }

    private static Bitmap applyExifOrientation(Bitmap bmp, int orientation) {
        Matrix m = new Matrix();
        switch (orientation) {
            case ExifInterface.ORIENTATION_ROTATE_90:
                m.postRotate(90);
                break;
            case ExifInterface.ORIENTATION_ROTATE_180:
                m.postRotate(180);
                break;
            case ExifInterface.ORIENTATION_ROTATE_270:
                m.postRotate(270);
                break;
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL:
                m.postScale(-1, 1);
                break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL:
                m.postScale(1, -1);
                break;
            default:
                return bmp;
        }
        Bitmap rotated = Bitmap.createBitmap(bmp, 0, 0, bmp.getWidth(), bmp.getHeight(), m, true);
        if (rotated != bmp) bmp.recycle();
        return rotated;
    }

    private static JSArray extractThreePaletteHex(Bitmap bmp) {
        JSArray arr = new JSArray();
        try {
            Bitmap tiny = Bitmap.createScaledBitmap(bmp, 16, 16, true);
            long rSum = 0, gSum = 0, bSum = 0;
            int cnt = 0;
            int bestSatR = 217, bestSatG = 119, bestSatB = 6;
            float bestSat = -1f;
            int secR = 3, secG = 105, secB = 161;
            float secScore = -1f;
            float[] hsv = new float[3];
            for (int y = 0; y < tiny.getHeight(); y++) {
                for (int x = 0; x < tiny.getWidth(); x++) {
                    int px = tiny.getPixel(x, y);
                    int r = Color.red(px);
                    int g = Color.green(px);
                    int b = Color.blue(px);
                    rSum += r;
                    gSum += g;
                    bSum += b;
                    cnt++;
                    Color.RGBToHSV(r, g, b, hsv);
                    float score = hsv[1] * (1f - Math.abs(hsv[2] - 0.55f));
                    if (score > bestSat) {
                        bestSat = score;
                        bestSatR = r;
                        bestSatG = g;
                        bestSatB = b;
                    } else if (score > secScore && Math.abs(r - bestSatR) + Math.abs(g - bestSatG) + Math.abs(b - bestSatB) > 90) {
                        secScore = score;
                        secR = r;
                        secG = g;
                        secB = b;
                    }
                }
            }
            tiny.recycle();
            int avgR = cnt > 0 ? (int) (rSum / cnt) : 49;
            int avgG = cnt > 0 ? (int) (gSum / cnt) : 46;
            int avgB = cnt > 0 ? (int) (bSum / cnt) : 129;
            arr.put(String.format(Locale.US, "#%02x%02x%02x", bestSatR, bestSatG, bestSatB));
            arr.put(String.format(Locale.US, "#%02x%02x%02x", secR, secG, secB));
            arr.put(String.format(Locale.US, "#%02x%02x%02x", avgR, avgG, avgB));
        } catch (Exception ignored) {
            arr.put("#d97706");
            arr.put("#0369a1");
            arr.put("#312e81");
        }
        return arr;
    }

    private int purgeCacheSubdir(Context ctx, String subDirName) {
        File dir = new File(ctx.getCacheDir(), subDirName);
        if (!dir.exists() || !dir.isDirectory()) return 0;
        File[] files = dir.listFiles();
        if (files == null) return 0;
        int deleted = 0;
        for (File f : files) {
            if (f != null && f.isFile() && f.delete()) deleted++;
        }
        return deleted;
    }

    @PluginMethod
    public void inspectUriForReference(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        String photoId = call.getString("photoId", "");
        if (uriStr == null || uriStr.isEmpty() || photoId == null || photoId.isEmpty()) {
            call.reject("Missing contentUri or photoId");
            return;
        }
        String safeId = photoId.replaceAll("[^a-zA-Z0-9_-]", "");
        if (safeId.isEmpty()) safeId = "photo_" + System.currentTimeMillis();
        final String thumbRelPath = "thumbs/" + safeId + ".jpg";

        ioPool.execute(() -> {
            File thumbFile = null;
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                Uri sourceUri = resolveReadableSourceUri(ctx, uriStr);

                // 1. Measure original byte size
                long byteSize = 0;
                try (AssetFileDescriptor afd = resolver.openAssetFileDescriptor(sourceUri, "r")) {
                    if (afd != null && afd.getLength() > 0) {
                        byteSize = afd.getLength();
                    }
                } catch (Exception ignored) {
                    // Will compute during stream fallback if needed
                }

                // 2. Read EXIF + WGS-84 GPS directly from original stream without copying original
                JSObject exifObj = new JSObject();
                int orientation = ExifInterface.ORIENTATION_NORMAL;
                long capturedAt = 0;
                try (InputStream exifIn = resolver.openInputStream(sourceUri)) {
                    if (exifIn != null) {
                        ExifInterface exif = new ExifInterface(exifIn);
                        orientation = exif.getAttributeInt(
                            ExifInterface.TAG_ORIENTATION,
                            ExifInterface.ORIENTATION_NORMAL
                        );
                        exifObj.put("orientation", orientation);
                        String make = exif.getAttribute(ExifInterface.TAG_MAKE);
                        if (make != null && !make.trim().isEmpty()) exifObj.put("make", make.trim());
                        String model = exif.getAttribute(ExifInterface.TAG_MODEL);
                        if (model != null && !model.trim().isEmpty()) exifObj.put("model", model.trim());
                        String lens = exif.getAttribute("LensModel");
                        if (lens != null && !lens.trim().isEmpty()) exifObj.put("lensModel", lens.trim());
                        Double focal = parseRationalOrDouble(exif.getAttribute(ExifInterface.TAG_FOCAL_LENGTH));
                        if (focal != null && focal > 0) {
                            exifObj.put("focalLength", Math.round(focal * 10.0) / 10.0);
                        }
                        int eq35 = exif.getAttributeInt(ExifInterface.TAG_FOCAL_LENGTH_IN_35MM_FILM, 0);
                        if (eq35 > 0) exifObj.put("focalLengthEquivalent", eq35);
                        Double fNum = parseRationalOrDouble(exif.getAttribute(ExifInterface.TAG_F_NUMBER));
                        if (fNum == null) {
                            fNum = parseRationalOrDouble(exif.getAttribute(ExifInterface.TAG_APERTURE_VALUE));
                        }
                        if (fNum != null && fNum > 0) {
                            exifObj.put("fNumber", Math.round(fNum * 10.0) / 10.0);
                        }
                        Double expSec = parseRationalOrDouble(exif.getAttribute(ExifInterface.TAG_EXPOSURE_TIME));
                        String expFmt = formatExposureFromSeconds(expSec);
                        if (expFmt != null) exifObj.put("exposureTime", expFmt);

                        String isoStr = exif.getAttribute("PhotographicSensitivity");
                        if (isoStr == null || isoStr.isEmpty()) {
                            isoStr = exif.getAttribute(ExifInterface.TAG_ISO_SPEED_RATINGS);
                        }
                        if (isoStr != null && !isoStr.isEmpty()) {
                            try {
                                int isoVal = Integer.parseInt(isoStr.split("[,\\s]+")[0].trim());
                                if (isoVal > 0) exifObj.put("iso", isoVal);
                            } catch (Exception ignored) {
                                // ignore malformed iso
                            }
                        }

                        Double ev = parseRationalOrDouble(exif.getAttribute(ExifInterface.TAG_EXPOSURE_BIAS_VALUE));
                        if (ev != null) exifObj.put("exposureBias", Math.round(ev * 100.0) / 100.0);

                        String sw = exif.getAttribute(ExifInterface.TAG_SOFTWARE);
                        if (sw != null && !sw.trim().isEmpty()) exifObj.put("software", sw.trim());

                        float[] latLong = new float[2];
                        if (exif.getLatLong(latLong)) {
                            exifObj.put("latitude", Math.round(latLong[0] * 1_000_000.0) / 1_000_000.0);
                            exifObj.put("longitude", Math.round(latLong[1] * 1_000_000.0) / 1_000_000.0);
                        }

                        String dtRaw = exif.getAttribute(ExifInterface.TAG_DATETIME_ORIGINAL);
                        if (dtRaw == null || dtRaw.isEmpty()) {
                            dtRaw = exif.getAttribute(ExifInterface.TAG_DATETIME);
                        }
                        if (dtRaw != null && !dtRaw.trim().isEmpty()) {
                            try {
                                SimpleDateFormat sdf = new SimpleDateFormat("yyyy:MM:dd HH:mm:ss", Locale.US);
                                Date parsed = sdf.parse(dtRaw.trim());
                                if (parsed != null) {
                                    capturedAt = parsed.getTime();
                                    exifObj.put("capturedAt", capturedAt);
                                }
                            } catch (Exception ignored) {
                                // ignore date parse error
                            }
                        }
                    }
                } catch (Exception ignored) {
                    // Proceed with thumbnail generation even if EXIF absent (e.g. PNG)
                }

                // 3. Measure full bounds & decode downsampled thumbnail (<= 1280px, ~50-120KB)
                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                try (InputStream bIn = resolver.openInputStream(sourceUri)) {
                    if (bIn != null) BitmapFactory.decodeStream(bIn, null, bounds);
                }
                int rawW = Math.max(1, bounds.outWidth);
                int rawH = Math.max(1, bounds.outHeight);
                boolean swapAxes =
                    orientation == ExifInterface.ORIENTATION_ROTATE_90 ||
                    orientation == ExifInterface.ORIENTATION_ROTATE_270 ||
                    orientation == ExifInterface.ORIENTATION_TRANSPOSE ||
                    orientation == ExifInterface.ORIENTATION_TRANSVERSE;
                int orientedW = swapAxes ? rawH : rawW;
                int orientedH = swapAxes ? rawW : rawH;

                int maxEdge = 1280;
                int sampleSize = 1;
                int longest = Math.max(rawW, rawH);
                while (longest / (sampleSize * 2) >= maxEdge) {
                    sampleSize *= 2;
                }

                BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
                decodeOpts.inSampleSize = sampleSize;
                Bitmap bmp;
                try (InputStream dIn = resolver.openInputStream(sourceUri)) {
                    bmp = dIn != null ? BitmapFactory.decodeStream(dIn, null, decodeOpts) : null;
                }
                if (bmp == null) {
                    call.reject("无法解码系统相册图片");
                    return;
                }

                bmp = applyExifOrientation(bmp, orientation);
                int curLongest = Math.max(bmp.getWidth(), bmp.getHeight());
                if (curLongest > maxEdge) {
                    float ratio = (float) maxEdge / (float) curLongest;
                    int tw = Math.max(1, Math.round(bmp.getWidth() * ratio));
                    int th = Math.max(1, Math.round(bmp.getHeight() * ratio));
                    Bitmap scaled = Bitmap.createScaledBitmap(bmp, tw, th, true);
                    if (scaled != bmp) bmp.recycle();
                    bmp = scaled;
                }

                JSArray paletteArr = extractThreePaletteHex(bmp);

                thumbFile = new File(ctx.getFilesDir(), thumbRelPath);
                File parent = thumbFile.getParentFile();
                if (parent != null && !parent.exists()) parent.mkdirs();
                try (FileOutputStream out = new FileOutputStream(thumbFile)) {
                    bmp.compress(Bitmap.CompressFormat.JPEG, 82, out);
                    out.flush();
                } finally {
                    bmp.recycle();
                }

                // 4. Lightweight tail scan (max 6MB ring buffer) to detect embedded Motion Photo MP4
                boolean isLivePhoto = false;
                try (InputStream liveIn = resolver.openInputStream(sourceUri)) {
                    if (liveIn != null) {
                        long[] streamedLen = new long[1];
                        byte[] tail = readStreamTail(liveIn, 6 * 1024 * 1024, streamedLen);
                        if (byteSize <= 0 && streamedLen[0] > 0) {
                            byteSize = streamedLen[0];
                        }
                        isLivePhoto = findEmbeddedMp4Start(tail, tail.length) >= 0;
                    }
                } catch (Exception ignored) {
                    isLivePhoto = false;
                }

                JSObject res = new JSObject();
                res.put("thumbPath", thumbRelPath);
                res.put("thumbByteSize", thumbFile.length());
                res.put("byteSize", byteSize);
                res.put("width", orientedW);
                res.put("height", orientedH);
                res.put("exif", exifObj);
                res.put("palette", paletteArr);
                res.put("isLivePhoto", isLivePhoto);
                if (capturedAt > 0) res.put("capturedAt", capturedAt);
                call.resolve(res);
            } catch (Exception ex) {
                if (thumbFile != null && thumbFile.exists()) {
                    thumbFile.delete();
                }
                call.reject("inspectUriForReference failed: " + ex.getMessage());
            }
        });
    }

    @PluginMethod
    public void resolveUriForViewer(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        String photoId = call.getString("photoId", "view");
        String ext = call.getString("ext", "jpg");
        if (uriStr == null || uriStr.isEmpty()) {
            JSObject missing = new JSObject();
            missing.put("missing", true);
            call.resolve(missing);
            return;
        }
        String rawSafeId = photoId.replaceAll("[^a-zA-Z0-9_-]", "");
        String rawSafeExt = ext.replaceAll("[^a-zA-Z0-9]", "");
        final String safeId = rawSafeId.isEmpty() ? "view_" + System.currentTimeMillis() : rawSafeId;
        final String safeExt = rawSafeExt.isEmpty() ? "jpg" : rawSafeExt;

        ioPool.execute(() -> {
            File tmpFile = null;
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                Uri sourceUri = resolveReadableSourceUri(ctx, uriStr);

                // Quick accessibility check first
                try (AssetFileDescriptor afd = resolver.openAssetFileDescriptor(sourceUri, "r")) {
                    if (afd == null) {
                        JSObject missing = new JSObject();
                        missing.put("missing", true);
                        call.resolve(missing);
                        return;
                    }
                }

                // Keep at most 1 temporary viewer file in cacheDir/viewer_tmp
                purgeCacheSubdir(ctx, "viewer_tmp");
                File tmpDir = new File(ctx.getCacheDir(), "viewer_tmp");
                if (!tmpDir.exists()) tmpDir.mkdirs();
                tmpFile = new File(tmpDir, safeId + "_" + System.currentTimeMillis() + "." + safeExt);

                long written = 0;
                try (
                    InputStream in = resolver.openInputStream(sourceUri);
                    FileOutputStream out = new FileOutputStream(tmpFile)
                ) {
                    if (in == null) {
                        JSObject missing = new JSObject();
                        missing.put("missing", true);
                        call.resolve(missing);
                        return;
                    }
                    byte[] buf = new byte[65536];
                    int read;
                    while ((read = in.read(buf)) != -1) {
                        out.write(buf, 0, read);
                        written += read;
                    }
                    out.flush();
                }

                if (written <= 0) {
                    tmpFile.delete();
                    JSObject missing = new JSObject();
                    missing.put("missing", true);
                    call.resolve(missing);
                    return;
                }

                JSObject res = new JSObject();
                res.put("missing", false);
                res.put("fileUri", Uri.fromFile(tmpFile).toString());
                res.put("byteSize", written);
                call.resolve(res);
            } catch (Exception ex) {
                if (tmpFile != null && tmpFile.exists()) tmpFile.delete();
                JSObject missing = new JSObject();
                missing.put("missing", true);
                missing.put("reason", ex.getMessage());
                call.resolve(missing);
            }
        });
    }

    @PluginMethod
    public void extractLiveVideoToTempCache(PluginCall call) {
        String uriStr = call.getString("contentUri", "");
        String photoId = call.getString("photoId", "live");
        if (uriStr == null || uriStr.isEmpty()) {
            JSObject notFound = new JSObject();
            notFound.put("found", false);
            call.resolve(notFound);
            return;
        }
        String rawSafeId = photoId.replaceAll("[^a-zA-Z0-9_-]", "");
        final String safeId = rawSafeId.isEmpty() ? "live_" + System.currentTimeMillis() : rawSafeId;

        ioPool.execute(() -> {
            File outFile = null;
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
                Uri sourceUri = resolveReadableSourceUri(ctx, uriStr);

                byte[] tail;
                try (InputStream in = resolver.openInputStream(sourceUri)) {
                    if (in == null) {
                        JSObject res = new JSObject();
                        res.put("found", false);
                        call.resolve(res);
                        return;
                    }
                    long[] streamedLen = new long[1];
                    tail = readStreamTail(in, 8 * 1024 * 1024, streamedLen);
                }

                int start = findEmbeddedMp4Start(tail, tail.length);
                if (start < 0) {
                    JSObject res = new JSObject();
                    res.put("found", false);
                    call.resolve(res);
                    return;
                }

                purgeCacheSubdir(ctx, "live_tmp");
                File tmpDir = new File(ctx.getCacheDir(), "live_tmp");
                if (!tmpDir.exists()) tmpDir.mkdirs();
                outFile = new File(tmpDir, safeId + "_" + System.currentTimeMillis() + ".mp4");
                try (FileOutputStream out = new FileOutputStream(outFile)) {
                    out.write(tail, start, tail.length - start);
                    out.flush();
                }

                JSObject res = new JSObject();
                res.put("found", true);
                res.put("fileUri", Uri.fromFile(outFile).toString());
                call.resolve(res);
            } catch (Exception ex) {
                if (outFile != null && outFile.exists()) outFile.delete();
                JSObject res = new JSObject();
                res.put("found", false);
                res.put("reason", ex.getMessage());
                call.resolve(res);
            }
        });
    }

    @PluginMethod
    public void cleanupTempViewerCache(PluginCall call) {
        ioPool.execute(() -> {
            Context ctx = getContext();
            int deleted = purgeCacheSubdir(ctx, "viewer_tmp") + purgeCacheSubdir(ctx, "live_tmp");
            JSObject res = new JSObject();
            res.put("deletedCount", deleted);
            call.resolve(res);
        });
    }

    private void launchCameraCapture(PluginCall call) {
        try {
            Context ctx = getContext();
            String rawId = call.getString("photoId", "photo_" + System.currentTimeMillis());
            String safeId = rawId.replaceAll("[^a-zA-Z0-9_-]", "");
            if (safeId.isEmpty()) safeId = "photo_" + System.currentTimeMillis();
            String fileName = "Lumina_" + System.currentTimeMillis() + ".jpg";

            // Prefer writing full-res capture straight into system gallery DCIM/LuminaFolio for uri_ref mode
            Uri mediaStoreUri = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                try {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, fileName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    values.put(
                        MediaStore.Images.Media.RELATIVE_PATH,
                        Environment.DIRECTORY_DCIM + "/LuminaFolio"
                    );
                    mediaStoreUri = ctx
                        .getContentResolver()
                        .insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                } catch (Exception ignored) {
                    mediaStoreUri = null;
                }
            }

            if (mediaStoreUri != null) {
                Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
                intent.putExtra(MediaStore.EXTRA_OUTPUT, mediaStoreUri);
                intent.addFlags(
                    Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
                call.getData().put("_targetSourceUri", mediaStoreUri.toString());
                call.getData().put("_targetFileName", fileName);
                call.getData().put("_targetPhotoId", safeId);
                startActivityForResult(call, intent, "onCameraActivityResult");
                return;
            }

            // Fallback to private local copy if MediaStore insert unavailable
            String relPath = "originals/" + safeId + ".jpg";
            File outFile = new File(ctx.getFilesDir(), relPath);
            File parent = outFile.getParentFile();
            if (parent != null && !parent.exists()) {
                parent.mkdirs();
            }

            Uri contentUri = FileProvider.getUriForFile(
                ctx,
                ctx.getPackageName() + ".fileprovider",
                outFile
            );

            Intent intent = new Intent(MediaStore.ACTION_IMAGE_CAPTURE);
            intent.putExtra(MediaStore.EXTRA_OUTPUT, contentUri);
            intent.addFlags(
                Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION
            );

            call.getData().put("_targetRelPath", relPath);
            call.getData().put("_targetFileName", fileName);
            call.getData().put("_targetPhotoId", safeId);
            startActivityForResult(call, intent, "onCameraActivityResult");
        } catch (Exception ex) {
            call.reject("无法启动系统相机: " + ex.getMessage());
        }
    }

    @ActivityCallback
    private void onCameraActivityResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String sourceUriStr = call.getString("_targetSourceUri", "");
        String relPath = call.getString("_targetRelPath", "");
        String fileName = call.getString("_targetFileName", "Lumina_CAM_" + System.currentTimeMillis() + ".jpg");
        String photoId = call.getString("_targetPhotoId", "");

        if (sourceUriStr != null && !sourceUriStr.isEmpty() && photoId != null && !photoId.isEmpty()) {
            Uri uri = Uri.parse(sourceUriStr);
            long size = 0;
            if (result.getResultCode() == Activity.RESULT_OK) {
                try (AssetFileDescriptor afd = getContext().getContentResolver().openAssetFileDescriptor(uri, "r")) {
                    if (afd != null) size = afd.getLength();
                } catch (Exception ignored) {
                    size = 0;
                }
            }
            if (result.getResultCode() == Activity.RESULT_OK && size > 0) {
                JSObject res = new JSObject();
                res.put("cancelled", false);
                res.put("storageMode", "uri_ref");
                res.put("photoId", photoId);
                res.put("sourceUri", sourceUriStr);
                res.put("fileName", fileName);
                res.put("mimeType", "image/jpeg");
                res.put("byteSize", size);
                call.resolve(res);
            } else {
                try {
                    getContext().getContentResolver().delete(uri, null, null);
                } catch (Exception ignored) {
                    // ignore cleanup failure
                }
                JSObject res = new JSObject();
                res.put("cancelled", true);
                call.resolve(res);
            }
            return;
        }

        if (relPath == null || relPath.isEmpty() || photoId == null || photoId.isEmpty()) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            call.resolve(res);
            return;
        }
        File outFile = new File(getContext().getFilesDir(), relPath);

        if (result.getResultCode() == Activity.RESULT_OK && outFile.isFile() && outFile.length() > 0) {
            JSObject res = new JSObject();
            res.put("cancelled", false);
            res.put("storageMode", "local_copy");
            res.put("photoId", photoId);
            res.put("originalPath", relPath);
            res.put("fileName", fileName);
            res.put("mimeType", "image/jpeg");
            res.put("byteSize", outFile.length());
            call.resolve(res);
        } else {
            if (outFile.exists()) {
                outFile.delete();
            }
            JSObject res = new JSObject();
            res.put("cancelled", true);
            call.resolve(res);
        }
    }

    @PluginMethod
    public void getAppVersion(PluginCall call) {
        try {
            Context ctx = getContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            JSObject res = new JSObject();
            res.put("versionName", info.versionName != null ? info.versionName : "2.2.2");
            long versionCode =
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                    ? info.getLongVersionCode()
                    : info.versionCode;
            res.put("versionCode", versionCode);
            call.resolve(res);
        } catch (Exception ex) {
            JSObject fallback = new JSObject();
            fallback.put("versionName", "2.2.2");
            fallback.put("versionCode", 14);
            call.resolve(fallback);
        }
    }

    private int purgeUpdateCacheDir(Context ctx) {
        File dir = new File(ctx.getCacheDir(), "updates");
        if (!dir.exists() || !dir.isDirectory()) return 0;
        File[] files = dir.listFiles();
        if (files == null) return 0;
        int deleted = 0;
        for (File f : files) {
            if (f != null && f.isFile() && f.getName().toLowerCase().endsWith(".apk")) {
                if (f.delete()) deleted++;
            }
        }
        return deleted;
    }

    @PluginMethod
    public void cleanupUpdateCache(PluginCall call) {
        ioPool.execute(() -> {
            int deleted = purgeUpdateCacheDir(getContext());
            JSObject res = new JSObject();
            res.put("deletedCount", deleted);
            call.resolve(res);
        });
    }

    private boolean isAllowedPublicHttpsUrl(String rawUrl) {
        if (rawUrl == null || !rawUrl.startsWith("https://")) return false;
        try {
            Uri parsed = Uri.parse(rawUrl);
            String host = parsed.getHost() != null ? parsed.getHost().toLowerCase(Locale.US) : "";
            if (host.isEmpty() || !host.contains(".")) return false;
            if (
                host.equals("localhost") ||
                host.endsWith(".local") ||
                host.startsWith("127.") ||
                host.startsWith("10.") ||
                host.startsWith("192.168.") ||
                host.equals("0.0.0.0")
            ) {
                return false;
            }
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isValidApkFile(File file) {
        if (file == null || !file.isFile() || file.length() <= 1024L * 1024L) {
            return false;
        }
        byte[] header = new byte[4];
        try (FileInputStream fis = new FileInputStream(file)) {
            int read = fis.read(header);
            return (
                read == 4 &&
                (header[0] & 0xFF) == 0x50 &&
                (header[1] & 0xFF) == 0x4B &&
                (header[2] & 0xFF) == 0x03 &&
                (header[3] & 0xFF) == 0x04
            );
        } catch (Exception ignored) {
            return false;
        }
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (!isAllowedPublicHttpsUrl(url)) {
            call.reject("无效的外部链接");
            return;
        }
        Activity act = getActivity();
        if (act == null) {
            call.reject("无法打开系统浏览器");
            return;
        }
        act.runOnUiThread(() -> {
            try {
                Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                act.startActivity(intent);
                JSObject res = new JSObject();
                res.put("opened", true);
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("打开浏览器失败: " + ex.getMessage());
            }
        });
    }

    private HttpURLConnection openFollowedConnection(
        String startUrl,
        int connectTimeoutMs,
        int readTimeoutMs,
        String rangeHeader
    ) throws Exception {
        String currentUrl = startUrl;
        int redirects = 0;

        while (redirects < 8) {
            if (updateDownloadCancelled.get()) {
                throw new IllegalStateException("CANCELLED");
            }
            if (!isAllowedPublicHttpsUrl(currentUrl)) {
                throw new IllegalStateException("重定向目标协议或域名不合法");
            }
            URL urlObj = new URL(currentUrl);
            HttpURLConnection conn = (HttpURLConnection) urlObj.openConnection();
            conn.setConnectTimeout(connectTimeoutMs);
            conn.setReadTimeout(readTimeoutMs);
            conn.setInstanceFollowRedirects(false);
            conn.setRequestProperty("Accept", "application/octet-stream, */*");
            conn.setRequestProperty("Accept-Encoding", "identity");
            conn.setRequestProperty("User-Agent", "Mozilla/5.0 (Linux; Android 15) LuminaFolio-Android");
            if (rangeHeader != null && !rangeHeader.isEmpty()) {
                conn.setRequestProperty("Range", rangeHeader);
            }

            int code = conn.getResponseCode();
            if (
                code == HttpURLConnection.HTTP_MOVED_PERM ||
                code == HttpURLConnection.HTTP_MOVED_TEMP ||
                code == HttpURLConnection.HTTP_SEE_OTHER ||
                code == 307 ||
                code == 308
            ) {
                String loc = conn.getHeaderField("Location");
                conn.disconnect();
                if (loc == null || loc.isEmpty()) {
                    throw new IllegalStateException("重定向地址为空");
                }
                currentUrl = new URL(urlObj, loc).toString();
                redirects++;
                continue;
            }
            if (code != HttpURLConnection.HTTP_OK && code != HttpURLConnection.HTTP_PARTIAL) {
                conn.disconnect();
                throw new IllegalStateException("HTTP " + code);
            }
            return conn;
        }
        throw new IllegalStateException("重定向次数过多或无法建立连接");
    }

    private List<String> rankUpdateSourcesBySpeed(List<String> candidates) {
        if (candidates.size() <= 1) return candidates;

        final List<String> winnerUrls = Collections.synchronizedList(new ArrayList<>());
        final Map<String, Long> elapsedMap = new ConcurrentHashMap<>();
        final CountDownLatch firstHit = new CountDownLatch(1);
        final CountDownLatch allDone = new CountDownLatch(candidates.size());
        ExecutorService probePool = Executors.newFixedThreadPool(Math.min(candidates.size(), 5));

        for (final String url : candidates) {
            probePool.execute(() -> {
                HttpURLConnection probeConn = null;
                long startMs = System.currentTimeMillis();
                try {
                    if (updateDownloadCancelled.get()) return;
                    probeConn = openFollowedConnection(url, 3500, 3500, "bytes=0-65535");
                    byte[] head = new byte[4];
                    int readTotal = 0;
                    try (InputStream in = probeConn.getInputStream()) {
                        while (readTotal < 4) {
                            int n = in.read(head, readTotal, 4 - readTotal);
                            if (n <= 0) break;
                            readTotal += n;
                        }
                    }
                    boolean isZipMagic =
                        readTotal == 4 &&
                        (head[0] & 0xFF) == 0x50 &&
                        (head[1] & 0xFF) == 0x4B &&
                        (head[2] & 0xFF) == 0x03 &&
                        (head[3] & 0xFF) == 0x04;
                    if (isZipMagic) {
                        elapsedMap.put(url, System.currentTimeMillis() - startMs);
                        winnerUrls.add(url);
                        firstHit.countDown();
                    }
                } catch (Exception ignored) {
                    // Unreachable or invalid mirror
                } finally {
                    if (probeConn != null) {
                        try {
                            probeConn.disconnect();
                        } catch (Exception ignored) {
                            // ignore
                        }
                    }
                    allDone.countDown();
                }
            });
        }

        try {
            if (firstHit.await(3600, TimeUnit.MILLISECONDS)) {
                // Give near-fastest backups a brief 350ms window to finish probing
                allDone.await(350, TimeUnit.MILLISECONDS);
            }
        } catch (InterruptedException ignored) {
            Thread.currentThread().interrupt();
        } finally {
            probePool.shutdownNow();
        }

        List<String> ranked = new ArrayList<>();
        synchronized (winnerUrls) {
            List<String> fast = new ArrayList<>(winnerUrls);
            Collections.sort(fast, Comparator.comparingLong(u -> elapsedMap.getOrDefault(u, 99999L)));
            ranked.addAll(fast);
        }
        for (String u : candidates) {
            if (!ranked.contains(u)) {
                ranked.add(u);
            }
        }
        return ranked;
    }

    @PluginMethod
    public void cancelUpdateDownload(PluginCall call) {
        updateDownloadCancelled.set(true);
        HttpURLConnection conn = activeUpdateConn;
        if (conn != null) {
            ioPool.execute(() -> {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                    // ignore
                }
            });
        }
        JSObject res = new JSObject();
        res.put("cancelled", true);
        call.resolve(res);
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        Set<String> uniqueUrls = new LinkedHashSet<>();
        JSArray urlsArr = call.getArray("urls");
        if (urlsArr != null) {
            for (int i = 0; i < urlsArr.length(); i++) {
                String candidate = urlsArr.optString(i, "").trim();
                if (isAllowedPublicHttpsUrl(candidate)) {
                    uniqueUrls.add(candidate);
                }
            }
        }
        String singleUrl = call.getString("url", "");
        if (singleUrl != null && isAllowedPublicHttpsUrl(singleUrl.trim())) {
            uniqueUrls.add(singleUrl.trim());
        }

        if (uniqueUrls.isEmpty()) {
            call.reject("无效的安装包下载地址");
            return;
        }

        Double expectedDouble = call.getDouble("expectedSize", 0.0);
        final long expectedSize = expectedDouble != null && expectedDouble > 0 ? expectedDouble.longValue() : 0L;
        final List<String> rawCandidates = new ArrayList<>(uniqueUrls);
        updateDownloadCancelled.set(false);

        ioPool.execute(() -> {
            Context ctx = getContext();
            // Always remove leftover APKs before downloading a new package
            purgeUpdateCacheDir(ctx);

            File updatesDir = new File(ctx.getCacheDir(), "updates");
            if (!updatesDir.exists()) {
                updatesDir.mkdirs();
            }

            JSObject probeEvent = new JSObject();
            probeEvent.put("percent", 0);
            probeEvent.put("downloadedBytes", 0);
            probeEvent.put("totalBytes", expectedSize);
            probeEvent.put("speedBytesPerSec", 0);
            probeEvent.put("stage", "probing");
            notifyListeners("updateDownloadProgress", probeEvent);

            List<String> candidateUrls = rankUpdateSourcesBySpeed(rawCandidates);
            if (updateDownloadCancelled.get()) {
                call.reject("CANCELLED");
                return;
            }

            File readyApk = null;
            String succeededUrl = null;
            long finalTotalBytes = 0;
            String lastError = "连接超时";

            for (int srcIdx = 0; srcIdx < candidateUrls.size(); srcIdx++) {
                if (updateDownloadCancelled.get()) {
                    call.reject("CANCELLED");
                    return;
                }
                String startUrl = candidateUrls.get(srcIdx);
                File attemptFile = new File(
                    updatesDir,
                    "lumina-folio-update-" + System.currentTimeMillis() + "-" + srcIdx + ".apk"
                );
                HttpURLConnection conn = null;
                boolean hasMoreFallbacks = srcIdx < candidateUrls.size() - 1;
                try {
                    conn = openFollowedConnection(startUrl, 6000, 15000, null);
                    activeUpdateConn = conn;

                    long headerBytes = conn.getContentLengthLong();
                    long effectiveTotal = headerBytes > 0 ? headerBytes : expectedSize;
                    long downloaded = 0;
                    long streamStartMs = System.currentTimeMillis();
                    long lastEmitMs = 0;
                    long lastProgressBytes = 0;
                    long lastProgressMs = streamStartMs;

                    try (
                        InputStream in = conn.getInputStream();
                        FileOutputStream out = new FileOutputStream(attemptFile)
                    ) {
                        byte[] buf = new byte[65536];
                        int read;
                        while ((read = in.read(buf)) != -1) {
                            if (updateDownloadCancelled.get()) {
                                throw new IllegalStateException("CANCELLED");
                            }
                            out.write(buf, 0, read);
                            downloaded += read;
                            long now = System.currentTimeMillis();

                            // Slow-node / stalled-stream guard: switch to next mirror if average speed < 80 KB/s after 5s
                            long elapsedStreamMs = now - streamStartMs;
                            if (hasMoreFallbacks && elapsedStreamMs >= 5000L) {
                                long avgBytesPerSec = (downloaded * 1000L) / Math.max(1L, elapsedStreamMs);
                                if (avgBytesPerSec < 80L * 1024L) {
                                    throw new IllegalStateException("当前节点较慢，自动切换备用高速节点");
                                }
                            }

                            if (now - lastEmitMs >= 250L) {
                                long windowMs = Math.max(1L, now - lastProgressMs);
                                long windowBytes = Math.max(0L, downloaded - lastProgressBytes);
                                long speedBps = (windowBytes * 1000L) / windowMs;
                                int pct =
                                    effectiveTotal > 0
                                        ? (int) Math.min(99, (downloaded * 100L) / effectiveTotal)
                                        : 0;
                                lastEmitMs = now;
                                lastProgressMs = now;
                                lastProgressBytes = downloaded;

                                JSObject p = new JSObject();
                                p.put("percent", pct);
                                p.put("downloadedBytes", downloaded);
                                p.put("totalBytes", effectiveTotal);
                                p.put("speedBytesPerSec", speedBps);
                                p.put("stage", "downloading");
                                p.put("sourceIndex", srcIdx);
                                p.put("sourceCount", candidateUrls.size());
                                notifyListeners("updateDownloadProgress", p);
                            }
                        }
                        out.flush();
                    }

                    // Validate APK size (> 1MB) and ZIP/APK magic bytes (50 4B 03 04)
                    if (!isValidApkFile(attemptFile)) {
                        attemptFile.delete();
                        lastError = "安装包完整性校验未通过";
                        continue;
                    }

                    readyApk = attemptFile;
                    succeededUrl = startUrl;
                    finalTotalBytes = effectiveTotal > 0 ? effectiveTotal : attemptFile.length();
                    break;
                } catch (Exception ex) {
                    if (attemptFile.exists()) {
                        attemptFile.delete();
                    }
                    if (updateDownloadCancelled.get() || "CANCELLED".equals(ex.getMessage())) {
                        call.reject("CANCELLED");
                        return;
                    }
                    lastError = ex.getMessage() != null ? ex.getMessage() : "下载超时";
                } finally {
                    activeUpdateConn = null;
                    if (conn != null) {
                        conn.disconnect();
                    }
                }
            }

            if (readyApk == null) {
                call.reject("当前网络下载超时: " + lastError);
                return;
            }

            JSObject doneProgress = new JSObject();
            doneProgress.put("percent", 100);
            doneProgress.put("downloadedBytes", readyApk.length());
            doneProgress.put("totalBytes", finalTotalBytes);
            doneProgress.put("speedBytesPerSec", 0);
            doneProgress.put("stage", "done");
            notifyListeners("updateDownloadProgress", doneProgress);

            final File apkReady = readyApk;
            final String resolvedSourceUrl = succeededUrl;
            Activity act = getActivity();
            if (act == null) {
                call.reject("无法获取当前界面以启动安装器");
                return;
            }

            act.runOnUiThread(() -> {
                try {
                    if (
                        Build.VERSION.SDK_INT >= Build.VERSION_CODES.O &&
                        !ctx.getPackageManager().canRequestPackageInstalls()
                    ) {
                        Intent permIntent = new Intent(
                            Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                            Uri.parse("package:" + ctx.getPackageName())
                        );
                        permIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        ctx.startActivity(permIntent);
                        JSObject res = new JSObject();
                        res.put("status", "needs_permission");
                        res.put("apkPath", apkReady.getAbsolutePath());
                        res.put("usedUrl", resolvedSourceUrl);
                        call.resolve(res);
                        return;
                    }

                    Uri apkUri = FileProvider.getUriForFile(
                        ctx,
                        ctx.getPackageName() + ".fileprovider",
                        apkReady
                    );
                    Intent installIntent = new Intent(Intent.ACTION_VIEW);
                    installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    installIntent.addFlags(
                        Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION
                    );
                    ctx.startActivity(installIntent);

                    JSObject res = new JSObject();
                    res.put("status", "installer_launched");
                    res.put("apkPath", apkReady.getAbsolutePath());
                    res.put("usedUrl", resolvedSourceUrl);
                    call.resolve(res);
                } catch (Exception ex) {
                    call.reject("调起系统安装器失败: " + ex.getMessage());
                }
            });
        });
    }

    @PluginMethod
    public void savePosterToGallery(PluginCall call) {
        final String rawName = call.getString("fileName", "LuminaFolio_" + System.currentTimeMillis() + ".jpg");
        final String base64Data = call.getString("base64Data", "");
        if (base64Data == null || base64Data.isEmpty()) {
            call.reject("缺少导出图像数据");
            return;
        }
        final String safeName = rawName.replaceAll("[^a-zA-Z0-9._-]", "_");
        final String finalName = safeName.toLowerCase(Locale.US).endsWith(".jpg") || safeName.toLowerCase(Locale.US).endsWith(".jpeg")
            ? safeName
            : safeName + ".jpg";

        ioPool.execute(() -> {
            Context ctx = getContext();
            ContentResolver resolver = ctx.getContentResolver();
            Uri insertedUri = null;
            try {
                byte[] jpegBytes = Base64.decode(base64Data, Base64.DEFAULT);
                if (jpegBytes == null || jpegBytes.length == 0) {
                    call.reject("图像解码为空");
                    return;
                }

                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    ContentValues values = new ContentValues();
                    values.put(MediaStore.Images.Media.DISPLAY_NAME, finalName);
                    values.put(MediaStore.Images.Media.MIME_TYPE, "image/jpeg");
                    values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/LuminaFolio");
                    values.put(MediaStore.Images.Media.IS_PENDING, 1);

                    insertedUri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                    if (insertedUri == null) {
                        call.reject("无法创建系统相册媒体条目");
                        return;
                    }
                    try (OutputStream out = resolver.openOutputStream(insertedUri)) {
                        if (out == null) {
                            throw new Exception("无法打开相册输出流");
                        }
                        out.write(jpegBytes);
                        out.flush();
                    }

                    ContentValues publish = new ContentValues();
                    publish.put(MediaStore.Images.Media.IS_PENDING, 0);
                    resolver.update(insertedUri, publish, null, null);

                    JSObject res = new JSObject();
                    res.put("saved", true);
                    res.put("uri", insertedUri.toString());
                    res.put("displayName", finalName);
                    res.put("relativePath", "Pictures/LuminaFolio");
                    call.resolve(res);
                } else {
                    File picturesDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES);
                    File targetDir = new File(picturesDir, "LuminaFolio");
                    if (!targetDir.exists()) {
                        targetDir.mkdirs();
                    }
                    File outFile = new File(targetDir, finalName);
                    try (FileOutputStream fos = new FileOutputStream(outFile)) {
                        fos.write(jpegBytes);
                        fos.flush();
                    }
                    Intent scanIntent = new Intent(Intent.ACTION_MEDIA_SCANNER_SCAN_FILE, Uri.fromFile(outFile));
                    ctx.sendBroadcast(scanIntent);

                    JSObject res = new JSObject();
                    res.put("saved", true);
                    res.put("uri", Uri.fromFile(outFile).toString());
                    res.put("displayName", finalName);
                    res.put("relativePath", "Pictures/LuminaFolio");
                    call.resolve(res);
                }
            } catch (Exception ex) {
                if (insertedUri != null) {
                    try {
                        resolver.delete(insertedUri, null, null);
                    } catch (Exception ignored) {
                        // Ignore cleanup error
                    }
                }
                call.reject("写入系统相册失败: " + ex.getMessage());
            }
        });
    }
}
