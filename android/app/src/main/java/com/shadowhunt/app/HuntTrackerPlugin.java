package com.shadowhunt.app;

import android.Manifest;
import android.content.Context;
import android.content.Intent;
import android.os.Build;

import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

import java.lang.ref.WeakReference;

@CapacitorPlugin(
    name = "HuntTracker",
    permissions = {
        @Permission(
            alias = "location",
            strings = {
                Manifest.permission.ACCESS_FINE_LOCATION,
                Manifest.permission.ACCESS_COARSE_LOCATION
            }
        ),
        @Permission(
            alias = "notifications",
            strings = { Manifest.permission.POST_NOTIFICATIONS }
        )
    }
)
public class HuntTrackerPlugin extends Plugin {
    private static WeakReference<HuntTrackerPlugin> activeInstance = new WeakReference<>(null);
    private static String pendingDeepLinkUrl = null;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    public static void emitDeepLink(String url) {
        pendingDeepLinkUrl = url;
        HuntTrackerPlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject data = new JSObject();
        data.put("url", url);
        instance.notifyListeners("deepLink", data);
    }

    @PluginMethod
    public void getLaunchUrl(PluginCall call) {
        JSObject ret = new JSObject();
        ret.put("url", pendingDeepLinkUrl);
        pendingDeepLinkUrl = null;
        call.resolve(ret);
    }

    public static void emitLocation(double lat, double lng) {
        HuntTrackerPlugin instance = activeInstance.get();
        if (instance == null) return;
        JSObject data = new JSObject();
        data.put("lat", lat);
        data.put("lng", lng);
        instance.notifyListeners("locationUpdate", data);
    }

    @PluginMethod
    public void prepare(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onPrepareLocation");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onPrepareNotifications");
            return;
        }
        call.resolve();
    }

    @PermissionCallback
    private void onPrepareLocation(PluginCall call) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onPrepareNotifications");
            return;
        }
        call.resolve();
    }

    @PermissionCallback
    private void onPrepareNotifications(PluginCall call) {
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            requestPermissionForAlias("location", call, "onLocationPermission");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationPermission");
            return;
        }
        dispatchService(HuntForegroundService.ACTION_START, call);
        call.resolve();
    }

    @PermissionCallback
    private void onLocationPermission(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.reject("Location permission denied");
            return;
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
            && getPermissionState("notifications") != PermissionState.GRANTED) {
            requestPermissionForAlias("notifications", call, "onNotificationPermission");
            return;
        }
        dispatchService(HuntForegroundService.ACTION_START, call);
        call.resolve();
    }

    @PermissionCallback
    private void onNotificationPermission(PluginCall call) {
        dispatchService(HuntForegroundService.ACTION_START, call);
        call.resolve();
    }

    @PluginMethod
    public void update(PluginCall call) {
        if (getPermissionState("location") != PermissionState.GRANTED) {
            call.resolve();
            return;
        }
        dispatchService(HuntForegroundService.ACTION_UPDATE, call);
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, HuntForegroundService.class);
        intent.setAction(HuntForegroundService.ACTION_STOP);
        ctx.startService(intent);
        call.resolve();
    }

    private void dispatchService(String action, PluginCall call) {
        Context ctx = getContext();
        Intent intent = new Intent(ctx, HuntForegroundService.class);
        intent.setAction(action);
        intent.putExtra(HuntForegroundService.EXTRA_TITLE, call.getString("title", "ShadowHunt"));
        intent.putExtra(HuntForegroundService.EXTRA_SUBTITLE, call.getString("subtitle", "Live Hunt"));
        Double target = call.getDouble("targetEpochMs", 0.0);
        intent.putExtra(HuntForegroundService.EXTRA_TARGET_MS, target != null ? target.longValue() : 0L);
        Boolean countdown = call.getBoolean("isCountdown", true);
        intent.putExtra(HuntForegroundService.EXTRA_COUNTDOWN, countdown != null ? countdown : true);
        ContextCompat.startForegroundService(ctx, intent);
    }
}
