package com.bhbusao.app

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.bhbusao.app.data.GtfsProvisioner
import org.json.JSONObject
import org.json.JSONTokener
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Interface-level E2E: launches the real MainActivity (real LocalServer, real
 * WebView, real bridge) over a provisioned SQLite base, waits for the shared Web
 * UI to load and performs a trip-planning request from inside the WebView's own
 * JavaScript context. The API response is NOT mocked or injected.
 */
@RunWith(AndroidJUnit4::class)
class WebViewEndToEndTest {

    @Before fun provisionTinyBase() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val provisioner = GtfsProvisioner(ctx)
        provisioner.databaseFile.delete()
        File(ctx.filesDir, "gtfs/bhbusao.sqlite.bak").delete()
        val zip = File(ctx.cacheDir, "tiny-web-gtfs.zip")
        ZipOutputStream(zip.outputStream()).use { zos ->
            fun entry(name: String, content: String) {
                zos.putNextEntry(ZipEntry(name))
                zos.write(content.toByteArray(Charsets.UTF_8))
                zos.closeEntry()
            }
            entry("stops.txt", "stop_id,stop_name,stop_lat,stop_lon\nS1,Origem,-19.92,-43.93\nS2,Destino,-19.91,-43.94\n")
            entry("routes.txt", "route_id,route_short_name,route_long_name,route_type\nR1,101,Centro,3\n")
            entry("trips.txt", "route_id,service_id,trip_id,trip_headsign,direction_id\nR1,WK,T1,Destino,0\n")
            entry(
                "calendar.txt",
                "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
                    "WK,1,1,1,1,1,1,1,20260101,20261231\n",
            )
            entry("calendar_dates.txt", "service_id,date,exception_type\n")
            entry(
                "stop_times.txt",
                "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
                    "T1,10:00:00,10:00:00,S1,1\n" +
                    "T1,10:10:00,10:05:00,S2,2\n",
            )
        }
        assertTrue("provision failed", provisioner.provision(sourceZip = zip).isSuccess)
    }

    @Test fun webViewBridgePlansThroughLocalServerAndSqlite() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            // Wait for the shared Web UI loaded from the embedded server.
            waitForJs(scenario, 30_000, "document.readyState") { it == "\"complete\"" }
            waitForJs(scenario, 15_000, "document.getElementById('root') !== null") { it == "true" }

            // Runs inside the WebView: real bridge token, real loopback API, real SQLite + planner.
            evalJs(
                scenario,
                """
                window.__e2e = null;
                (function () {
                  var t = window.BHBusao.issueSessionToken();
                  fetch(window.BHBusao.apiOrigin() + '/api/v1/plan?origin=S1&dest=S2&date=20260105&time=09:30',
                        { headers: { Authorization: 'Bearer ' + t } })
                    .then(function (r) { return r.json().then(function (j) {
                        window.__e2e = JSON.stringify({ status: r.status,
                          arrival: j.journey ? j.journey.arrivalSec : null,
                          trip: j.journey && j.journey.legs.length ? j.journey.legs[0].tripId : null });
                    }); })
                    .catch(function (e) { window.__e2e = JSON.stringify({ error: String(e) }); });
                })();
                """.trimIndent(),
            )
            val raw = waitForJs(scenario, 20_000, "window.__e2e") { it != "null" && it.startsWith("\"") }
            val payload = JSONTokener(raw).nextValue() as String
            val result = JSONObject(payload)
            assertEquals(payload, 200, result.getInt("status"))
            assertEquals(payload, 36600, result.getInt("arrival"))
            assertEquals(payload, "T1", result.getString("trip"))
        }
    }

    private fun evalJs(scenario: ActivityScenario<MainActivity>, js: String): String? {
        var result: String? = null
        val latch = CountDownLatch(1)
        scenario.onActivity { activity ->
            val webView = findWebView(activity.window.decorView)
            if (webView == null) {
                latch.countDown()
                return@onActivity
            }
            webView.evaluateJavascript(js) { value ->
                result = value
                latch.countDown()
            }
        }
        latch.await(15, TimeUnit.SECONDS)
        return result
    }

    private fun waitForJs(
        scenario: ActivityScenario<MainActivity>,
        timeoutMs: Long,
        js: String,
        predicate: (String) -> Boolean,
    ): String {
        val end = System.currentTimeMillis() + timeoutMs
        var last = ""
        while (System.currentTimeMillis() < end) {
            last = evalJs(scenario, js) ?: ""
            if (predicate(last)) return last
            Thread.sleep(250)
        }
        throw AssertionError("timeout waiting for JS `$js` (last=$last)")
    }

    private fun findWebView(view: View): WebView? = when (view) {
        is WebView -> view
        is ViewGroup -> (0 until view.childCount).firstNotNullOfOrNull { findWebView(view.getChildAt(it)) }
        else -> null
    }
}
