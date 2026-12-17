package com.bhbusao.app.data

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

class GtfsProvisionerTest {

    @Test fun csvHandlesQuotesCommasAndEscapedQuotes() {
        assertEquals(
            listOf("a", "b,c", "d\"e", ""),
            GtfsProvisioner.parseCsvLine("""a,"b,c","d""e","""),
        )
        assertEquals(listOf("36000", "simple"), GtfsProvisioner.parseCsvLine("36000,simple"))
    }

    @Test fun gtfsTimeSupportsAfterMidnightOver24h() {
        assertEquals(3600, GtfsProvisioner.parseGtfsTime("01:00:00"))
        assertEquals(25 * 3600 + 10 * 60, GtfsProvisioner.parseGtfsTime("25:10:00"))
        assertNull(GtfsProvisioner.parseGtfsTime(""))
        assertNull(GtfsProvisioner.parseGtfsTime(null))
        assertNull(GtfsProvisioner.parseGtfsTime("bad"))
        assertNull(GtfsProvisioner.parseGtfsTime("12:00"))
    }
}
