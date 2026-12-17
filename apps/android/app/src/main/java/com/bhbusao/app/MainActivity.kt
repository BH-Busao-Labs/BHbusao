package com.bhbusao.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.webkit.JavascriptInterface
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import androidx.appcompat.app.AppCompatActivity
import com.bhbusao.app.data.TransportRepository
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import java.util.EnumSet

class MainActivity : AppCompatActivity() {

    private val tokenStore = TokenStore()
    private var server: LocalServer? = null
    private lateinit var webView: WebView

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        server = LocalServer(
            tokenStore = tokenStore,
            repository = TransportRepository(applicationContext),
            assetLoader = { path ->
                runCatching { assets.open("web$path").use { it.readBytes() } }.getOrNull()
            },
        ).also { it.startServer() }
        val origin = server!!.loopbackOrigin

        webView = WebView(this)
        setContentView(webView)
        webView.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            domStorageEnabled = true
        }
        webView.addJavascriptInterface(TransportBridge(), "BHBusao")
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                val allowed = url.startsWith("file:///android_asset/") || url.startsWith(origin)
                if (!allowed) view.stopLoading()
                return !allowed
            }
        }
        webView.loadUrl("$origin/index.html")
    }

    /** Delivers a scoped session token to the legitimate WebView only, never via URL. */
    inner class TransportBridge {
        @JavascriptInterface
        fun apiOrigin(): String = server?.loopbackOrigin ?: ""

        @JavascriptInterface
        fun issueSessionToken(): String =
            tokenStore.issue(
                EnumSet.of(Scope.TRANSPORT_READ, Scope.GEO_READ, Scope.TRIP_PLAN),
            ).value
    }

    override fun onDestroy() {
        tokenStore.revokeAll()
        server?.stopServer()
        server = null
        webView.destroy()
        super.onDestroy()
    }
}
