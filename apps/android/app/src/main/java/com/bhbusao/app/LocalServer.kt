package com.bhbusao.app

import fi.iki.elonen.NanoHTTPD
import java.io.IOException

class LocalServer(port: Int = 8080) : NanoHTTPD("127.0.0.1", port) {
    override fun serve(session: IHTTPSession): Response {
        val uri = session.uri
        return newFixedLengthResponse(Response.Status.OK, "application/json", "{\"status\":\"ok\",\"path\":\"$uri\"}")
    }

    fun startServer() {
        try { start(SOCKET_READ_TIMEOUT, false) } catch (e: IOException) { e.printStackTrace() }
    }

    fun stopServer() {
        stop()
    }
}
