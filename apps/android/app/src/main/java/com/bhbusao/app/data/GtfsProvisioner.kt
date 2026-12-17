package com.bhbusao.app.data

import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteStatement
import java.io.BufferedInputStream
import java.io.BufferedReader
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.io.IOException
import java.io.InputStream
import java.io.InputStreamReader
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest
import java.util.Properties
import java.util.zip.ZipInputStream

/**
 * Provides the GTFS SQLite base on first use, without any manual file copy.
 *
 * Strategy: download the official GTFS ZIP over HTTPS, stream-import it into a
 * temporary SQLite file (connections/departures materialized exactly like
 * scripts/gtfs-to-sqlite.mjs), verify it, then swap it in atomically keeping the
 * last valid base as rollback. The APK never embeds the multi-hundred-MB base.
 *
 * Interruption safety: work happens in `*.tmp`/`*.zip` files; the current base is
 * renamed to `*.bak` only during the final swap and restored if the swap fails.
 * Call [provision] from a background thread.
 */
class GtfsProvisioner(context: Context) {

    private val dir = File(context.filesDir, "gtfs").apply { mkdirs() }
    val databaseFile = File(dir, DATABASE)
    private val zipFile = File(dir, "GTFSBHTRANS.zip")
    private val tmpDb = File(dir, "$DATABASE.tmp")
    private val bakDb = File(dir, "$DATABASE.bak")
    private val metaFile = File(dir, "gtfs.properties")

    @Volatile var progressPercent: Int = 0
        private set
    @Volatile var progressMessage: String = ""
        private set

    fun needsProvision(): Boolean = !databaseFile.exists()

    fun meta(): Properties = Properties().apply {
        if (metaFile.exists()) metaFile.inputStream().use { load(it) }
    }

    /**
     * [sourceZip] is for tests/instrumentation only: when provided, the official
     * download is skipped and that local ZIP is imported (same validation path).
     */
    @Synchronized
    fun provision(
        sourceZip: File? = null,
        onProgress: (Int, String) -> Unit = { _, _ -> },
        cancelled: () -> Boolean = { false },
    ): Result<Unit> {
        fun report(p: Int, m: String) {
            progressPercent = p
            progressMessage = m
            onProgress(p, m)
        }
        val zip = sourceZip ?: zipFile
        return try {
            recover()
            val sha256 = if (sourceZip == null) {
                report(0, "downloading")
                download(zipFile, { p, m -> report(p, m) }, cancelled)
            } else {
                report(30, "validating")
                sha256Of(sourceZip)
            }
            report(30, "validating")
            validateZip(zip)
            if (cancelled()) throw IOException("cancelled")
            tmpDb.delete()
            report(35, "importing")
            importZip(zip, tmpDb, sha256, { p, m -> report(p, m) })
            report(90, "verifying")
            verify(tmpDb)
            if (cancelled()) throw IOException("cancelled")
            swap()
            metaFile.writeText(
                Properties().apply {
                    setProperty("schema", "1")
                    setProperty("source", GTFS_URL)
                    setProperty("sha256", sha256)
                    setProperty("importedAt", System.currentTimeMillis().toString())
                    setProperty("sizeBytes", databaseFile.length().toString())
                }.let { p -> java.io.StringWriter().also { w -> p.store(w, null) }.toString() },
            )
            if (sourceZip == null) zipFile.delete()
            report(100, "ready")
            Result.success(Unit)
        } catch (e: Exception) {
            tmpDb.delete()
            report(-1, "failed: ${e.message}")
            Result.failure(e)
        }
    }

    /** Restores the last valid base after an interrupted swap and cleans stale temp files. */
    private fun recover() {
        if (!databaseFile.exists() && bakDb.exists()) bakDb.renameTo(databaseFile)
        bakDb.delete()
        tmpDb.delete()
    }

    private fun download(out: File, report: (Int, String) -> Unit, cancelled: () -> Boolean): String {
        val conn = URL(GTFS_URL).openConnection() as HttpURLConnection
        conn.connectTimeout = 20_000
        conn.readTimeout = 60_000
        conn.setRequestProperty("User-Agent", "BHBusao/0.1 (Android; +https://github.com/BH-Busao-Labs/BHbusao)")
        conn.setRequestProperty("Accept", "*/*")
        try {
            if (conn.responseCode != 200) throw IOException("HTTP ${conn.responseCode}")
            val total = conn.contentLengthLong
            val md = MessageDigest.getInstance("SHA-256")
            var done = 0L
            BufferedInputStream(conn.inputStream).use { input ->
                FileOutputStream(out).use { fos ->
                    val buf = ByteArray(1 shl 16)
                    while (true) {
                        if (cancelled()) throw IOException("cancelled")
                        val n = input.read(buf)
                        if (n < 0) break
                        fos.write(buf, 0, n)
                        md.update(buf, 0, n)
                        done += n
                        if (total > 0) report((done * 30 / total).toInt(), "downloading")
                    }
                }
            }
            return md.digest().joinToString("") { "%02x".format(it) }
        } finally {
            conn.disconnect()
        }
    }

    private fun pragma(db: SQLiteDatabase, sql: String) {
        db.rawQuery(sql, null).use { it.moveToFirst() }
    }

    private fun sha256Of(file: File): String {
        val md = MessageDigest.getInstance("SHA-256")
        FileInputStream(file).use { input ->
            val buf = ByteArray(1 shl 16)
            while (true) {
                val n = input.read(buf)
                if (n < 0) break
                md.update(buf, 0, n)
            }
        }
        return md.digest().joinToString("") { "%02x".format(it) }
    }

    private fun validateZip(zip: File) {
        val required = setOf("routes.txt", "trips.txt", "stops.txt", "stop_times.txt")
        val names = HashSet<String>()
        ZipInputStream(BufferedInputStream(FileInputStream(zip))).use { zis ->
            while (true) {
                val entry = zis.nextEntry ?: break
                names.add(entry.name.substringAfterLast('/'))
                zis.closeEntry()
            }
        }
        val missing = required - names
        if (missing.isNotEmpty()) throw IOException("GTFS inválido: faltam $missing")
        if ("calendar.txt" !in names && "calendar_dates.txt" !in names) {
            throw IOException("GTFS inválido: sem calendar.txt/calendar_dates.txt")
        }
    }

    private fun importZip(zip: File, out: File, sha256: String, report: (Int, String) -> Unit) {
        val db = SQLiteDatabase.openOrCreateDatabase(out, null)
        try {
            // The temporary base is disposable: no journal cost, redo on any failure.
            // PRAGMAs go through rawQuery: some return a column and execSQL rejects those.
            pragma(db, "PRAGMA journal_mode = OFF")
            pragma(db, "PRAGMA synchronous = OFF")
            pragma(db, "PRAGMA temp_store = MEMORY")
            // One statement per execSQL: Android prepares only the first of a multi-statement string.
            for (sql in listOf(
                "CREATE TABLE routes (route_id TEXT PRIMARY KEY, short_name TEXT, long_name TEXT, route_type TEXT)",
                "CREATE TABLE stops (stop_id TEXT PRIMARY KEY, code TEXT, name TEXT, lat REAL, lon REAL)",
                "CREATE TABLE trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction INTEGER, shape_id TEXT)",
                "CREATE TABLE stop_times (trip_id TEXT, stop_id TEXT, seq INTEGER, arrival INTEGER, departure INTEGER)",
                "CREATE TABLE calendar (service_id TEXT PRIMARY KEY, mon INT, tue INT, wed INT, thu INT, fri INT, sat INT, sun INT, start TEXT, end TEXT)",
                "CREATE TABLE calendar_dates (service_id TEXT, date TEXT, exception INT)",
                "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)",
            )) db.execSQL(sql)
            db.beginTransaction()
            try {
                ZipInputStream(BufferedInputStream(FileInputStream(zip))).use { zis ->
                    while (true) {
                        val entry = zis.nextEntry ?: break
                        when (entry.name.substringAfterLast('/')) {
                            "routes.txt" -> {
                                val st = db.compileStatement("INSERT OR REPLACE INTO routes VALUES (?,?,?,?)")
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "route_id"))
                                        bindText(st, 2, r.at(i, "route_short_name"))
                                        bindText(st, 3, r.at(i, "route_long_name"))
                                        bindText(st, 4, r.at(i, "route_type"))
                                        st.execute()
                                    }
                                } finally { st.close() }
                            }
                            "stops.txt" -> {
                                val st = db.compileStatement("INSERT OR REPLACE INTO stops VALUES (?,?,?,?,?)")
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "stop_id"))
                                        bindText(st, 2, r.at(i, "stop_code"))
                                        bindText(st, 3, r.at(i, "stop_name"))
                                        bindDouble(st, 4, r.at(i, "stop_lat")?.toDoubleOrNull())
                                        bindDouble(st, 5, r.at(i, "stop_lon")?.toDoubleOrNull())
                                        st.execute()
                                    }
                                } finally { st.close() }
                            }
                            "trips.txt" -> {
                                val st = db.compileStatement("INSERT OR REPLACE INTO trips VALUES (?,?,?,?,?,?)")
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "trip_id"))
                                        bindText(st, 2, r.at(i, "route_id"))
                                        bindText(st, 3, r.at(i, "service_id"))
                                        bindText(st, 4, r.at(i, "trip_headsign"))
                                        bindInt(st, 5, r.at(i, "direction_id")?.toIntOrNull() ?: 0)
                                        bindText(st, 6, r.at(i, "shape_id"))
                                        st.execute()
                                    }
                                } finally { st.close() }
                            }
                            "calendar.txt" -> {
                                val st = db.compileStatement("INSERT OR REPLACE INTO calendar VALUES (?,?,?,?,?,?,?,?,?,?)")
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "service_id"))
                                        bindInt(st, 2, r.at(i, "monday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 3, r.at(i, "tuesday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 4, r.at(i, "wednesday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 5, r.at(i, "thursday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 6, r.at(i, "friday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 7, r.at(i, "saturday")?.toIntOrNull() ?: 0)
                                        bindInt(st, 8, r.at(i, "sunday")?.toIntOrNull() ?: 0)
                                        bindText(st, 9, r.at(i, "start_date"))
                                        bindText(st, 10, r.at(i, "end_date"))
                                        st.execute()
                                    }
                                } finally { st.close() }
                            }
                            "calendar_dates.txt" -> {
                                val st = db.compileStatement("INSERT INTO calendar_dates VALUES (?,?,?)")
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "service_id"))
                                        bindText(st, 2, r.at(i, "date"))
                                        bindInt(st, 3, r.at(i, "exception_type")?.toIntOrNull() ?: 0)
                                        st.execute()
                                    }
                                } finally { st.close() }
                            }
                            "stop_times.txt" -> {
                                val st = db.compileStatement("INSERT INTO stop_times VALUES (?,?,?,?,?)")
                                var rows = 0L
                                try {
                                    eachRow(zis) { i, r ->
                                        st.clearBindings()
                                        bindText(st, 1, r.at(i, "trip_id"))
                                        bindText(st, 2, r.at(i, "stop_id"))
                                        bindInt(st, 3, r.at(i, "stop_sequence")?.toIntOrNull() ?: 0)
                                        bindInt(st, 4, parseGtfsTime(r.at(i, "arrival_time")))
                                        bindInt(st, 5, parseGtfsTime(r.at(i, "departure_time")))
                                        st.execute()
                                        if (++rows % 500_000 == 0L) {
                                            report((35 + rows / 500_000L).toInt().coerceAtMost(75), "importing stop_times: $rows")
                                        }
                                    }
                                } finally { st.close() }
                            }
                        }
                        zis.closeEntry()
                    }
                }

                db.execSQL("INSERT INTO meta VALUES ('sha256', ?), ('source', ?), ('importedAt', ?)",
                    arrayOf<Any?>(sha256, GTFS_URL, System.currentTimeMillis().toString()))

                report(78, "materializing connections")
                db.execSQL("CREATE INDEX idx_st_on_trip ON stop_times(trip_id, seq)")
                // Portable sequence join (no window functions: older Android SQLite).
                db.execSQL(
                    "CREATE TABLE connections (trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, " +
                        "from_stop TEXT, to_stop TEXT, dep INTEGER, arr INTEGER)",
                )
                db.execSQL(
                    """
                    INSERT INTO connections
                    SELECT st.trip_id, t.service_id, t.route_id, t.direction, st.stop_id, nx.stop_id, st.departure, nx.arrival
                    FROM stop_times st
                    JOIN trips t ON t.trip_id = st.trip_id
                    JOIN stop_times nx ON nx.trip_id = st.trip_id AND nx.seq = (
                      SELECT MIN(n2.seq) FROM stop_times n2 WHERE n2.trip_id = st.trip_id AND n2.seq > st.seq
                    )
                    WHERE st.departure IS NOT NULL AND nx.arrival IS NOT NULL AND nx.arrival >= st.departure
                    """.trimIndent(),
                )
                report(84, "materializing departures")
                db.execSQL(
                    "CREATE TABLE departures (stop_id TEXT, trip_id TEXT, service_id TEXT, route_id TEXT, " +
                        "direction INTEGER, headsign TEXT, dep INTEGER, seq INTEGER)",
                )
                db.execSQL(
                    """
                    INSERT INTO departures
                    SELECT st.stop_id, st.trip_id, t.service_id, t.route_id, t.direction, t.headsign, st.departure, st.seq
                    FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id
                    WHERE st.departure IS NOT NULL
                    """.trimIndent(),
                )
                db.execSQL("DROP TABLE stop_times")
                for (sql in listOf(
                    "CREATE INDEX idx_trips_route ON trips(route_id)",
                    "CREATE INDEX idx_trips_service ON trips(service_id)",
                    "CREATE INDEX idx_conn_dep ON connections(dep)",
                    "CREATE INDEX idx_conn_service_dep ON connections(service_id, dep)",
                    "CREATE INDEX idx_conn_trip ON connections(trip_id)",
                    "CREATE INDEX idx_conn_from_dep ON connections(from_stop, dep)",
                    "CREATE INDEX idx_conn_from_service_dep ON connections(from_stop, service_id, dep)",
                    "CREATE INDEX idx_dep_stop_service_dep ON departures(stop_id, service_id, dep)",
                    "CREATE INDEX idx_dep_stop_dep ON departures(stop_id, dep)",
                )) db.execSQL(sql)
                db.execSQL("ANALYZE")
                db.setTransactionSuccessful()
            } finally {
                db.endTransaction()
            }
            report(88, "compacting")
            db.execSQL("VACUUM")
        } finally {
            db.close()
        }
    }

    private fun verify(dbFile: File) {
        val db = SQLiteDatabase.openDatabase(dbFile.absolutePath, null, SQLiteDatabase.OPEN_READONLY)
        try {
            db.rawQuery("PRAGMA integrity_check", null).use { c ->
                if (!c.moveToFirst() || c.getString(0) != "ok") throw IOException("integrity_check falhou")
            }
            for (table in listOf("stops", "routes", "trips", "connections", "departures")) {
                db.rawQuery("SELECT count(*) FROM $table", null).use { c ->
                    if (!c.moveToFirst() || c.getLong(0) == 0L) throw IOException("tabela vazia: $table")
                }
            }
        } finally {
            db.close()
        }
    }

    private fun swap() {
        if (databaseFile.exists() && !databaseFile.renameTo(bakDb)) throw IOException("não foi possível preservar a base atual")
        if (!tmpDb.renameTo(databaseFile)) {
            bakDb.renameTo(databaseFile) // rollback
            throw IOException("não foi possível instalar a nova base")
        }
        bakDb.delete()
    }

    private fun eachRow(entry: InputStream, onRow: (Map<String, Int>, List<String>) -> Unit) {
        val reader = BufferedReader(InputStreamReader(entry, Charsets.UTF_8), 1 shl 16)
        val header = reader.readLine() ?: return
        val idx = HashMap<String, Int>()
        parseCsvLine(header.removePrefix("\uFEFF")).forEachIndexed { i, h -> idx[h.trim()] = i }
        while (true) {
            val line = reader.readLine() ?: break
            if (line.isEmpty()) continue
            onRow(idx, parseCsvLine(line))
        }
    }

    companion object {
        const val GTFS_URL = "https://s3.amazonaws.com/mobilibus-uploads/gtfs/GTFSBHTRANS.zip"
        private const val DATABASE = "bhbusao.sqlite"

        /** RFC 4180 subset: comma separated, double-quoted fields, "" escapes a quote. */
        fun parseCsvLine(line: String): List<String> {
            val out = ArrayList<String>()
            val sb = StringBuilder()
            var inQuotes = false
            var i = 0
            while (i < line.length) {
                val ch = line[i]
                if (inQuotes) {
                    if (ch == '"') {
                        if (i + 1 < line.length && line[i + 1] == '"') { sb.append('"'); i++ } else inQuotes = false
                    } else sb.append(ch)
                } else {
                    when (ch) {
                        '"' -> inQuotes = true
                        ',' -> { out.add(sb.toString()); sb.setLength(0) }
                        else -> sb.append(ch)
                    }
                }
                i++
            }
            out.add(sb.toString())
            return out
        }

        /** GTFS time "HH:MM:SS" (hours may exceed 23 for after-midnight service) to seconds. */
        fun parseGtfsTime(value: String?): Int? {
            val v = value?.trim() ?: return null
            if (v.isEmpty()) return null
            val parts = v.split(':')
            if (parts.size != 3) return null
            val h = parts[0].toIntOrNull() ?: return null
            val m = parts[1].toIntOrNull() ?: return null
            val s = parts[2].toIntOrNull() ?: return null
            return h * 3600 + m * 60 + s
        }

        private fun List<String>.at(idx: Map<String, Int>, col: String): String? {
            val i = idx[col] ?: return null
            if (i >= size) return null
            return this[i].trim().ifEmpty { null }
        }

        private fun bindText(st: SQLiteStatement, i: Int, v: String?) {
            if (v == null) st.bindNull(i) else st.bindString(i, v)
        }

        private fun bindInt(st: SQLiteStatement, i: Int, v: Int?) {
            if (v == null) st.bindNull(i) else st.bindLong(i, v.toLong())
        }

        private fun bindDouble(st: SQLiteStatement, i: Int, v: Double?) {
            if (v == null) st.bindNull(i) else st.bindDouble(i, v)
        }
    }
}
