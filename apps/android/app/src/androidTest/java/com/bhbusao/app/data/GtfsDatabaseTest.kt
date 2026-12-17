package com.bhbusao.app.data

import android.database.sqlite.SQLiteDatabase
import androidx.test.ext.junit.runners.AndroidJUnit4
import androidx.test.platform.app.InstrumentationRegistry
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.io.File

/** Runs against the real Android SQLite engine with the production schema. */
@RunWith(AndroidJUnit4::class)
class GtfsDatabaseTest {

    private lateinit var file: File
    private lateinit var gtfs: GtfsDatabase

    @Before fun setUp() {
        val ctx = InstrumentationRegistry.getInstrumentation().targetContext
        file = File(ctx.cacheDir, "gtfs-test.sqlite")
        file.delete()
        val db = SQLiteDatabase.openOrCreateDatabase(file, null)
        db.execSQL("CREATE TABLE stops (stop_id TEXT PRIMARY KEY, code TEXT, name TEXT, lat REAL, lon REAL)")
        db.execSQL("CREATE TABLE routes (route_id TEXT PRIMARY KEY, short_name TEXT, long_name TEXT, route_type TEXT)")
        db.execSQL("CREATE TABLE trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction INTEGER, shape_id TEXT)")
        db.execSQL("CREATE TABLE calendar (service_id TEXT PRIMARY KEY, mon INT, tue INT, wed INT, thu INT, fri INT, sat INT, sun INT, start TEXT, end TEXT)")
        db.execSQL("CREATE TABLE calendar_dates (service_id TEXT, date TEXT, exception INT)")
        db.execSQL("CREATE TABLE connections (trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, from_stop TEXT, to_stop TEXT, dep INTEGER, arr INTEGER)")
        db.execSQL("CREATE TABLE departures (stop_id TEXT, trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, headsign TEXT, dep INTEGER, seq INTEGER)")
        db.execSQL("CREATE INDEX idx_conn_from_service_dep ON connections(from_stop, service_id, dep)")
        db.execSQL("CREATE INDEX idx_conn_trip ON connections(trip_id)")
        db.execSQL("CREATE INDEX idx_dep_stop_service_dep ON departures(stop_id, service_id, dep)")

        db.execSQL("INSERT INTO stops VALUES ('S1','100','Central',-19.92,-43.93),('S2','200','Mercado',-19.91,-43.94),('S3','300','Savassi',-19.94,-43.93)")
        db.execSQL("INSERT INTO routes VALUES ('R1','101','Centro / Savassi','3')")
        db.execSQL("INSERT INTO trips VALUES ('T1','R1','WK','Savassi via Centro',0,NULL),('T2','R1','WE','Mercado',1,NULL),('T3','R1','WK','Longa',0,NULL)")
        db.execSQL("INSERT INTO calendar VALUES ('WK',1,1,1,1,1,0,0,'20260101','20261231'),('WE',0,0,0,0,0,1,1,'20260101','20261231')")
        db.execSQL("INSERT INTO calendar_dates VALUES ('WK','20260103',2),('EXTRA','20260103',1)")
        db.execSQL(
            "INSERT INTO connections VALUES " +
                "('T1','WK','R1',0,'S1','S2',36000,36300)," +
                "('T1','WK','R1',0,'S2','S3',36420,36900)," +
                "('T2','WE','R1',1,'S1','S2',37000,37300)," +
                "('T3','WK','R1',0,'S1','S9',40000,40100)",
        )
        db.execSQL(
            "INSERT INTO departures VALUES " +
                "('S1','T1','WK','R1',0,'Savassi',36000,1)," +
                "('S1','T2','WE','R1',1,'Mercado',37000,1)," +
                "('S1','T3','WK','R1',0,'Longa',40000,1)",
        )
        db.close()
        gtfs = GtfsDatabase.open(file)!!
    }

    @After fun tearDown() {
        gtfs.close()
        file.delete()
    }

    @Test fun activeServicesUsesWeekdayAndExceptions() {
        // 2026-01-05 is a Monday; 2026-01-03 is a Saturday.
        assertEquals(setOf("WK"), gtfs.activeServices("20260105"))
        assertEquals(setOf("WE", "EXTRA"), gtfs.activeServices("20260103"))
        assertEquals(emptySet<String>(), gtfs.activeServices("20250101")) // out of calendar range
    }

    @Test fun connectionsFromFiltersServiceAndTime() {
        val rows = gtfs.connectionsFrom("S1", 35000, 36500, setOf("WK"))
        assertEquals(listOf("T1"), rows.map { it.tripId })
        assertEquals("S2", rows[0].toStop)
        assertTrue(gtfs.connectionsFrom("S1", 35000, 36500, setOf("WE")).isEmpty())
        assertTrue(gtfs.connectionsFrom("S1", 35000, 36500, emptySet()).isEmpty())
    }

    @Test fun tripConnectionsKeepsSequenceOrder() {
        val rows = gtfs.tripConnections("T1", 36400)
        assertEquals(listOf("S2"), rows.map { it.fromStop })
        assertEquals(listOf("S3"), rows.map { it.toStop })
        assertEquals(2, gtfs.tripConnections("T1", 0).size)
    }

    @Test fun departuresAreOrderedAndLimited() {
        val rows = gtfs.departures("S1", 0, setOf("WK"), 2)
        assertEquals(listOf(36000, 40000), rows.map { it.dep })
        assertEquals(1, gtfs.departures("S1", 0, setOf("WK"), 1).size)
        assertEquals("101", gtfs.departures("S1", 0, setOf("WK"), 1)[0].shortName)
    }

    @Test fun catalogSearchAndTripRoute() {
        assertEquals(listOf("S1"), gtfs.searchStops("Central").map { it.stopId })
        assertEquals(listOf("R1"), gtfs.searchLines("101").map { it.routeId })
        assertEquals("R1", gtfs.tripRoute("T1")?.routeId)
        assertEquals("Central", gtfs.stopName("S1"))
        assertTrue(gtfs.integrityOk())
    }
}
