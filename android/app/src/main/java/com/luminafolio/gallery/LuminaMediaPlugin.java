package com.luminafolio.gallery;

import android.Manifest;
import android.app.Activity;
import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.util.Size;
import android.view.Window;
import androidx.activity.result.ActivityResult;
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
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.LinkedHashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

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
    private final ExecutorService ioPool = Executors.newFixedThreadPool(2);

    private JSObject buildPermStatus() {
        Context ctx = getContext();
        boolean hasFullImages;
        boolean hasSelectedOnly = false;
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

        JSObject ret = new JSObject();
        ret.put("photos", hasFullImages ? "all" : (hasSelectedOnly ? "limited" : "denied"));
        ret.put("mediaLocation", hasMediaLoc);
        ret.put("camera", hasCamera);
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
        if ("camera".equals(scope)) {
            requestPermissionForAlias("camera", call, "onPermResult");
        } else if ("photos".equals(scope)) {
            String alias = Build.VERSION.SDK_INT >= 33 ? "photos" : "photosLegacy";
            requestPermissionForAlias(alias, call, "onPermResult");
        } else {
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
        int limit = Math.max(1, Math.min(200, call.getInt("limit", 72)));
        int offset = Math.max(0, call.getInt("offset", 0));
        String bucketFilter = call.getString("bucketName", "");

        ioPool.execute(() -> {
            try {
                Context ctx = getContext();
                ContentResolver resolver = ctx.getContentResolver();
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
                        int scanned = 0;
                        while (bucketCursor.moveToNext() && scanned < 800) {
                            scanned++;
                            if (bCol >= 0) {
                                String bName = bucketCursor.getString(bCol);
                                if (bName != null && !bName.trim().isEmpty()) {
                                    bucketSet.add(bName.trim());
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
                                Uri itemUri = ContentUris.withAppendedId(
                                    MediaStore.Images.Media.EXTERNAL_CONTENT_URI,
                                    id
                                );
                                JSObject obj = new JSObject();
                                obj.put("id", String.valueOf(id));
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

                                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                                    try {
                                        Bitmap bmp = resolver.loadThumbnail(itemUri, new Size(220, 220), null);
                                        ByteArrayOutputStream bos = new ByteArrayOutputStream();
                                        bmp.compress(Bitmap.CompressFormat.JPEG, 74, bos);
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
                call.resolve(res);
            } catch (Exception ex) {
                call.reject("listDevicePhotos failed: " + ex.getMessage());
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

    private void launchCameraCapture(PluginCall call) {
        try {
            Context ctx = getContext();
            String rawId = call.getString("photoId", "photo_" + System.currentTimeMillis());
            String safeId = rawId.replaceAll("[^a-zA-Z0-9_-]", "");
            if (safeId.isEmpty()) safeId = "photo_" + System.currentTimeMillis();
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
            call.getData().put("_targetPhotoId", safeId);
            startActivityForResult(call, intent, "onCameraActivityResult");
        } catch (Exception ex) {
            call.reject("无法启动系统相机: " + ex.getMessage());
        }
    }

    @ActivityCallback
    private void onCameraActivityResult(PluginCall call, ActivityResult result) {
        if (call == null) return;
        String relPath = call.getString("_targetRelPath", "");
        String photoId = call.getString("_targetPhotoId", "");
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
            res.put("photoId", photoId);
            res.put("originalPath", relPath);
            res.put("fileName", "OPPO_CAM_" + System.currentTimeMillis() + ".jpg");
            res.put("mimeType", "image/jpeg");
            res.put("byteSize", outFile.length());
            call.resolve(res);
        } else {
            if (outFile.exists()) {
                // Clean up zero-byte placeholder if user cancelled camera
                outFile.delete();
            }
            JSObject res = new JSObject();
            res.put("cancelled", true);
            call.resolve(res);
        }
    }
}
