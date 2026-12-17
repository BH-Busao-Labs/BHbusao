package com.bhbusao.app.data

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.net.HttpURLConnection
import java.net.URL

/**
 * Fetches official PBH/SUMOB public data and keeps the last valid base on disk.
 * A failed or partial fetch never destroys the cached copy.
 */
class TransportRepository(context: Context) {

    private val dir = File(context.filesDir, "pbh").apply { mkdirs() }
    private val vehiclesFile = File(dir, "vehicles.json")
    private val linesFile = File(dir, "lines.json")

    /** Returns a JSON envelope: {"source","fetchedAt","stale","data"}. */
    @Synchronized
    fun vehicles(): String = envelope(
        url = VEHICLES_URL,
        cache = vehiclesFile,
        transform = { it }, // already JSON
    )

    @Synchronized
    fun lines(): String = envelope(
        url = LINES_URL,
        cache = linesFile,
        transform = ::csvToJson,
    )

    /** NL -> (public line, name) from the cached bhtrans_bdlinha conversion; empty when absent. */
    fun lineMap(): Map<Int, Pair<String, String>> {
        if (!linesFile.exists()) return emptyMap()
        val out = HashMap<Int, Pair<String, String>>()
        try {
            val arr = JSONArray(linesFile.readText())
            for (i in 0 until arr.length()) {
                val o = arr.optJSONObject(i) ?: continue
                val nl = o.optInt("nl", -1)
                if (nl >= 0) out[nl] = o.optString("line") to o.optString("name")
            }
        } catch (e: Exception) {
            return emptyMap()
        }
        return out
    }

    private fun envelope(url: String, cache: File, transform: (String) -> String): String {
        val fetched = try {
            val body = httpGet(url)
            val converted = transform(body)
            // Validate before replacing the cache (atomic update).
            JSONObject().put("data", JSONArray(converted))
            val tmp = File(cache.parentFile, cache.name + ".tmp")
            tmp.writeText(converted)
            if (!tmp.renameTo(cache)) { tmp.copyTo(cache, overwrite = true); tmp.delete() }
            true
        } catch (e: Exception) {
            false
        }
        val data = if (cache.exists()) cache.readText() else "[]"
        return JSONObject()
            .put("source", "pbh-sumob")
            .put("url", url)
            .put("fetchedAt", cache.lastModified())
            .put("stale", !fetched)
            .put("data", JSONArray(data))
            .toString()
    }

    private fun httpGet(url: String): String {
        val conn = URL(url).openConnection() as HttpURLConnection
        conn.connectTimeout = 15_000
        conn.readTimeout = 20_000
        conn.setRequestProperty("User-Agent", "BHBusao/0.1 (Android; +https://github.com/BH-Busao-Labs/BHbusao)")
        conn.setRequestProperty("Accept", "*/*")
        return try {
            if (conn.responseCode != 200) throw IllegalStateException("HTTP ${conn.responseCode}")
            val bytes = conn.inputStream.use { it.readBytes() }
            if (bytes.size > MAX_BYTES) throw IllegalStateException("payload too large")
            String(bytes, Charsets.UTF_8)
        } finally {
            conn.disconnect()
        }
    }

    companion object {
        const val VEHICLES_URL = "https://temporeal.pbh.gov.br/?param=D"
        const val LINES_URL =
            "https://ckan.pbh.gov.br/dataset/730aaa4b-d14c-4755-aed6-433cb0ad9430/resource/150bddd0-9a2c-4731-ade9-54aa56717fb6/download/bhtrans_bdlinha.csv"
        const val MAX_BYTES = 20 * 1024 * 1024

        /** bhtrans_bdlinha.csv is ISO-8859-1 `NumeroLinha;Linha;Nome`. */
        fun csvToJson(csv: String): String {
            val out = JSONArray()
            csv.split("\n").drop(1).forEach { row ->
                val cols = row.trim().split(";")
                if (cols.size >= 3) {
                    cols[0].trim().toIntOrNull()?.let { nl ->
                        out.put(JSONObject().put("nl", nl).put("line", cols[1].trim()).put("name", cols[2].trim()))
                    }
                }
            }
            return out.toString()
        }
    }
}
