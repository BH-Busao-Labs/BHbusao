package com.bhbusao.app

import android.view.View
import android.view.ViewGroup
import android.webkit.WebView
import androidx.test.core.app.ActivityScenario
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.bhbusao.app.data.GtfsProvisioner
import org.json.JSONArray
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
 * WebView, real bridge) over a provisioned SQLite base and drives the shared Web
 * UI through its own DOM controls. Results come from the Kotlin planner over the
 * provisioned base; nothing is mocked or injected.
 *
 * The tiny GTFS network reuses four stop ids/names from the Web catalog so the
 * stop search in the UI (static catalog) and the SQLite base agree.
 */
@RunWith(AndroidJUnit4::class)
class WebViewEndToEndTest {

    data class CatStop(val id: String, val name: String, val lat: Double, val lon: Double)

    private lateinit var origin: CatStop
    private lateinit var destination: CatStop
    private lateinit var transfer: CatStop
    private lateinit var finalStop: CatStop
    private lateinit var tinyZip: File

    @Before fun provisionTinyBase() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val unique = readUniqueCatalogStops()
        assertTrue("web stop catalog missing", unique.size >= 4)
        origin = unique[0]; destination = unique[1]; transfer = unique[2]; finalStop = unique[3]

        val provisioner = GtfsProvisioner(ctx)
        provisioner.databaseFile.delete()
        File(ctx.filesDir, "gtfs/bhbusao.sqlite.bak").delete()
        tinyZip = File(ctx.cacheDir, "tiny-web-gtfs.zip")
        ZipOutputStream(tinyZip.outputStream()).use { zos ->
            fun entry(name: String, content: String) {
                zos.putNextEntry(ZipEntry(name))
                zos.write(content.toByteArray(Charsets.UTF_8))
                zos.closeEntry()
            }
            fun stopLine(s: CatStop) = "${s.id},${s.name.replace(",", " ")},${s.lat},${s.lon}\n"
            entry(
                "stops.txt",
                "stop_id,stop_name,stop_lat,stop_lon\n" +
                    stopLine(origin) + stopLine(destination) + stopLine(transfer) + stopLine(finalStop),
            )
            entry(
                "routes.txt",
                "route_id,route_short_name,route_long_name,route_type\n" +
                    "R1,101,Direta,3\nR2,102,Alimentadora,3\nR3,103,Troncal,3\n",
            )
            entry(
                "trips.txt",
                "route_id,service_id,trip_id,trip_headsign,direction_id\n" +
                    "R1,WK,T0,Destino,0\nR2,WK,T1,Transferencia,0\nR3,WK,T2,Final,0\n",
            )
            entry(
                "calendar.txt",
                "service_id,monday,tuesday,wednesday,thursday,friday,saturday,sunday,start_date,end_date\n" +
                    "WK,1,1,1,1,1,1,1,20260101,20261231\n",
            )
            entry("calendar_dates.txt", "service_id,date,exception_type\n")
            entry(
                "stop_times.txt",
                "trip_id,arrival_time,departure_time,stop_id,stop_sequence\n" +
                    "T0,10:00:00,10:00:00,${origin.id},1\n" +
                    "T0,10:10:00,10:10:00,${destination.id},2\n" +
                    "T1,10:00:00,10:00:00,${origin.id},1\n" +
                    "T1,10:04:00,10:04:00,${transfer.id},2\n" +
                    "T2,10:08:00,10:08:00,${transfer.id},1\n" +
                    "T2,10:12:00,10:12:00,${finalStop.id},2\n",
            )
        }
        assertTrue("provision failed", provisioner.provision(sourceZip = tinyZip).isSuccess)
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
                  fetch(window.BHBusao.apiOrigin() + '/api/v1/plan?origin=${origin.id}&dest=${destination.id}&date=20260105&time=09:30',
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
            assertEquals(payload, "T0", result.getString("trip"))
        }
    }

    @Test fun webViewUiPlansTripShowsLegsAndDeparturesAndPersists() {
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitForWebUi(scenario)
            planThroughUi(scenario, origin, finalStop)
            waitForBodyContains(scenario, 20_000, "Chegada")
            val body = waitForBodyContains(scenario, 20_000, "1 transbordo(s)")
            assertTrue("legs missing in $body", body.contains("102") && body.contains("103"))

            // Open the first boarding stop from the rendered itinerary.
            assertEquals(
                "ok",
                evalJsValue(
                    scenario,
                    """
                    (function () {
                      var a = [].slice.call(document.querySelectorAll('a')).filter(function (x) {
                        return (x.getAttribute('href') || '').indexOf('/stops/${origin.id}') >= 0; })[0];
                      if (!a) return 'missing'; a.click(); return 'ok';
                    })();
                    """.trimIndent(),
                ),
            )
            waitForBodyContains(scenario, 15_000, "Próximas partidas programadas")
            setAriaInput(scenario, "Data (AAAAMMDD)", "20260105")
            setAriaInput(scenario, "Horário (HH:MM)", "09:30")
            assertEquals("ok", clickButton(scenario, "Consultar"))
            waitForBodyContains(scenario, 20_000, "10:00")
        }

        // Simulated restart: the downloaded ZIP is gone, the provisioned base persists.
        tinyZip.delete()
        ActivityScenario.launch(MainActivity::class.java).use { scenario ->
            waitForWebUi(scenario)
            planThroughUi(scenario, origin, finalStop)
            waitForBodyContains(scenario, 20_000, "Chegada")
        }
    }

    private fun planThroughUi(scenario: ActivityScenario<MainActivity>, from: CatStop, to: CatStop) {
        openTripPage(scenario)
        assertEquals("ok", setReactInput(scenario, "document.getElementById('origin')", from.name))
        waitForButton(scenario, from.name)
        assertEquals("ok", clickButton(scenario, from.name))
        assertEquals("ok", setReactInput(scenario, "document.getElementById('dest')", to.name))
        waitForButton(scenario, to.name)
        assertEquals("ok", clickButton(scenario, to.name))
        setAriaInput(scenario, "Data (AAAAMMDD)", "20260105")
        setAriaInput(scenario, "Horário (HH:MM)", "09:30")
        assertEquals("ok", clickButton(scenario, "Planejar"))
    }

    /// Navigates through the rendered navigation link (not by mutating the URL directly).
    private fun openTripPage(scenario: ActivityScenario<MainActivity>) {
        val nav = "document.querySelector('a[href=\"#/trip\"]')"
        try {
            waitForJs(scenario, 20_000, "$nav !== null") { it == "true" }
            assertEquals("ok", evalJsValue(scenario, "(function () { var a = $nav; if (!a) return 'missing'; a.click(); return 'ok'; })();"))
            waitForJs(scenario, 20_000, "document.getElementById('origin') !== null") { it == "true" }
        } catch (e: AssertionError) {
            val diag = evalJs(
                scenario,
                """
                JSON.stringify({
                  root: (document.getElementById('root') || {}).innerHTML ? document.getElementById('root').innerHTML.slice(0, 400) : null,
                  scripts: [].slice.call(document.querySelectorAll('script')).map(function (s) { return s.src; }),
                  resources: performance.getEntriesByType('resource').map(function (e) { return e.name; }).slice(-12)
                })
                """.trimIndent(),
            ) ?: ""
            throw AssertionError("${e.message}; diag=$diag; logs=${logcatTail()}", e)
        }
    }

    private fun logcatTail(): String {
        val pfd = InstrumentationRegistry.getInstrumentation().uiAutomation
            .executeShellCommand("logcat -d -t 400 -s BHBusaoWeb chromium")
        return android.os.ParcelFileDescriptor.AutoCloseInputStream(pfd)
            .bufferedReader().use { it.readText() }.takeLast(4000)
    }

    private fun waitForWebUi(scenario: ActivityScenario<MainActivity>) {
        waitForJs(scenario, 30_000, "document.readyState") { it == "\"complete\"" }
        waitForJs(scenario, 15_000, "document.getElementById('root') !== null") { it == "true" }
    }

    private fun setAriaInput(scenario: ActivityScenario<MainActivity>, label: String, value: String) {
        val selector =
            "([].slice.call(document.querySelectorAll('input')).filter(function (x) " +
                "{ return x.getAttribute('aria-label') === ${JSONObject.quote(label)}; })[0])"
        assertEquals("ok", setReactInput(scenario, selector, value))
    }

    private fun setReactInput(scenario: ActivityScenario<MainActivity>, selector: String, value: String): String? =
        evalJsValue(
            scenario,
            """
            (function () {
              var el = $selector;
              if (!el) return 'missing';
              var setter = Object.getOwnPropertyDescriptor(window.HTMLInputElement.prototype, 'value').set;
              setter.call(el, ${JSONObject.quote(value)});
              el.dispatchEvent(new Event('input', { bubbles: true }));
              return 'ok';
            })();
            """.trimIndent(),
        ) as? String

    private fun waitForButton(scenario: ActivityScenario<MainActivity>, text: String) {
        waitForJs(
            scenario,
            15_000,
            "[].slice.call(document.querySelectorAll('button')).some(function (b) " +
                "{ return b.textContent.trim() === ${JSONObject.quote(text)}; })",
        ) { it == "true" }
    }

    private fun clickButton(scenario: ActivityScenario<MainActivity>, text: String): String? =
        evalJsValue(
            scenario,
            """
            (function () {
              var b = [].slice.call(document.querySelectorAll('button')).filter(function (x)
                { return x.textContent.trim() === ${JSONObject.quote(text)}; })[0];
              if (!b) return 'missing';
              b.click();
              return 'ok';
            })();
            """.trimIndent(),
        ) as? String

    private fun waitForBodyContains(
        scenario: ActivityScenario<MainActivity>,
        timeoutMs: Long,
        text: String,
    ): String = waitForJs(scenario, timeoutMs, "document.body.innerText") { it.contains(text) }

    private fun readUniqueCatalogStops(): List<CatStop> {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val raw = ctx.assets.open("web/data/stops.json").bufferedReader().use { it.readText() }
        val arr = JSONArray(raw)
        val all = (0 until arr.length()).mapNotNull { i ->
            val o = arr.getJSONObject(i)
            val name = o.optString("name").trim()
            if (name.isEmpty()) null
            else CatStop(o.getString("stop_id"), name, o.optDouble("lat"), o.optDouble("lon"))
        }
        return all.groupBy { it.name }.values.filter { it.size == 1 }.map { it[0] }
    }

    private fun evalJsValue(scenario: ActivityScenario<MainActivity>, js: String): Any? {
        val raw = evalJs(scenario, js) ?: return null
        return if (raw == "null") null else JSONTokener(raw).nextValue()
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
