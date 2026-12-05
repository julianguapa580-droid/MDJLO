package pe.gob.muni.jlo.asistemuni;

import android.Manifest;
import android.annotation.SuppressLint;
import android.app.Activity;
import android.app.AlertDialog;
import android.app.DownloadManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.PorterDuff;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintManager;
import android.text.InputType;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.HapticFeedbackConstants;
import android.view.View;
import android.view.ViewGroup;
import android.webkit.CookieManager;
import android.webkit.DownloadListener;
import android.webkit.GeolocationPermissions;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.URLUtil;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceError;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ProgressBar;
import android.widget.TextView;
import android.widget.Toast;

import org.json.JSONObject;

import java.util.HashMap;
import java.util.Map;

public class MainActivity extends Activity {

  private static final String PREFS = "asistemuni";
  private static final String KEY_SERVER = "server_url";
  private static final String KEY_SAVED_EMAIL = "saved_email";
  private static final String KEY_SAVED_PASS = "saved_pass";
  private static final String DEFAULT_SERVER = "http://10.42.26.196:3000";
  private static final String APP_USER_AGENT = "AsisteMuniApp/1.0";
  private static final int REQ_LOCATION = 1001;
  private static final int REQ_FILE = 1002;

  private WebView webView;
  private View loadingOverlay;
  private SharedPreferences prefs;
  private ValueCallback<Uri[]> fileCallback;
  private final Map<String, Boolean> pendingLocations = new HashMap<>();
  private long lastBackPressedAt = 0L;

  @SuppressLint("SetJavaScriptEnabled")
  @Override
  protected void onCreate(Bundle savedInstanceState) {
    super.onCreate(savedInstanceState);
    prefs = getSharedPreferences(PREFS, MODE_PRIVATE);

    FrameLayout root = new FrameLayout(this);
    root.setBackgroundColor(Color.parseColor("#092e27"));

    webView = new WebView(this);
    root.addView(
        webView,
        new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    loadingOverlay = createLoadingOverlay();
    root.addView(
        loadingOverlay,
        new FrameLayout.LayoutParams(
            ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT));

    setContentView(root);

    configureWebView();
    requestPermissionsIfNeeded();
    loadApp();
  }

  private View createLoadingOverlay() {
    float density = getResources().getDisplayMetrics().density;
    LinearLayout box = new LinearLayout(this);
    box.setOrientation(LinearLayout.VERTICAL);
    box.setGravity(Gravity.CENTER);
    box.setBackgroundColor(Color.parseColor("#092e27"));
    int pad = Math.round(32 * density);
    box.setPadding(pad, pad, pad, pad);

    ImageView logo = new ImageView(this);
    logo.setImageResource(R.mipmap.ic_launcher_round);
    int logoSize = Math.round(84 * density);
    LinearLayout.LayoutParams logoParams = new LinearLayout.LayoutParams(logoSize, logoSize);
    logoParams.bottomMargin = Math.round(18 * density);
    box.addView(logo, logoParams);

    TextView title = new TextView(this);
    title.setText("AsisteMuni");
    title.setTextColor(Color.WHITE);
    title.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22);
    title.setTypeface(null, android.graphics.Typeface.BOLD);
    title.setGravity(Gravity.CENTER);
    box.addView(title);

    TextView subtitle = new TextView(this);
    subtitle.setText("Control de asistencia");
    subtitle.setTextColor(Color.parseColor("#b7d2ca"));
    subtitle.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13);
    subtitle.setGravity(Gravity.CENTER);
    LinearLayout.LayoutParams subParams =
        new LinearLayout.LayoutParams(
            ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
    subParams.topMargin = Math.round(4 * density);
    subParams.bottomMargin = Math.round(24 * density);
    box.addView(subtitle, subParams);

    ProgressBar spinner = new ProgressBar(this);
    spinner.setIndeterminate(true);
    if (spinner.getIndeterminateDrawable() != null) {
      spinner.getIndeterminateDrawable().setColorFilter(
          Color.parseColor("#d9a521"), PorterDuff.Mode.SRC_IN);
    }
    int spinnerSize = Math.round(32 * density);
    box.addView(spinner, new LinearLayout.LayoutParams(spinnerSize, spinnerSize));

    return box;
  }

  private void showLoadingOverlay() {
    if (loadingOverlay == null) return;
    loadingOverlay.animate().cancel();
    loadingOverlay.setAlpha(1f);
    loadingOverlay.setVisibility(View.VISIBLE);
  }

  private void hideLoadingOverlay() {
    if (loadingOverlay == null || loadingOverlay.getVisibility() != View.VISIBLE) return;
    loadingOverlay
        .animate()
        .alpha(0f)
        .setDuration(140)
        .withEndAction(() -> loadingOverlay.setVisibility(View.GONE))
        .start();
  }

  private String serverUrl() {
    String value = prefs.getString(KEY_SERVER, DEFAULT_SERVER);
    if (value == null || value.trim().isEmpty()) value = DEFAULT_SERVER;
    value = value.trim();
    while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
    String lower = value.toLowerCase();
    if (lower.equals("https://mdjlo-8uev.onrender.com")
        || lower.equals("https://mdjlo.onrender.com")
        || lower.equals("https://mdjlo-jiz1.onrender.com")
        || lower.equals("https://winter-fotos-argument-reception.trycloudflare.com")) {
      value = DEFAULT_SERVER;
      prefs.edit().putString(KEY_SERVER, value).apply();
    }
    return value;
  }

  private void loadApp() {
    showLoadingOverlay();
    webView.loadUrl(serverUrl() + "/app.html");
  }

  @SuppressLint("SetJavaScriptEnabled")
  private void configureWebView() {
    WebSettings settings = webView.getSettings();
    settings.setJavaScriptEnabled(true);
    settings.setDomStorageEnabled(true);
    settings.setDatabaseEnabled(true);
    settings.setGeolocationEnabled(true);
    settings.setAllowFileAccess(false);
    settings.setAllowContentAccess(true);
    settings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);
    settings.setUserAgentString(settings.getUserAgentString() + " " + APP_USER_AGENT);
    settings.setSupportZoom(false);
    settings.setBuiltInZoomControls(false);
    settings.setDisplayZoomControls(false);
    settings.setMediaPlaybackRequiresUserGesture(true);
    settings.setJavaScriptCanOpenWindowsAutomatically(false);
    settings.setCacheMode(WebSettings.LOAD_DEFAULT);

    CookieManager.getInstance().setAcceptCookie(true);
    CookieManager.getInstance().setAcceptThirdPartyCookies(webView, true);

    webView.setOverScrollMode(View.OVER_SCROLL_NEVER);
    webView.setVerticalScrollBarEnabled(false);
    webView.setHorizontalScrollBarEnabled(false);
    webView.setHapticFeedbackEnabled(true);
    webView.setLongClickable(false);
    webView.setOnLongClickListener(v -> true);

    webView.addJavascriptInterface(new NativeBridge(), "Android");
    webView.setWebViewClient(new AppWebViewClient());
    webView.setWebChromeClient(new AppChromeClient());
    webView.setDownloadListener(new AppDownloadListener());
  }

  private void requestPermissionsIfNeeded() {
    if (Build.VERSION.SDK_INT < 23) return;
    java.util.ArrayList<String> needed = new java.util.ArrayList<>();
    if (checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
        != PackageManager.PERMISSION_GRANTED) {
      needed.add(Manifest.permission.ACCESS_FINE_LOCATION);
      needed.add(Manifest.permission.ACCESS_COARSE_LOCATION);
    }
    if (Build.VERSION.SDK_INT <= 28
        && checkSelfPermission(Manifest.permission.WRITE_EXTERNAL_STORAGE)
            != PackageManager.PERMISSION_GRANTED) {
      needed.add(Manifest.permission.WRITE_EXTERNAL_STORAGE);
    }
    if (!needed.isEmpty()) {
      requestPermissions(needed.toArray(new String[0]), REQ_LOCATION);
    }
  }

  @Override
  public void onRequestPermissionsResult(
      int requestCode, String[] permissions, int[] grantResults) {
    super.onRequestPermissionsResult(requestCode, permissions, grantResults);
    if (requestCode != REQ_LOCATION) return;
    boolean locationGranted = false;
    for (int i = 0; i < permissions.length; i++) {
      if (Manifest.permission.ACCESS_FINE_LOCATION.equals(permissions[i])
          && grantResults[i] == PackageManager.PERMISSION_GRANTED) {
        locationGranted = true;
      }
    }
    if (!locationGranted) {
      Toast.makeText(
              this,
              "Activa el permiso de ubicación para poder marcar asistencia.",
              Toast.LENGTH_LONG)
          .show();
    }
  }

  private void showServerDialog(boolean firstRun) {
    final EditText input = new EditText(this);
    input.setInputType(InputType.TYPE_CLASS_TEXT | InputType.TYPE_TEXT_VARIATION_URI);
    input.setSingleLine(true);
    input.setHint(getString(R.string.server_hint));
    input.setText(firstRun ? DEFAULT_SERVER : serverUrl());
    input.setSelection(input.getText().length());
    int pad = Math.round(20 * getResources().getDisplayMetrics().density);
    input.setPadding(pad, pad, pad, pad);

    AlertDialog.Builder builder =
        new AlertDialog.Builder(this)
            .setTitle(R.string.server_title)
            .setMessage(R.string.server_message)
            .setView(input)
            .setPositiveButton(R.string.server_save, null)
            .setNegativeButton(
                R.string.server_cancel,
                (ignored, which) -> {
                  if (firstRun) loadApp();
                });

    final AlertDialog dialog = builder.create();
    dialog.setOnShowListener(
        ignored -> {
          Button positive = dialog.getButton(AlertDialog.BUTTON_POSITIVE);
          positive.setOnClickListener(
              view -> {
                String value = input.getText().toString().trim();
                if (!value.startsWith("http://") && !value.startsWith("https://")) {
                  value = "http://" + value;
                }
                while (value.endsWith("/")) value = value.substring(0, value.length() - 1);
                Uri uri = Uri.parse(value);
                if (uri.getHost() == null || uri.getHost().isEmpty()) {
                  Toast.makeText(this, R.string.server_invalid, Toast.LENGTH_LONG).show();
                  return;
                }
                prefs.edit().putString(KEY_SERVER, value).apply();
                webView.clearCache(true);
                dialog.dismiss();
                loadApp();
              });
        });

    dialog.setOnCancelListener(
        ignored -> {
          if (firstRun) loadApp();
        });
    dialog.show();
  }

  @Override
  public void onBackPressed() {
    if (webView != null && webView.canGoBack()) {
      webView.goBack();
      return;
    }
    long now = System.currentTimeMillis();
    if (now - lastBackPressedAt < 2000) {
      super.onBackPressed();
      return;
    }
    lastBackPressedAt = now;
    Toast.makeText(this, "Presiona atrás otra vez para salir", Toast.LENGTH_SHORT).show();
  }

  @Override
  protected void onPause() {
    if (webView != null) webView.onPause();
    super.onPause();
  }

  @Override
  protected void onResume() {
    super.onResume();
    if (webView != null) webView.onResume();
  }

  @Override
  protected void onDestroy() {
    if (webView != null) {
      webView.loadUrl("about:blank");
      webView.destroy();
      webView = null;
    }
    super.onDestroy();
  }

  private boolean isServerHost(Uri uri) {
    try {
      Uri server = Uri.parse(serverUrl());
      String host = uri.getHost();
      String serverHost = server.getHost();
      if (host == null || serverHost == null) return false;
      if (!host.equalsIgnoreCase(serverHost)) return false;
      int port = uri.getPort() == -1 ? (("https".equals(uri.getScheme())) ? 443 : 80) : uri.getPort();
      int serverPort =
          server.getPort() == -1
              ? (("https".equals(server.getScheme())) ? 443 : 80)
              : server.getPort();
      return port == serverPort;
    } catch (Exception error) {
      return false;
    }
  }

  private void openExternalUrl(String url) {
    try {
      Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
      startActivity(intent);
    } catch (Exception error) {
      Toast.makeText(this, "No se pudo abrir el enlace.", Toast.LENGTH_SHORT).show();
    }
  }

  private void showErrorPage(String detail) {
    hideLoadingOverlay();
    String safe = TextUtils.htmlEncode(detail == null ? "" : detail);
    String html =
        "<!doctype html><html lang=\"es\"><head><meta charset=\"utf-8\">"
            + "<meta name=\"viewport\" content=\"width=device-width, initial-scale=1\">"
            + "<style>"
            + "*{-webkit-tap-highlight-color:transparent;user-select:none}"
            + "body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;"
            + "background:#f4f6f4;color:#102a25;font-family:system-ui,-apple-system,'Segoe UI',Arial,sans-serif;padding:24px}"
            + "main{max-width:380px;width:100%;text-align:center;background:#fff;padding:28px 22px;border-radius:20px;box-shadow:0 8px 24px rgba(10,36,30,.08)}"
            + "h1{font-size:21px;margin:0 0 8px}"
            + "p{color:#5c6f69;line-height:1.55;font-size:14px;margin:0 0 18px}"
            + "button{display:block;width:100%;margin-top:10px;border:0;border-radius:14px;padding:14px 18px;"
            + "font:600 15px system-ui;background:#0c5c4a;color:#fff}"
            + "button.secondary{background:#eef2ef;color:#102a25}"
            + ".detail{font-size:11px;color:#8a948f;word-break:break-word;margin:16px 0 0}"
            + "</style></head><body><main>"
            + "<h1>Sin conexión</h1>"
            + "<p>No pudimos conectar con el servidor de AsisteMuni. Verifica tu internet e inténtalo de nuevo.</p>"
            + "<button onclick=\"Android.reload()\">Reintentar</button>"
            + "<button class=\"secondary\" onclick=\"Android.openSettings()\">Configurar servidor</button>"
            + "<p class=\"detail\">"
            + safe
            + "</p></main></body></html>";
    webView.loadDataWithBaseURL(serverUrl(), html, "text/html", "utf-8", null);
  }

  /* ------------------------------------------------------------------ ubicación */

  @SuppressLint("MissingPermission")
  private void requestNativeLocation(String id) {
    if (Build.VERSION.SDK_INT >= 23
        && checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)
            != PackageManager.PERMISSION_GRANTED) {
      sendLocationError(id, "denied", "Activa el permiso de ubicación para este celular.");
      return;
    }

    LocationManager manager = (LocationManager) getSystemService(Context.LOCATION_SERVICE);
    if (manager == null) {
      sendLocationError(id, "unavailable", "Este dispositivo no tiene servicio de ubicación.");
      return;
    }

    boolean gpsEnabled = false;
    boolean networkEnabled = false;
    try {
      gpsEnabled = manager.isProviderEnabled(LocationManager.GPS_PROVIDER);
      networkEnabled = manager.isProviderEnabled(LocationManager.NETWORK_PROVIDER);
    } catch (Exception ignored) {
      /* noop */
    }
    if (!gpsEnabled && !networkEnabled) {
      sendLocationError(id, "unavailable", "Activa el GPS del celular e inténtalo de nuevo.");
      return;
    }

    final boolean hasGps = gpsEnabled;
    final boolean[] finished = {false};
    final Location[] fallbackLocation = {null};
    final Handler handler = new Handler(Looper.getMainLooper());
    final LocationListener[] holder = new LocationListener[1];

    final Runnable finishWithFallback =
        () -> {
          if (finished[0] || fallbackLocation[0] == null) return;
          finished[0] = true;
          handler.removeCallbacksAndMessages(null);
          try {
            if (holder[0] != null) manager.removeUpdates(holder[0]);
          } catch (Exception ignored) {
            /* noop */
          }
          sendLocationSuccess(id, fallbackLocation[0]);
        };

    final LocationListener listener =
        new LocationListener() {
          @Override
          public void onLocationChanged(Location location) {
            if (finished[0] || location == null) return;
            boolean isGps = LocationManager.GPS_PROVIDER.equals(location.getProvider());
            if (isGps || !hasGps) {
              finished[0] = true;
              handler.removeCallbacksAndMessages(null);
              try {
                manager.removeUpdates(this);
              } catch (Exception ignored) {
                /* noop */
              }
              sendLocationSuccess(id, location);
              return;
            }
            if (fallbackLocation[0] == null) {
              fallbackLocation[0] = location;
              handler.postDelayed(finishWithFallback, 3500);
            } else {
              fallbackLocation[0] = location;
            }
          }

          @Override
          public void onStatusChanged(String provider, int status, Bundle extras) {
            /* noop */
          }

          @Override
          public void onProviderEnabled(String provider) {
            /* noop */
          }

          @Override
          public void onProviderDisabled(String provider) {
            /* noop */
          }
        };
    holder[0] = listener;

    boolean started = false;
    if (Build.VERSION.SDK_INT >= 31) {
      try {
        if (manager.isProviderEnabled(LocationManager.FUSED_PROVIDER)) {
          manager.requestLocationUpdates(
              LocationManager.FUSED_PROVIDER, 0, 0, listener, Looper.getMainLooper());
          started = true;
        }
      } catch (Exception ignored) {
        /* noop */
      }
    }
    if (gpsEnabled) {
      try {
        manager.requestLocationUpdates(
            LocationManager.GPS_PROVIDER, 0, 0, listener, Looper.getMainLooper());
        started = true;
      } catch (Exception ignored) {
        /* noop */
      }
    }
    if (networkEnabled) {
      try {
        manager.requestLocationUpdates(
            LocationManager.NETWORK_PROVIDER, 0, 0, listener, Looper.getMainLooper());
        started = true;
      } catch (Exception ignored) {
        /* noop */
      }
    }

    if (!started) {
      sendLocationError(id, "unavailable", "No se pudo iniciar el GPS del celular.");
      return;
    }

    handler.postDelayed(
        () -> {
          if (finished[0]) return;
          finished[0] = true;
          handler.removeCallbacksAndMessages(null);
          try {
            manager.removeUpdates(listener);
          } catch (Exception ignored) {
            /* noop */
          }
          if (fallbackLocation[0] != null) {
            sendLocationSuccess(id, fallbackLocation[0]);
          } else {
            sendLocationError(
                id, "timeout", "No se pudo obtener la ubicación. Activa el GPS e inténtalo otra vez.");
          }
        },
        12000);
  }

  private void sendLocationSuccess(String id, Location location) {
    try {
      JSONObject payload = new JSONObject();
      payload.put("ok", true);
      payload.put("lat", location.getLatitude());
      payload.put("lng", location.getLongitude());
      payload.put("accuracy", location.hasAccuracy() ? location.getAccuracy() : 0);
      evaluateLocation(id, payload);
    } catch (Exception error) {
      sendLocationError(id, "unavailable", "No se pudo leer la ubicación.");
    }
  }

  private void sendLocationError(String id, String code, String message) {
    try {
      JSONObject payload = new JSONObject();
      payload.put("ok", false);
      payload.put("code", code);
      payload.put("message", message);
      evaluateLocation(id, payload);
    } catch (Exception ignored) {
      /* noop */
    }
  }

  private void evaluateLocation(String id, JSONObject payload) {
    String script =
        "window.__asisteLocationResolve && window.__asisteLocationResolve("
            + JSONObject.quote(id)
            + ","
            + payload.toString()
            + ");";
    runOnUiThread(() -> webView.evaluateJavascript(script, null));
  }

  /* ------------------------------------------------------------------ descargas */

  private void enqueueDownload(String path, String filename) {
    String url = path;
    if (url.startsWith("/")) url = serverUrl() + url;
    Uri uri = Uri.parse(url);
    if (!isServerHost(uri)) {
      Toast.makeText(this, "Descarga no permitida.", Toast.LENGTH_SHORT).show();
      return;
    }

    String safeName = filename == null || filename.trim().isEmpty() ? "asistemuni" : filename.trim();
    try {
      DownloadManager.Request request = new DownloadManager.Request(uri);
      String cookies = CookieManager.getInstance().getCookie(url);
      if (cookies != null) request.addRequestHeader("Cookie", cookies);
      request.addRequestHeader("User-Agent", webView.getSettings().getUserAgentString());
      request.setTitle(safeName);
      request.setDescription("Descarga de AsisteMuni");
      request.setNotificationVisibility(
          DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
      request.setAllowedOverMetered(true);
      request.setAllowedOverRoaming(false);
      request.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);

      DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
      manager.enqueue(request);
      Toast.makeText(this, "Descargando " + safeName, Toast.LENGTH_SHORT).show();
    } catch (Exception publicError) {
      try {
        DownloadManager.Request request = new DownloadManager.Request(uri);
        String cookies = CookieManager.getInstance().getCookie(url);
        if (cookies != null) request.addRequestHeader("Cookie", cookies);
        request.addRequestHeader("User-Agent", webView.getSettings().getUserAgentString());
        request.setTitle(safeName);
        request.setNotificationVisibility(
            DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
        request.setDestinationInExternalFilesDir(
            this, Environment.DIRECTORY_DOWNLOADS, safeName);
        DownloadManager manager = (DownloadManager) getSystemService(Context.DOWNLOAD_SERVICE);
        manager.enqueue(request);
        Toast.makeText(this, "Descargando " + safeName, Toast.LENGTH_SHORT).show();
      } catch (Exception error) {
        Toast.makeText(this, "No se pudo descargar el archivo.", Toast.LENGTH_LONG).show();
      }
    }
  }

  private void printCurrentPage() {
    try {
      PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
      String jobName = "AsisteMuni - Constancia";
      PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(jobName);
      printManager.print(jobName, adapter, new PrintAttributes.Builder().build());
    } catch (Exception error) {
      Toast.makeText(this, "No se pudo abrir la impresión.", Toast.LENGTH_LONG).show();
    }
  }

  /* ------------------------------------------------------------------ puente JS */

  private class NativeBridge {
    @JavascriptInterface
    public boolean isNativeApp() {
      return true;
    }

    @JavascriptInterface
    public String getServerUrl() {
      return serverUrl();
    }

    @JavascriptInterface
    public void openSettings() {
      runOnUiThread(() -> showServerDialog(false));
    }

    @JavascriptInterface
    public void reload() {
      runOnUiThread(() -> webView.reload());
    }

    @JavascriptInterface
    public void openExternal(String url) {
      runOnUiThread(() -> openExternalUrl(url));
    }

    @JavascriptInterface
    public void toast(String message) {
      runOnUiThread(
          () -> Toast.makeText(MainActivity.this, message, Toast.LENGTH_SHORT).show());
    }

    @JavascriptInterface
    public void requestLocation(String id) {
      runOnUiThread(() -> requestNativeLocation(id));
    }

    @JavascriptInterface
    public void downloadFile(String path, String filename) {
      runOnUiThread(() -> enqueueDownload(path, filename));
    }

    @JavascriptInterface
    public void printPage() {
      runOnUiThread(() -> printCurrentPage());
    }

    @JavascriptInterface
    public void haptic() {
      runOnUiThread(
          () -> {
            if (webView != null) {
              webView.performHapticFeedback(HapticFeedbackConstants.KEYBOARD_TAP);
            }
          });
    }

    @JavascriptInterface
    public void saveCredentials(String email, String password) {
      if (email == null || password == null) return;
      prefs.edit().putString(KEY_SAVED_EMAIL, email).putString(KEY_SAVED_PASS, password).apply();
    }

    @JavascriptInterface
    public void clearCredentials() {
      prefs.edit().remove(KEY_SAVED_EMAIL).remove(KEY_SAVED_PASS).apply();
    }

    @JavascriptInterface
    public String getSavedCredentials() {
      String email = prefs.getString(KEY_SAVED_EMAIL, "");
      String pass = prefs.getString(KEY_SAVED_PASS, "");
      if (email.isEmpty() || pass.isEmpty()) return "";
      try {
        JSONObject obj = new JSONObject();
        obj.put("email", email);
        obj.put("password", pass);
        return obj.toString();
      } catch (Exception ignored) {
        return "";
      }
    }
  }

  private void injectRememberCredentialsHelper(WebView view) {
    if (view == null) return;
    String js =
        "(function(){"
            + "if(window.__asisteRememberInit)return;window.__asisteRememberInit=true;"
            + "function setup(){"
            + "var form=document.getElementById('login-form');"
            + "if(!form||form.dataset.nativeRememberBound)return;"
            + "form.dataset.nativeRememberBound='1';"
            + "var emailEl=document.getElementById('login-email');"
            + "var passEl=document.getElementById('login-password');"
            + "var submitEl=document.getElementById('login-submit');"
            + "if(!emailEl||!passEl||!submitEl)return;"
            + "var box=document.getElementById('login-remember');"
            + "if(!box){"
            + "var label=document.createElement('label');"
            + "label.style.cssText='display:inline-flex;align-items:center;gap:9px;font-size:13px;font-weight:600;color:inherit;opacity:.9;cursor:pointer;margin:4px 0 6px;user-select:none';"
            + "box=document.createElement('input');"
            + "box.type='checkbox';box.id='login-remember';box.name='remember';"
            + "box.style.cssText='width:18px;height:18px;accent-color:#138a72;margin:0';"
            + "var span=document.createElement('span');span.textContent='Recordar correo y contrase\\u00f1a';"
            + "label.appendChild(box);label.appendChild(span);"
            + "submitEl.parentNode.insertBefore(label,submitEl);"
            + "}"
            + "try{"
            + "var raw=window.Android&&Android.getSavedCredentials?Android.getSavedCredentials():'';"
            + "if(raw){var d=JSON.parse(raw);if(d&&d.email&&d.password){"
            + "if(!emailEl.value)emailEl.value=d.email;"
            + "if(!passEl.value)passEl.value=d.password;"
            + "box.checked=true;"
            + "}}"
            + "}catch(e){}"
            + "box.addEventListener('change',function(){if(!box.checked&&window.Android&&Android.clearCredentials){Android.clearCredentials();}});"
            + "form.addEventListener('submit',function(){"
            + "if(!window.Android)return;"
            + "if(box.checked&&emailEl.value&&passEl.value){Android.saveCredentials(emailEl.value.trim(),passEl.value);}"
            + "else if(Android.clearCredentials){Android.clearCredentials();}"
            + "},true);"
            + "}"
            + "setup();"
            + "new MutationObserver(setup).observe(document.documentElement,{childList:true,subtree:true});"
            + "})();";
    String geoJs =
        "(function(){"
            + "if(!navigator.geolocation||!window.Android||!Android.requestLocation||window.__asisteGeoPatched)return;"
            + "window.__asisteGeoPatched=true;"
            + "var pending=window.__asisteGeoPending=window.__asisteGeoPending||{};"
            + "var origResolve=window.__asisteLocationResolve;"
            + "window.__asisteLocationResolve=function(id,payload){"
            + "if(typeof origResolve==='function')origResolve(id,payload);"
            + "var cb=pending[id];if(!cb)return;delete pending[id];"
            + "if(payload&&payload.ok){"
            + "cb.ok({coords:{latitude:Number(payload.lat),longitude:Number(payload.lng),"
            + "accuracy:Number(payload.accuracy||0),altitude:null,altitudeAccuracy:null,heading:null,speed:null},"
            + "timestamp:Date.now()});"
            + "}else if(cb.err){"
            + "var code=payload&&payload.code==='denied'?1:(payload&&payload.code==='timeout'?3:2);"
            + "cb.err({code:code,message:(payload&&payload.message)||'No se pudo obtener la ubicacion.'});"
            + "}"
            + "};"
            + "navigator.geolocation.getCurrentPosition=function(success,error){"
            + "var id='geo_'+Date.now()+'_'+Math.random().toString(36).slice(2,8);"
            + "pending[id]={ok:success,err:error};"
            + "Android.requestLocation(id);"
            + "};"
            + "})();";
    view.evaluateJavascript(geoJs, null);
    view.evaluateJavascript(js, null);
  }

  /* ------------------------------------------------------------------ WebView */

  private class AppWebViewClient extends WebViewClient {
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
      return handleUrl(request.getUrl());
    }

    @SuppressWarnings("deprecation")
    @Override
    public boolean shouldOverrideUrlLoading(WebView view, String url) {
      return handleUrl(Uri.parse(url));
    }

    private boolean handleUrl(Uri uri) {
      String scheme = uri.getScheme();
      if (scheme == null) return false;
      if (scheme.equalsIgnoreCase("http") || scheme.equalsIgnoreCase("https")) {
        if (isServerHost(uri)) return false;
        openExternalUrl(uri.toString());
        return true;
      }
      if (scheme.equalsIgnoreCase("mailto")
          || scheme.equalsIgnoreCase("tel")
          || scheme.equalsIgnoreCase("sms")
          || scheme.equalsIgnoreCase("whatsapp")) {
        openExternalUrl(uri.toString());
        return true;
      }
      return false;
    }

    @Override
    public void onPageCommitVisible(WebView view, String url) {
      super.onPageCommitVisible(view, url);
      hideLoadingOverlay();
    }

    @Override
    public void onPageFinished(WebView view, String url) {
      super.onPageFinished(view, url);
      hideLoadingOverlay();
      injectRememberCredentialsHelper(view);
    }

    @Override
    public void onReceivedError(
        WebView view, WebResourceRequest request, WebResourceError error) {
      if (request != null && request.isForMainFrame()) {
        showErrorPage(error == null ? "" : String.valueOf(error.getDescription()));
      }
    }

    @SuppressWarnings("deprecation")
    @Override
    public void onReceivedError(
        WebView view, int errorCode, String description, String failingUrl) {
      if (failingUrl != null && failingUrl.equals(view.getUrl())) {
        showErrorPage(description);
      }
    }

    @Override
    public void onReceivedHttpError(
        WebView view, WebResourceRequest request, WebResourceResponse errorResponse) {
      if (request != null
          && request.isForMainFrame()
          && errorResponse != null
          && errorResponse.getStatusCode() >= 400) {
        showErrorPage(
            "HTTP "
                + errorResponse.getStatusCode()
                + (errorResponse.getReasonPhrase() == null
                    ? ""
                    : " " + errorResponse.getReasonPhrase()));
      }
    }

    @Override
    public void onReceivedSslError(
        WebView view, android.webkit.SslErrorHandler handler, android.net.http.SslError error) {
      handler.cancel();
      Toast.makeText(
              MainActivity.this,
              "El certificado del servidor no es válido. Usa una dirección HTTPS confiable.",
              Toast.LENGTH_LONG)
          .show();
    }
  }

  private class AppChromeClient extends WebChromeClient {
    @Override
    public void onGeolocationPermissionsShowPrompt(
        String origin, GeolocationPermissions.Callback callback) {
      callback.invoke(origin, true, false);
    }

    @Override
    public void onPermissionRequest(PermissionRequest request) {
      request.deny();
    }

    @Override
    public boolean onShowFileChooser(
        WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
      if (fileCallback != null) {
        fileCallback.onReceiveValue(null);
      }
      fileCallback = callback;
      try {
        Intent intent = new Intent(Intent.ACTION_GET_CONTENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("*/*");
        startActivityForResult(Intent.createChooser(intent, "Seleccionar archivo"), REQ_FILE);
        return true;
      } catch (Exception error) {
        fileCallback = null;
        return false;
      }
    }
  }

  private class AppDownloadListener implements DownloadListener {
    @Override
    public void onDownloadStart(
        String url, String userAgent, String contentDisposition, String mimetype, long contentLength) {
      String filename = URLUtil.guessFileName(url, contentDisposition, mimetype);
      enqueueDownload(url, filename);
    }
  }

  @Override
  protected void onActivityResult(int requestCode, int resultCode, Intent data) {
    super.onActivityResult(requestCode, resultCode, data);
    if (requestCode != REQ_FILE) return;
    if (fileCallback == null) return;
    Uri[] results = null;
    if (resultCode == RESULT_OK && data != null) {
      if (data.getClipData() != null) {
        int count = data.getClipData().getItemCount();
        results = new Uri[count];
        for (int i = 0; i < count; i++) {
          results[i] = data.getClipData().getItemAt(i).getUri();
        }
      } else if (data.getData() != null) {
        results = new Uri[] {data.getData()};
      }
    }
    fileCallback.onReceiveValue(results);
    fileCallback = null;
  }
}
