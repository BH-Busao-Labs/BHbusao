package com.bhbusao.app

import androidx.test.ext.junit.runners.AndroidJUnit4
import com.bhbusao.app.security.Scope
import com.bhbusao.app.security.TokenStore
import org.junit.After
import org.junit.Assert.assertEquals
import org.junit.Assert.assertThrows
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import java.net.HttpURLConnection
import java.net.Inet4Address
import java.net.InetSocketAddress
import java.net.NetworkInterface
import java.net.Socket
import java.net.URL

@RunWith(AndroidJUnit4::class)
class LocalServerInstrumentedTest {

    private lateinit var store: TokenStore
    private lateinit var server: LocalServer
    private var port = 0

    @Before
    fun setUp() {
        store = TokenStore()
        server = LocalServer(tokenStore = store)
        server.startServer()
        port = server.boundPort
    }

    @After
    fun tearDown() {
        store.revokeAll()
        server.stopServer()
    }

    private fun request(
        path: String,
        token: String? = null,
        origin: String? = null,
        method: String = "GET",
    ): Int {
        val conn = URL("http://127.0.0.1:$port$path").openConnection() as HttpURLConnection
        conn.requestMethod = method
        token?.let { conn.setRequestProperty("Authorization", "Bearer $it") }
        origin?.let { conn.setRequestProperty("Origin", it) }
        val code = conn.responseCode
        (if (code < 400) conn.inputStream else conn.errorStream)?.close()
        conn.disconnect()
        return code
    }

    @Test
    fun healthIsPublic() = assertEquals(200, request("/health"))

    @Test
    fun protectedEndpointRequiresToken() = assertEquals(401, request("/transport/lines"))

    @Test
    fun validTokenWithScopeIsAccepted() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertEquals(200, request("/transport/lines", t.value))
    }

    @Test
    fun tokenWithoutRequiredScopeIsRejected() {
        val t = store.issue(setOf(Scope.GEO_READ))
        assertEquals(401, request("/transport/lines", t.value))
    }

    @Test
    fun revokedTokenIsRejected() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        store.revoke(t.value)
        assertEquals(401, request("/transport/lines", t.value))
    }

    @Test
    fun adminRevokeInvalidatesOtherTokens() {
        val admin = store.issue(setOf(Scope.ADMIN))
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertEquals(200, request("/admin/revoke", admin.value, method = "POST"))
        assertEquals(401, request("/transport/lines", t.value))
    }

    @Test
    fun rotateReturnsExpiryForAdmin() {
        val admin = store.issue(setOf(Scope.ADMIN))
        assertEquals(200, request("/admin/rotate", admin.value, method = "POST"))
        assertEquals(401, request("/admin/rotate", admin.value, method = "POST"))
    }

    @Test
    fun foreignOriginIsRejected() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertEquals(403, request("/transport/lines", t.value, origin = "https://evil.example"))
    }

    @Test
    fun loopbackOriginIsAccepted() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertEquals(200, request("/transport/lines", t.value, origin = server.loopbackOrigin))
    }

    @Test
    fun unknownRouteIsNotFound() {
        val t = store.issue(setOf(Scope.TRANSPORT_READ))
        assertEquals(404, request("/nope", t.value))
    }

    @Test
    fun serverIsNotReachableThroughLanAddress() {
        val lan = NetworkInterface.getNetworkInterfaces().toList()
            .flatMap { it.inetAddresses.toList() }
            .firstOrNull { !it.isLoopbackAddress && it is Inet4Address }
            ?: return
        assertThrows(Exception::class.java) {
            Socket().use { it.connect(InetSocketAddress(lan, port), 1500) }
        }
    }
}
