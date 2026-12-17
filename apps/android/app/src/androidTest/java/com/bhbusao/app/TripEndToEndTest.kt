package com.bhbusao.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import com.bhbusao.app.data.GtfsDatabase
import com.bhbusao.app.data.GtfsProvisioner
import com.bhbusao.app.data.PlannerSqliteProvider
import com.bhbusao.app.planner.PlanOptions
import com.bhbusao.app.planner.Planner
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNotNull
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File
import java.net.HttpURLConnection
import java.net.URL
import java.util.EnumSet
import java.util.zip.ZipEntry
import java.util.zip.ZipOutputStream

/**
 * Full vertical slice on the emulator: a GTFS ZIP goes through GtfsProvisioner
 * (validation, SQLite import, connections/departures materialization, integrity
 * check, atomic swap), then a trip is planned from the resulting SQLite base and
 * served by the local HTTP API exactly as the WebView consumes it. No synthetic
 * connection list is injected into the planner.
 */
@RunWith(AndroidJUnit4::class)
class TripEndToEndTest {

    @Test fun gtfsZipPlansARealTripFromSqliteAndServesItThroughApi() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        val provisioner = GtfsProvisioner(ctx)
        provisioner.databaseFile.delete()
        File(ctx.filesDir, "gtfs/bhbusao.sqlite.bak").delete()

        val zip = File(ctx.cacheDir, "tiny-gtfs.zip")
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

        val result = provisioner.provision(sourceZip = zip)
        assertTrue("provision failed: ${result.exceptionOrNull()?.message}", result.isSuccess)
        assertTrue(provisioner.databaseFile.exists())

        val gtfs = GtfsDatabase.open(provisioner.databaseFile)!!
        try {
            val services = gtfs.activeServices("20260105") // a Monday
            assertEquals(setOf("WK"), services)

            val journey = Planner.planJourney(
                PlannerSqliteProvider(gtfs, services),
                PlanOptions("S1", "S2", 9 * 3600 + 1800, maxRides = 4),
            )
            assertNotNull(journey)
            val planned = journey!!
            assertEquals(1, planned.legs.size)
            assertEquals("T1", planned.legs[0].tripId)
            assertEquals(10 * 3600 + 10 * 60, planned.arrivalSec)

            // Same base through the loopback API used by the shared Web UI.
            val tokenStore = TokenStore()
            val server = LocalServer(tokenStore = tokenStore, gtfsProvider = { gtfs })
            server.startServer()
            try {
                val token = tokenStore.issue(EnumSet.of(Scope.TRANSPORT_READ, Scope.TRIP_PLAN)).value
                val conn = URL("${server.loopbackOrigin}/api/v1/plan?origin=S1&dest=S2&date=20260105&time=09:30")
                    .openConnection() as HttpURLConnection
                conn.setRequestProperty("Authorization", "Bearer $token")
                assertEquals(200, conn.responseCode)
                val body = conn.inputStream.bufferedReader().readText()
                assertTrue(body, body.contains("\"arrivalSec\":36600"))
                assertTrue(body, body.contains("\"tripId\":\"T1\""))
                assertTrue(body, body.contains("\"transfers\":0"))
            } finally {
                server.stopServer()
            }
        } finally {
            gtfs.close()
        }
    }
}
