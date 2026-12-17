package com.bhbusao.app.data

import android.database.sqlite.SQLiteDatabase
import com.bhbusao.app.planner.Connection
import com.bhbusao.app.planner.PlannerProvider
import java.io.File
import java.util.Calendar

data class DepartureRow(
    val dep: Int,
    val tripId: String,
    val direction: Int,
    val headsign: String?,
    val routeId: String,
    val shortName: String?,
    val longName: String?,
)

data class RouteRow(
    val routeId: String,
    val shortName: String?,
    val longName: String?,
    val routeType: String?,
)

data class StopRow(
    val stopId: String,
    val code: String?,
    val name: String,
    val lat: Double?,
    val lon: Double?,
)

data class TripRoute(
    val routeId: String,
    val shortName: String?,
    val longName: String?,
    val direction: Int,
)

/**
 * Read-only access to the operational GTFS SQLite base built by
 * scripts/gtfs-to-sqlite.mjs (schema: stops, routes, trips, calendar,
 * calendar_dates, connections, departures).
 *
 * Every planner/departures query is index-backed and on demand:
 *  - connections: idx_conn_from_service_dep (from_stop, service_id, dep)
 *  - trip sequence: idx_conn_trip (trip_id)
 *  - departures: idx_dep_stop_service_dep (stop_id, service_id, dep)
 * No query ever materializes the full connections/departures tables.
 */
class GtfsDatabase(private val db: SQLiteDatabase) {

    val file: File? = File(db.path ?: "").takeIf { it.exists() }

    /** Service ids active on [date] (yyyyMMdd), applying calendar + calendar_dates exceptions. */
    fun activeServices(date: String): Set<String> {
        val out = HashSet<String>()
        val cal = Calendar.getInstance().apply {
            set(date.substring(0, 4).toInt(), date.substring(4, 6).toInt() - 1, date.substring(6, 8).toInt())
        }
        val dow = cal.get(Calendar.DAY_OF_WEEK)
        db.rawQuery(
            "SELECT service_id, mon, tue, wed, thu, fri, sat, sun, start, end FROM calendar",
            null,
        ).use { c ->
            while (c.moveToNext()) {
                val start = c.getString(8)
                val end = c.getString(9)
                if (date < start || date > end) continue
                val active = when (dow) {
                    Calendar.MONDAY -> c.getInt(1) == 1
                    Calendar.TUESDAY -> c.getInt(2) == 1
                    Calendar.WEDNESDAY -> c.getInt(3) == 1
                    Calendar.THURSDAY -> c.getInt(4) == 1
                    Calendar.FRIDAY -> c.getInt(5) == 1
                    Calendar.SATURDAY -> c.getInt(6) == 1
                    else -> c.getInt(7) == 1
                }
                if (active) out.add(c.getString(0))
            }
        }
        db.rawQuery(
            "SELECT service_id, exception FROM calendar_dates WHERE date = ?",
            arrayOf(date),
        ).use { c ->
            while (c.moveToNext()) {
                if (c.getInt(1) == 1) out.add(c.getString(0)) else out.remove(c.getString(0))
            }
        }
        return out
    }

    fun connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int, services: Collection<String>): List<Connection> {
        if (services.isEmpty()) return emptyList()
        val args = ArrayList<String>(3 + services.size)
        args.add(stop)
        args.addAll(services)
        args.add(afterSec.toString())
        args.add(maxDepSec.toString())
        val sql = "SELECT trip_id, from_stop, to_stop, dep, arr FROM connections " +
            "WHERE from_stop = ? AND service_id IN (${placeholders(services.size)}) " +
            "AND dep >= ? AND dep <= ? ORDER BY dep"
        val out = ArrayList<Connection>()
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                out.add(Connection(c.getString(0), c.getString(1), c.getString(2), c.getInt(3), c.getInt(4)))
            }
        }
        return out
    }

    fun tripConnections(tripId: String, minDep: Int): List<Connection> {
        val out = ArrayList<Connection>()
        db.rawQuery(
            "SELECT trip_id, from_stop, to_stop, dep, arr FROM connections WHERE trip_id = ? AND dep >= ? ORDER BY dep",
            arrayOf(tripId, minDep.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(Connection(c.getString(0), c.getString(1), c.getString(2), c.getInt(3), c.getInt(4)))
            }
        }
        return out
    }

    fun departures(stopId: String, afterSec: Int, services: Collection<String>, limit: Int): List<DepartureRow> {
        if (services.isEmpty()) return emptyList()
        val args = ArrayList<String>(3 + services.size)
        args.add(stopId)
        args.addAll(services)
        args.add(afterSec.toString())
        args.add(limit.coerceIn(1, 100).toString())
        val sql = "SELECT d.dep, d.trip_id, d.direction, d.headsign, r.route_id, r.short_name, r.long_name " +
            "FROM departures d JOIN routes r ON r.route_id = d.route_id " +
            "WHERE d.stop_id = ? AND d.service_id IN (${placeholders(services.size)}) AND d.dep >= ? " +
            "ORDER BY d.dep LIMIT ?"
        val out = ArrayList<DepartureRow>()
        db.rawQuery(sql, args.toTypedArray()).use { c ->
            while (c.moveToNext()) {
                out.add(
                    DepartureRow(
                        c.getInt(0), c.getString(1), c.getInt(2),
                        if (c.isNull(3)) null else c.getString(3),
                        c.getString(4),
                        if (c.isNull(5)) null else c.getString(5),
                        if (c.isNull(6)) null else c.getString(6),
                    ),
                )
            }
        }
        return out
    }

    fun searchLines(q: String, limit: Int = 20): List<RouteRow> {
        val like = "%$q%"
        val out = ArrayList<RouteRow>()
        db.rawQuery(
            "SELECT route_id, short_name, long_name, route_type FROM routes " +
                "WHERE short_name LIKE ? OR long_name LIKE ? ORDER BY short_name LIMIT ?",
            arrayOf(like, like, limit.coerceIn(1, 50).toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    RouteRow(
                        c.getString(0),
                        if (c.isNull(1)) null else c.getString(1),
                        if (c.isNull(2)) null else c.getString(2),
                        if (c.isNull(3)) null else c.getString(3),
                    ),
                )
            }
        }
        return out
    }

    fun searchStops(q: String, limit: Int = 20): List<StopRow> {
        val like = "%$q%"
        val out = ArrayList<StopRow>()
        db.rawQuery(
            "SELECT stop_id, code, name, lat, lon FROM stops WHERE name LIKE ? OR code LIKE ? ORDER BY name LIMIT ?",
            arrayOf(like, like, limit.coerceIn(1, 50).toString()),
        ).use { c ->
            while (c.moveToNext()) {
                out.add(
                    StopRow(
                        c.getString(0),
                        if (c.isNull(1)) null else c.getString(1),
                        c.getString(2),
                        if (c.isNull(3)) null else c.getDouble(3),
                        if (c.isNull(4)) null else c.getDouble(4),
                    ),
                )
            }
        }
        return out
    }

    fun tripRoute(tripId: String): TripRoute? {
        db.rawQuery(
            "SELECT t.route_id, r.short_name, r.long_name, t.direction FROM trips t " +
                "JOIN routes r ON r.route_id = t.route_id WHERE t.trip_id = ?",
            arrayOf(tripId),
        ).use { c ->
            return if (c.moveToFirst()) {
                TripRoute(
                    c.getString(0),
                    if (c.isNull(1)) null else c.getString(1),
                    if (c.isNull(2)) null else c.getString(2),
                    if (c.isNull(3)) 0 else c.getInt(3),
                )
            } else {
                null
            }
        }
    }

    fun stopName(stopId: String): String? {
        db.rawQuery("SELECT name FROM stops WHERE stop_id = ?", arrayOf(stopId)).use { c ->
            return if (c.moveToFirst()) c.getString(0) else null
        }
    }

    fun integrityOk(): Boolean {
        db.rawQuery("PRAGMA integrity_check", null).use { c ->
            return c.moveToFirst() && c.getString(0) == "ok"
        }
    }

    fun counts(): Map<String, Long> {
        val out = LinkedHashMap<String, Long>()
        for (t in listOf("stops", "routes", "trips", "connections", "departures")) {
            db.rawQuery("SELECT count(*) FROM $t", null).use { c ->
                out[t] = if (c.moveToFirst()) c.getLong(0) else 0L
            }
        }
        return out
    }

    fun close() = db.close()

    companion object {
        /** Opens an already provisioned base; returns null when it does not exist or is unreadable. */
        fun open(file: File): GtfsDatabase? {
            if (!file.exists()) return null
            return try {
                GtfsDatabase(SQLiteDatabase.openDatabase(file.absolutePath, null, SQLiteDatabase.OPEN_READONLY))
            } catch (e: Exception) {
                null
            }
        }

        private fun placeholders(n: Int): String = List(n) { "?" }.joinToString(",")
    }
}

/** PlannerProvider backed by indexed SQLite queries for the services active on one date. */
class PlannerSqliteProvider(
    private val gtfs: GtfsDatabase,
    private val services: Set<String>,
) : PlannerProvider {
    override fun connectionsFrom(stop: String, afterSec: Int, maxDepSec: Int): List<Connection> =
        gtfs.connectionsFrom(stop, afterSec, maxDepSec, services)

    override fun tripConnections(tripId: String, minDep: Int): List<Connection> =
        gtfs.tripConnections(tripId, minDep)
}
