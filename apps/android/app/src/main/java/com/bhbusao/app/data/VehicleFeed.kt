package com.bhbusao.app.data

import org.json.JSONArray
import org.json.JSONObject
import java.util.Calendar
import java.util.TimeZone

data class LiveVehicle(
    val id: String,
    val lineCode: String?,
    val line: String?,
    val lineName: String?,
    val lat: Double,
    val lon: Double,
    val bearing: Double?,
    val speedKmh: Double?,
    val reportedAt: Long,
    val ageSec: Long,
    val freshness: String,
)

/**
 * Normalizes the official PBH real-time feed (JSON, `?param=D`) for the map.
 * Mirrors packages/core/src/data/pbh.ts: records outside Belo Horizonte or older
 * than 10 minutes are dropped, the newest record per vehicle wins, and NL is the
 * line code mapped through bhtrans_bdlinha (EV is never used as fallback).
 */
class VehicleFeed private constructor(
    val vehicles: List<LiveVehicle>,
    val available: Boolean,
    val stale: Boolean,
    val fetchedAt: Long,
    val error: String?,
) {

    fun toJson(): String {
        val arr = JSONArray()
        for (v in vehicles) {
            arr.put(JSONObject().apply {
                put("id", v.id)
                put("lineCode", v.lineCode ?: JSONObject.NULL)
                put("line", v.line ?: JSONObject.NULL)
                put("lineName", v.lineName ?: JSONObject.NULL)
                put("lat", v.lat)
                put("lon", v.lon)
                put("bearing", v.bearing ?: JSONObject.NULL)
                put("speedKmh", v.speedKmh ?: JSONObject.NULL)
                put("reportedAt", v.reportedAt)
                put("ageSec", v.ageSec)
                put("freshness", v.freshness)
            })
        }
        val newest = vehicles.map { it.reportedAt }.maxOrNull()
        return JSONObject().apply {
            put("vehicles", arr)
            put("available", available)
            put("count", vehicles.size)
            put("stale", stale)
            put("fetchedAt", fetchedAt)
            put("feed", newest?.let { formatHr(it) } ?: "none")
            put("error", error ?: JSONObject.NULL)
        }.toString()
    }

    companion object {
        private val BH = doubleArrayOf(-20.05, -19.78, -44.10, -43.85) // minLat, maxLat, minLon, maxLon

        fun normalize(envelopeJson: String, lineMap: Map<Int, Pair<String, String>>, now: Long): VehicleFeed {
            val env = try { JSONObject(envelopeJson) } catch (e: Exception) { JSONObject() }
            val stale = env.optBoolean("stale", true)
            val fetchedAt = env.optLong("fetchedAt", 0L)
            val data = env.optJSONArray("data") ?: JSONArray()
            val seen = HashMap<String, LiveVehicle>()
            for (i in 0 until data.length()) {
                val r = data.optJSONObject(i) ?: continue
                val v = parseRecord(r, lineMap, now) ?: continue
                val prev = seen[v.id]
                if (prev == null || prev.reportedAt < v.reportedAt) seen[v.id] = v
            }
            val list = seen.values.sortedBy { it.id }
            val available = list.isNotEmpty() && !stale
            return VehicleFeed(
                list, available, stale, fetchedAt,
                if (list.isEmpty()) "source_unavailable" else null,
            )
        }

        private fun parseRecord(r: JSONObject, lineMap: Map<Int, Pair<String, String>>, now: Long): LiveVehicle? {
            val lat = num(r, "LT") ?: return null
            val lon = num(r, "LG") ?: return null
            if (lat < BH[0] || lat > BH[1] || lon < BH[2] || lon > BH[3]) return null
            val id = r.optString("NV", "").trim()
            if (id.isEmpty()) return null
            val reportedAt = parseHr(r.optString("HR", null)) ?: return null
            val age = now - reportedAt
            if (age > 10 * 60_000 || age < -60_000) return null
            val nl = r.optString("NL", "").trim()
            val conv = nl.toIntOrNull()?.let { lineMap[it] }
            return LiveVehicle(
                id = id,
                lineCode = nl.ifEmpty { null },
                line = conv?.first,
                lineName = conv?.second,
                lat = lat,
                lon = lon,
                bearing = num(r, "DG"),
                speedKmh = num(r, "VL"),
                reportedAt = reportedAt,
                ageSec = age / 1000,
                freshness = freshnessFor(age),
            )
        }

        private fun num(o: JSONObject, key: String): Double? {
            if (!o.has(key) || o.isNull(key)) return null
            return o.optString(key, "").trim().replace(',', '.').toDoubleOrNull()
        }

        /** HR is yyyyMMddHHmmss in America/Sao_Paulo (fixed -03:00, DST abolished). */
        fun parseHr(hr: String?): Long? {
            val v = hr?.trim() ?: return null
            if (!Regex("""\d{14}""").matches(v)) return null
            val cal = Calendar.getInstance(TimeZone.getTimeZone("GMT-3"))
            cal.clear()
            cal.set(
                v.substring(0, 4).toInt(), v.substring(4, 6).toInt() - 1, v.substring(6, 8).toInt(),
                v.substring(8, 10).toInt(), v.substring(10, 12).toInt(), v.substring(12, 14).toInt(),
            )
            return cal.timeInMillis
        }

        fun freshnessFor(ageMs: Long): String = when {
            ageMs < 0 -> "invalid"
            ageMs <= 2 * 60_000 -> "current"
            ageMs <= 5 * 60_000 -> "delayed"
            ageMs <= 10 * 60_000 -> "stale"
            else -> "unavailable"
        }

        private fun formatHr(epochMs: Long): String {
            val cal = Calendar.getInstance(TimeZone.getTimeZone("GMT-3")).apply { timeInMillis = epochMs }
            return "%04d%02d%02d%02d%02d%02d".format(
                cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH),
                cal.get(Calendar.HOUR_OF_DAY), cal.get(Calendar.MINUTE), cal.get(Calendar.SECOND),
            )
        }
    }
}
