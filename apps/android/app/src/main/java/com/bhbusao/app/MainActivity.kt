package com.bhbusao.app

import android.os.Bundle
import androidx.appcompat.app.AppCompatActivity

class MainActivity : AppCompatActivity() {
    private val server = LocalServer(8080)
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        server.startServer()
    }
    override fun onDestroy() {
        server.stopServer()
        super.onDestroy()
    }
}
