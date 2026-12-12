package io.github.cdysunny.nexttodo;

import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.*;
import java.security.MessageDigest;
import java.util.Arrays;

@CapacitorPlugin(name = "AppUpdates")
public class AppUpdates extends Plugin {
    private DownloadManager manager;
    private SharedPreferences job;
    private File apk;

    @Override public void load() {
        manager = (DownloadManager) getContext().getSystemService(Context.DOWNLOAD_SERVICE);
        job = getContext().getSharedPreferences("android-update", Context.MODE_PRIVATE);
        apk = new File(getContext().getCacheDir(), "next-todo-update.apk");
    }

    private PackageInfo current() throws PackageManager.NameNotFoundException {
        return getContext().getPackageManager().getPackageInfo(getContext().getPackageName(), PackageManager.GET_SIGNATURES);
    }

    private void clear() {
        long id = job.getLong("id", -1);
        if (id > 0) manager.remove(id);
        job.edit().clear().apply();
        apk.delete();
    }

    @PluginMethod public void info(PluginCall call) {
        try {
            String version = current().versionName;
            if (!version.equals(job.getString("from", version))) clear();
            call.resolve(new JSObject().put("version", version).put("active", job.contains("id")));
        } catch (Exception e) { call.reject("无法读取应用版本"); }
    }

    @PluginMethod public void download(PluginCall call) {
        String tag = call.getString("tag", ""), sha = call.getString("sha", "");
        int size = call.getInt("size", 0);
        if (!tag.matches("v[0-9]{1,5}\\.[0-9]{1,5}(\\.[0-9]{1,5})?") ||
            !sha.matches("[a-f0-9]{64}") || size <= 0 || size > 104857600) {
            call.reject("无效的版本信息"); return;
        }
        String name = "next-todo-android-" + tag + ".apk";
        String base = call.getBoolean("mirror", false)
            ? "https://ijbrdkgfhqiodktqcqxo.supabase.co/storage/v1/object/public/android-updates/"
            : "https://github.com/cdysunny/next-todo/releases/download/" + tag + "/";
        try {
            clear();
            String from = current().versionName;
            DownloadManager.Request request = new DownloadManager.Request(Uri.parse(base + name))
                .setTitle("待办与课表 " + tag)
                .setMimeType("application/vnd.android.package-archive")
                .setDestinationInExternalFilesDir(getContext(), "updates", System.currentTimeMillis() + ".apk");
            long id = manager.enqueue(request);
            job.edit().putLong("id", id).putString("sha", sha).putInt("size", size)
                .putString("version", tag.substring(1)).putString("from", from).apply();
            call.resolve();
        } catch (Exception e) { call.reject("无法启动系统下载，请检查存储空间和下载管理器。"); }
    }

    @PluginMethod public void cancel(PluginCall call) {
        try { clear(); call.resolve(); }
        catch (Exception e) { call.reject("未能取消下载"); }
    }

    // Never give the installer an externally writable path. Check the private copy first.
    private void verify(long id) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        int count = 0, size = job.getInt("size", 0);
        try (InputStream input = new android.os.ParcelFileDescriptor.AutoCloseInputStream(manager.openDownloadedFile(id));
             OutputStream output = new FileOutputStream(apk)) {
            byte[] buf = new byte[65536];
            int n;
            while ((n = input.read(buf)) != -1) {
                count += n;
                if (count > size) throw new IOException();
                digest.update(buf, 0, n);
                output.write(buf, 0, n);
            }
        }
        StringBuilder hash = new StringBuilder();
        for (byte b : digest.digest()) hash.append(String.format("%02x", b & 255));
        if (size != count || !hash.toString().equals(job.getString("sha", ""))) throw new IOException();
        PackageInfo existing = current();
        PackageInfo next = getContext().getPackageManager().getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNATURES);
        if (next == null || !existing.packageName.equals(next.packageName)
            || !job.getString("version", "").equals(next.versionName)
            || next.versionCode <= existing.versionCode || existing.signatures == null
            || existing.signatures.length == 0 || !Arrays.equals(existing.signatures, next.signatures)) {
            throw new SecurityException();
        }
    }

    @PluginMethod public void status(PluginCall call) {
        long id = job.getLong("id", -1);
        if (id < 0) { call.resolve(new JSObject().put("state", "idle")); return; }
        try (Cursor c = manager.query(new DownloadManager.Query().setFilterById(id))) {
            if (c == null || !c.moveToFirst()) throw new IOException();
            int status = c.getInt(c.getColumnIndexOrThrow(DownloadManager.COLUMN_STATUS));
            long bytes = c.getLong(c.getColumnIndexOrThrow(DownloadManager.COLUMN_BYTES_DOWNLOADED_SO_FAR));
            if (status == DownloadManager.STATUS_FAILED || bytes > job.getInt("size", 0)) throw new IOException();
            String state = status == DownloadManager.STATUS_SUCCESSFUL ? "ready" :
                status == DownloadManager.STATUS_PAUSED ? "paused" : "downloading";
            call.resolve(new JSObject().put("state", state).put("bytes", bytes)
                .put("size", job.getInt("size", 0)).put("version", job.getString("version", "")));
        } catch (Exception e) { call.reject("下载失败，请重试或更换下载渠道。"); }
    }

    @PluginMethod public void install(PluginCall call) {
        try {
            verify(job.getLong("id", -1));
        } catch (Exception e) {
            apk.delete();
            call.reject("安装包校验失败，请重新下载。", "INVALID_APK"); return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Context context = getContext();
                boolean permission = Build.VERSION.SDK_INT >= 26 && !context.getPackageManager().canRequestPackageInstalls();
                Intent intent;
                if (permission) {
                    intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES, Uri.parse("package:" + context.getPackageName()));
                } else {
                    Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", apk);
                    intent = new Intent(Intent.ACTION_VIEW).setDataAndType(uri, "application/vnd.android.package-archive")
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                }
                getActivity().startActivity(intent);
                call.resolve(new JSObject().put("permission", permission));
            } catch (Exception e) { call.reject("无法打开安装程序，请检查系统安装权限。"); }
        });
    }
}
