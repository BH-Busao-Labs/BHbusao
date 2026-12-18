package com.bhbusao.app

import android.annotation.SuppressLint
import android.os.Bundle
import android.util.Log
import android.view.View
import android.view.ViewGroup
import android.webkit.ConsoleMessage
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.FrameLayout
import android.widget.LinearLayout
import android.widget.ProgressBar
import android.widget.TextView
import androidx.appcompat.app.AppCompatActivity
import com.bhbusao.app.data.GtfsDatabase
import com.bhbusao.app.data.GtfsProvisioner
import com.bhbusao.app.data.TransportRepository
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import java.util.EnumSet

class MainActivity : AppCompatActivity() {

    private val tokenStore = TokenStore()
    private var server: LocalServer? = null
    private lateinit var webView: WebView
    private var gtfsDb: GtfsDatabase? = null
    private lateinit var provisioner: GtfsProvisioner
    private lateinit var provisionOverlay: LinearLayout
    private lateinit var provisionStatus: TextView
    private lateinit var provisionBar: ProgressBar
    private lateinit var retryButton: Button

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        provisioner = GtfsProvisioner(applicationContext)
        val gtfsFile = provisioner.databaseFile
        server = LocalServer(
            tokenStore = tokenStore,
            repository = TransportRepository(applicationContext),
            gtfsProvider = {
                gtfsDb ?: GtfsDatabase.open(gtfsFile)?.also { gtfsDb = it }
            },
            assetLoader = { path ->
                runCatching { assets.open("web$path").use { it.readBytes() } }.getOrNull()
            },
        ).also { it.startServer() }
        val origin = server!!.loopbackOrigin

        webView = WebView(this)
        webView.settings.apply {
            javaScriptEnabled = true
            allowFileAccess = false
            allowContentAccess = false
            domStorageEnabled = true
        }

        provisionStatus = TextView(this).apply {
            text = "Preparando dados..."
            setPadding(48, 48, 48, 24)
            textSize = 18f
        }
        provisionBar = ProgressBar(this, null, android.R.attr.progressBarStyleHorizontal).apply {
            max = 100
            setPadding(48, 0, 48, 24)
        }
        retryButton = Button(this).apply {
            text = "Tentar novamente"
            visibility = View.GONE
            setOnClickListener { startProvisioning() }
        }
        provisionOverlay = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(0xFFFFFFFF.toInt())
            setPadding(0, 240, 0, 0)
            addView(provisionStatus)
            addView(provisionBar)
            addView(retryButton)
        }

        val root = FrameLayout(this)
        root.addView(
            webView,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        root.addView(
            provisionOverlay,
            FrameLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, ViewGroup.LayoutParams.MATCH_PARENT),
        )
        setContentView(root)

        webView.addJavascriptInterface(TransportBridge(), "BHBusao")
        if ((applicationInfo.flags and android.content.pm.ApplicationInfo.FLAG_DEBUGGABLE) != 0) {
            webView.webChromeClient = object : WebChromeClient() {
                override fun onConsoleMessage(consoleMessage: ConsoleMessage): Boolean {
                    Log.d("BHBusaoWeb", "${consoleMessage.message()} (${consoleMessage.sourceId()}:${consoleMessage.lineNumber()})")
                    return true
                }
            }
        }
        webView.webViewClient = object : WebViewClient() {
            override fun shouldOverrideUrlLoading(view: WebView, request: WebResourceRequest): Boolean {
                val url = request.url.toString()
                val allowed = url.startsWith("file:///android_asset/") || url.startsWith(origin)
                if (!allowed) view.stopLoading()
                return !allowed
            }
        }
        webView.loadUrl("$origin/index.html")

        if (provisioner.needsProvision()) startProvisioning()
        else provisionOverlay.visibility = View.GONE
    }

    /** First run (or retry): acquire the official GTFS base with real progress, no manual copy. */
    private fun startProvisioning() {
        provisionOverlay.visibility = View.VISIBLE
        retryButton.visibility = View.GONE
        provisionBar.progress = 0
        provisionStatus.text = "Preparando dados..."
        Thread {
            val result = provisioner.provision(onProgress = { pct, msg ->
                runOnUiThread {
                    if (isFinishing || isDestroyed) return@runOnUiThread
                    if (pct >= 0) provisionBar.progress = pct
                    provisionStatus.text = progressLabel(msg)
                }
            })
            runOnUiThread {
                if (isFinishing || isDestroyed) return@runOnUiThread
                if (result.isSuccess) {
                    provisionOverlay.visibility = View.GONE
                } else {
                    provisionStatus.text = "Falha ao obter os dados: ${result.exceptionOrNull()?.message}"
                    retryButton.visibility = View.VISIBLE
                }
            }
        }.start()
    }

    private fun progressLabel(message: String): String = when {
        message.startsWith("importing stop_times") -> "Importando horários (${message.substringAfterLast(' ')})..."
        message == "downloading" -> "Baixando dados oficiais..."
        message == "validating" -> "Validando integridade dos arquivos..."
        message == "importing" -> "Importando linhas, paradas e viagens..."
        message == "materializing connections" -> "Preparando conexões..."
        message == "materializing departures" -> "Preparando partidas..."
        message == "compacting" -> "Compactando base local..."
        message == "verifying" -> "Verificando base SQLite..."
        message == "ready" -> "Concluído"
        else -> message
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
        gtfsDb?.close()
        gtfsDb = null
        webView.destroy()
        super.onDestroy()
    }
}
