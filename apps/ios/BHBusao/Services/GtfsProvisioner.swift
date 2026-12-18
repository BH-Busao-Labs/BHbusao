import Compression
import CryptoKit
import Foundation
import SQLite3

/// Acquires the official GTFS base on first use, without any manual copy:
/// download -> SHA-256 -> ZIP validation -> streaming SQLite import ->
/// connections/departures materialization -> integrity check -> atomic swap
/// with rollback to the last valid base. The app never embeds the full base.
final class GtfsProvisioner {
    static let gtfsURL = URL(string: "https://s3.amazonaws.com/mobilibus-uploads/gtfs/GTFSBHTRANS.zip")!

    let directory: URL
    var databaseURL: URL { directory.appendingPathComponent("bhbusao.sqlite") }
    private var zipURL: URL { directory.appendingPathComponent("GTFSBHTRANS.zip") }
    private var tmpURL: URL { directory.appendingPathComponent("bhbusao.sqlite.tmp") }
    private var bakURL: URL { directory.appendingPathComponent("bhbusao.sqlite.bak") }
    private var metaURL: URL { directory.appendingPathComponent("gtfs.json") }

    struct Meta: Codable {
        let schema: Int
        let source: String
        let sha256: String
        let importedAt: Date
        let sizeBytes: Int
    }

    init(directory: URL? = nil) {
        if let directory {
            self.directory = directory
            try? FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        } else {
            let fm = FileManager.default
            let appSupport = fm.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
                .appendingPathComponent("BHBusao/gtfs", isDirectory: true)
            do {
                try fm.createDirectory(at: appSupport, withIntermediateDirectories: true)
                self.directory = appSupport
            } catch {
                // Some simulator/test containers reject Application Support; Documents is
                // the same persistent sandbox and is used instead.
                let documents = fm.urls(for: .documentDirectory, in: .userDomainMask)[0]
                    .appendingPathComponent("BHBusao/gtfs", isDirectory: true)
                try? fm.createDirectory(at: documents, withIntermediateDirectories: true)
                self.directory = documents
            }
        }
    }

    func needsProvision() -> Bool { !FileManager.default.fileExists(atPath: databaseURL.path) }

    func meta() -> Meta? {
        guard let data = try? Data(contentsOf: metaURL) else { return nil }
        return try? JSONDecoder().decode(Meta.self, from: data)
    }

    func provision(sourceZip: URL? = nil, sourceZipData: Data? = nil, progress: @escaping (Int, String) -> Void = { _, _ in }) async throws {
        func report(_ p: Int, _ m: String) { progress(p, m) }
        try FileManager.default.createDirectory(at: directory, withIntermediateDirectories: true)
        try recover()
        report(0, sourceZipData != nil || sourceZip != nil ? "reading_archive" : "downloading")
        let sha: String
        if let sourceZipData {
            try? FileManager.default.removeItem(at: zipURL)
            try sourceZipData.write(to: zipURL, options: .atomic)
            sha = try Self.sha256(of: zipURL)
        } else if let sourceZip {
            try? FileManager.default.removeItem(at: zipURL)
            try FileManager.default.copyItem(at: sourceZip, to: zipURL)
            sha = try Self.sha256(of: zipURL)
        } else {
            sha = try await download()
        }
        try Task.checkCancellation()
        report(30, "validating")
        let zip = try ZipReader(url: zipURL)
        try validate(zip)
        try? FileManager.default.removeItem(at: tmpURL)
        report(35, "importing")
        try importZip(zip, sha256: sha, report: report)
        try Task.checkCancellation()
        report(90, "verifying")
        try verify()
        try swap()
        let size = (try? FileManager.default.attributesOfItem(atPath: databaseURL.path))?[.size] as? Int ?? 0
        let meta = Meta(
            schema: 1, source: Self.gtfsURL.absoluteString, sha256: sha,
            importedAt: Date(), sizeBytes: size
        )
        try JSONEncoder().encode(meta).write(to: metaURL, options: .atomic)
        try? FileManager.default.removeItem(at: zipURL)
        report(100, "ready")
    }

    /// Restores the last valid base after an interrupted swap; drops stale temp files.
    private func recover() throws {
        let fm = FileManager.default
        if !fm.fileExists(atPath: databaseURL.path), fm.fileExists(atPath: bakURL.path) {
            try fm.moveItem(at: bakURL, to: databaseURL)
        }
        try? fm.removeItem(at: bakURL)
        try? fm.removeItem(at: tmpURL)
    }

    private func download() async throws -> String {
        let (tmp, response) = try await URLSession.shared.download(from: Self.gtfsURL)
        guard let http = response as? HTTPURLResponse, http.statusCode == 200 else {
            throw ZipError.invalidArchive
        }
        try? FileManager.default.removeItem(at: zipURL)
        try FileManager.default.moveItem(at: tmp, to: zipURL)
        return try Self.sha256(of: zipURL)
    }

    /// Streaming SHA-256 of a file (no full-file copy in memory).
    static func sha256(of url: URL) throws -> String {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var hasher = SHA256()
        while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty { hasher.update(data: chunk) }
        return hasher.finalize().map { String(format: "%02x", $0) }.joined()
    }

    private func validate(_ zip: ZipReader) throws {
        let required = ["routes.txt", "trips.txt", "stops.txt", "stop_times.txt"]
        for name in required where zip.entries[name] == nil { throw ZipError.missing(name) }
        if zip.entries["calendar.txt"] == nil && zip.entries["calendar_dates.txt"] == nil {
            throw ZipError.missing("calendar.txt/calendar_dates.txt")
        }
    }

    private func importZip(_ zip: ZipReader, sha256: String, report: (Int, String) -> Void) throws {
        let work = directory.appendingPathComponent("work", isDirectory: true)
        try? FileManager.default.removeItem(at: work)
        try FileManager.default.createDirectory(at: work, withIntermediateDirectories: true)
        defer { try? FileManager.default.removeItem(at: work) }

        let needed = ["routes.txt", "stops.txt", "trips.txt", "calendar.txt", "calendar_dates.txt", "stop_times.txt"]
        for name in needed {
            guard let entry = zip.entries[name] else { continue }
            let out = work.appendingPathComponent(entry.name.split(separator: "/").last.map(String.init) ?? name)
            try zip.extract(name, to: out)
        }

        let w = try SQLiteWriter(url: tmpURL)
        try w.exec("PRAGMA journal_mode = OFF")
        try w.exec("PRAGMA synchronous = OFF")
        try w.exec("PRAGMA temp_store = MEMORY")
        for sql in [
            "CREATE TABLE routes (route_id TEXT PRIMARY KEY, short_name TEXT, long_name TEXT, route_type TEXT)",
            "CREATE TABLE stops (stop_id TEXT PRIMARY KEY, code TEXT, name TEXT, lat REAL, lon REAL)",
            "CREATE TABLE trips (trip_id TEXT PRIMARY KEY, route_id TEXT, service_id TEXT, headsign TEXT, direction INTEGER, shape_id TEXT)",
            "CREATE TABLE stop_times (trip_id TEXT, stop_id TEXT, seq INTEGER, arrival INTEGER, departure INTEGER)",
            "CREATE TABLE calendar (service_id TEXT PRIMARY KEY, mon INT, tue INT, wed INT, thu INT, fri INT, sat INT, sun INT, start TEXT, end TEXT)",
            "CREATE TABLE calendar_dates (service_id TEXT, date TEXT, exception INT)",
            "CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT)",
        ] { try w.exec(sql) }

        try w.exec("BEGIN")
        do {
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("routes.txt").path) {
                let st = try w.prepare("INSERT OR REPLACE INTO routes VALUES (?,?,?,?)")
                defer { sqlite3_finalize(st) }
                try readCsv(work.appendingPathComponent("routes.txt")) { row in
                    w.bindText(st, 1, row["route_id"])
                    w.bindText(st, 2, row["route_short_name"])
                    w.bindText(st, 3, row["route_long_name"])
                    w.bindText(st, 4, row["route_type"])
                    try w.step(st)
                }
            }
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("stops.txt").path) {
                let st = try w.prepare("INSERT OR REPLACE INTO stops VALUES (?,?,?,?,?)")
                defer { sqlite3_finalize(st) }
                try readCsv(work.appendingPathComponent("stops.txt")) { row in
                    w.bindText(st, 1, row["stop_id"])
                    w.bindText(st, 2, row["stop_code"])
                    w.bindText(st, 3, row["stop_name"])
                    w.bindDouble(st, 4, row["stop_lat"].flatMap(Double.init))
                    w.bindDouble(st, 5, row["stop_lon"].flatMap(Double.init))
                    try w.step(st)
                }
            }
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("trips.txt").path) {
                let st = try w.prepare("INSERT OR REPLACE INTO trips VALUES (?,?,?,?,?,?)")
                defer { sqlite3_finalize(st) }
                try readCsv(work.appendingPathComponent("trips.txt")) { row in
                    w.bindText(st, 1, row["trip_id"])
                    w.bindText(st, 2, row["route_id"])
                    w.bindText(st, 3, row["service_id"])
                    w.bindText(st, 4, row["trip_headsign"])
                    w.bindInt(st, 5, Int(row["direction_id"] ?? "") ?? 0)
                    w.bindText(st, 6, row["shape_id"])
                    try w.step(st)
                }
            }
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("calendar.txt").path) {
                let st = try w.prepare("INSERT OR REPLACE INTO calendar VALUES (?,?,?,?,?,?,?,?,?,?)")
                defer { sqlite3_finalize(st) }
                try readCsv(work.appendingPathComponent("calendar.txt")) { row in
                    w.bindText(st, 1, row["service_id"])
                    w.bindInt(st, 2, Int(row["monday"] ?? "") ?? 0)
                    w.bindInt(st, 3, Int(row["tuesday"] ?? "") ?? 0)
                    w.bindInt(st, 4, Int(row["wednesday"] ?? "") ?? 0)
                    w.bindInt(st, 5, Int(row["thursday"] ?? "") ?? 0)
                    w.bindInt(st, 6, Int(row["friday"] ?? "") ?? 0)
                    w.bindInt(st, 7, Int(row["saturday"] ?? "") ?? 0)
                    w.bindInt(st, 8, Int(row["sunday"] ?? "") ?? 0)
                    w.bindText(st, 9, row["start_date"])
                    w.bindText(st, 10, row["end_date"])
                    try w.step(st)
                }
            }
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("calendar_dates.txt").path) {
                let st = try w.prepare("INSERT INTO calendar_dates VALUES (?,?,?)")
                defer { sqlite3_finalize(st) }
                try readCsv(work.appendingPathComponent("calendar_dates.txt")) { row in
                    w.bindText(st, 1, row["service_id"])
                    w.bindText(st, 2, row["date"])
                    w.bindInt(st, 3, Int(row["exception_type"] ?? "") ?? 0)
                    try w.step(st)
                }
            }
            if FileManager.default.fileExists(atPath: work.appendingPathComponent("stop_times.txt").path) {
                let st = try w.prepare("INSERT INTO stop_times VALUES (?,?,?,?,?)")
                defer { sqlite3_finalize(st) }
                var rows = 0
                try readCsv(work.appendingPathComponent("stop_times.txt")) { row in
                    w.bindText(st, 1, row["trip_id"])
                    w.bindText(st, 2, row["stop_id"])
                    w.bindInt(st, 3, Int(row["stop_sequence"] ?? "") ?? 0)
                    w.bindInt(st, 4, Self.parseGtfsTime(row["arrival_time"]))
                    w.bindInt(st, 5, Self.parseGtfsTime(row["departure_time"]))
                    try w.step(st)
                    rows += 1
                    if rows % 250_000 == 0 {
                        report(min(75, 35 + rows / 500_000), "importing stop_times: \(rows)")
                        try Task.checkCancellation()
                    }
                }
            }
            try w.exec("INSERT INTO meta VALUES ('sha256', '\(sha256)'), ('source', '\(Self.gtfsURL.absoluteString)')")
            try w.exec("COMMIT")
        } catch {
            try? w.exec("ROLLBACK")
            throw error
        }

        report(78, "materializing connections")
        try w.exec("CREATE INDEX idx_st_on_trip ON stop_times(trip_id, seq)")
        try w.exec(
            "CREATE TABLE connections (trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, from_stop TEXT, to_stop TEXT, dep INTEGER, arr INTEGER)"
        )
        try w.exec(
            """
            INSERT INTO connections
            SELECT st.trip_id, t.service_id, t.route_id, t.direction, st.stop_id, nx.stop_id, st.departure, nx.arrival
            FROM stop_times st
            JOIN trips t ON t.trip_id = st.trip_id
            JOIN stop_times nx ON nx.trip_id = st.trip_id AND nx.seq = (
              SELECT MIN(n2.seq) FROM stop_times n2 WHERE n2.trip_id = st.trip_id AND n2.seq > st.seq
            )
            WHERE st.departure IS NOT NULL AND nx.arrival IS NOT NULL AND nx.arrival >= st.departure
            """
        )
        report(84, "materializing departures")
        try w.exec(
            "CREATE TABLE departures (stop_id TEXT, trip_id TEXT, service_id TEXT, route_id TEXT, direction INTEGER, headsign TEXT, dep INTEGER, seq INTEGER)"
        )
        try w.exec(
            """
            INSERT INTO departures
            SELECT st.stop_id, st.trip_id, t.service_id, t.route_id, t.direction, t.headsign, st.departure, st.seq
            FROM stop_times st JOIN trips t ON t.trip_id = st.trip_id
            WHERE st.departure IS NOT NULL
            """
        )
        try w.exec("DROP TABLE stop_times")
        for sql in [
            "CREATE INDEX idx_trips_route ON trips(route_id)",
            "CREATE INDEX idx_trips_service ON trips(service_id)",
            "CREATE INDEX idx_conn_dep ON connections(dep)",
            "CREATE INDEX idx_conn_service_dep ON connections(service_id, dep)",
            "CREATE INDEX idx_conn_trip ON connections(trip_id)",
            "CREATE INDEX idx_conn_from_dep ON connections(from_stop, dep)",
            "CREATE INDEX idx_conn_from_service_dep ON connections(from_stop, service_id, dep)",
            "CREATE INDEX idx_dep_stop_service_dep ON departures(stop_id, service_id, dep)",
            "CREATE INDEX idx_dep_stop_dep ON departures(stop_id, dep)",
        ] { try w.exec(sql) }
        try w.exec("ANALYZE")
        report(88, "compacting")
        try w.exec("VACUUM")
        try w.close()
    }

    private func verify() throws {
        guard let db = GtfsDatabase.open(tmpURL) else { throw ZipError.invalidArchive }
        defer { db.close() }
        guard db.integrityOk() else {
            throw NSError(domain: "BHBusao", code: 10, userInfo: [NSLocalizedDescriptionKey: "Base importada corrompida (integrity_check)"])
        }
        let counts = db.counts()
        for table in ["stops", "routes", "trips", "connections", "departures"]
        where (counts[table] ?? 0) == 0 {
            throw NSError(domain: "BHBusao", code: 11, userInfo: [NSLocalizedDescriptionKey: "Base importada sem dados em \(table)"])
        }
    }

    private func swap() throws {
        let fm = FileManager.default
        if fm.fileExists(atPath: databaseURL.path) {
            try? fm.removeItem(at: bakURL)
            try fm.moveItem(at: databaseURL, to: bakURL)
        }
        do {
            try fm.moveItem(at: tmpURL, to: databaseURL)
        } catch {
            if fm.fileExists(atPath: bakURL.path) { try? fm.moveItem(at: bakURL, to: databaseURL) }
            throw error
        }
        try? fm.removeItem(at: bakURL)
    }

    // MARK: - CSV helpers (testable on the simulator)

    static func parseCsvLine(_ line: String) -> [String] {
        var out: [String] = []
        var field = ""
        var inQuotes = false
        var i = line.startIndex
        while i < line.endIndex {
            let ch = line[i]
            if inQuotes {
                if ch == "\"" {
                    let next = line.index(after: i)
                    if next < line.endIndex && line[next] == "\"" {
                        field.append("\"")
                        i = next
                    } else {
                        inQuotes = false
                    }
                } else {
                    field.append(ch)
                }
            } else if ch == "\"" {
                inQuotes = true
            } else if ch == "," {
                out.append(field)
                field = ""
            } else {
                field.append(ch)
            }
            i = line.index(after: i)
        }
        out.append(field)
        return out
    }

    /// GTFS "HH:MM:SS" (hours may exceed 23) to seconds since service-day start.
    static func parseGtfsTime(_ value: String?) -> Int? {
        guard let v = value?.trimmingCharacters(in: .whitespaces), !v.isEmpty else { return nil }
        let parts = v.split(separator: ":")
        guard parts.count == 3, let h = Int(parts[0]), let m = Int(parts[1]), let s = Int(parts[2]) else { return nil }
        return h * 3600 + m * 60 + s
    }

    /// Streams a CSV file line by line; stop_times.txt is far too large to load fully.
    private func readCsv(_ url: URL, _ body: ([String: String]) throws -> Void) throws {
        let handle = try FileHandle(forReadingFrom: url)
        defer { try? handle.close() }
        var buffer = Data()
        var header: [String]?
        while let chunk = try handle.read(upToCount: 1 << 20), !chunk.isEmpty {
            buffer.append(chunk)
            while let nl = buffer.firstIndex(of: 0x0A) {
                let lineData = buffer[buffer.startIndex..<nl]
                buffer.removeSubrange(buffer.startIndex...nl)
                var line = String(decoding: lineData, as: UTF8.self)
                if line.hasSuffix("\r") { line.removeLast() }
                if header == nil {
                    header = Self.parseCsvLine(line.replacingOccurrences(of: "\u{FEFF}", with: ""))
                        .map { $0.trimmingCharacters(in: .whitespaces) }
                    continue
                }
                if line.isEmpty { continue }
                let values = Self.parseCsvLine(line)
                var row: [String: String] = [:]
                for (i, name) in header!.enumerated() where i < values.count {
                    let v = values[i].trimmingCharacters(in: .whitespaces)
                    if !v.isEmpty { row[name] = v }
                }
                try body(row)
            }
        }
    }
}

// MARK: - Minimal ZIP reader (no third-party dependency)

enum ZipError: LocalizedError {
    case invalidArchive
    case missing(String)
    case unsupported(String)

    var errorDescription: String? {
        switch self {
        case .invalidArchive: return "Arquivo GTFS inválido"
        case .missing(let name): return "Arquivo GTFS ausente: \(name)"
        case .unsupported(let what): return "Formato GTFS não suportado: \(what)"
        }
    }
}

struct ZipEntry {
    let name: String
    let method: Int
    let compressedSize: Int
    let uncompressedSize: Int
    let localOffset: Int
}

final class ZipReader {
    private let data: Data
    private(set) var entries: [String: ZipEntry] = [:]

    init(url: URL) throws {
        data = try Data(contentsOf: url, options: .mappedIfSafe)
        guard let eocd = Self.findEOCD(data) else { throw ZipError.invalidArchive }
        let count = Self.u16(data, eocd + 10)
        var offset = Self.u32(data, eocd + 16)
        for _ in 0..<count {
            guard Self.u32(data, offset) == 0x02014b50 else { throw ZipError.invalidArchive }
            let method = Self.u16(data, offset + 10)
            let comp = Self.u32(data, offset + 20)
            let uncomp = Self.u32(data, offset + 24)
            let nameLen = Self.u16(data, offset + 28)
            let extraLen = Self.u16(data, offset + 30)
            let commentLen = Self.u16(data, offset + 32)
            let local = Self.u32(data, offset + 42)
            if let name = String(data: data[(offset + 46)..<(offset + 46 + nameLen)], encoding: .utf8) {
                entries[name] = ZipEntry(
                    name: name, method: method, compressedSize: comp,
                    uncompressedSize: uncomp, localOffset: local
                )
            }
            offset += 46 + nameLen + extraLen + commentLen
        }
    }

    func extract(_ name: String, to url: URL) throws {
        guard let e = entries[name] else { throw ZipError.missing(name) }
        let lo = e.localOffset
        guard Self.u32(data, lo) == 0x04034b50 else { throw ZipError.invalidArchive }
        let start = lo + 30 + Self.u16(data, lo + 26) + Self.u16(data, lo + 28)
        guard start + e.compressedSize <= data.count else { throw ZipError.invalidArchive }
        let raw = Data(data[start..<(start + e.compressedSize)])
        FileManager.default.createFile(atPath: url.path, contents: nil)
        let handle = try FileHandle(forWritingTo: url)
        defer { try? handle.close() }
        switch e.method {
        case 0:
            try handle.write(contentsOf: raw)
        case 8:
            try inflate(raw, expected: e.uncompressedSize, to: handle)
        default:
            throw ZipError.unsupported("método \(e.method)")
        }
    }

    /// Streaming raw-DEFLATE inflate (ZIP uses RFC 1951, i.e. Compression's .zlib mode).
    private func inflate(_ raw: Data, expected: Int, to handle: FileHandle) throws {
        // C struct fields are non-optional: placeholder buffers, replaced before each process call.
        let initOut = UnsafeMutablePointer<UInt8>.allocate(capacity: 1)
        let initIn = UnsafeMutablePointer<UInt8>.allocate(capacity: 1)
        defer { initOut.deallocate(); initIn.deallocate() }
        var stream = compression_stream(
            dst_ptr: initOut, dst_size: 0,
            src_ptr: UnsafePointer(initIn), src_size: 0,
            state: nil
        )
        guard compression_stream_init(&stream, COMPRESSION_STREAM_DECODE, COMPRESSION_ZLIB) == COMPRESSION_STATUS_OK else {
            throw ZipError.invalidArchive
        }
        defer { compression_stream_destroy(&stream) }
        let outSize = 1 << 16
        let out = UnsafeMutablePointer<UInt8>.allocate(capacity: outSize)
        defer { out.deallocate() }

        try raw.withUnsafeBytes { (srcRaw: UnsafeRawBufferPointer) in
            guard let srcBase = srcRaw.bindMemory(to: UInt8.self).baseAddress else { return }
            var offset = 0
            var status = COMPRESSION_STATUS_OK
            while status == COMPRESSION_STATUS_OK {
                if stream.src_size == 0 && offset < srcRaw.count {
                    let chunk = min(1 << 16, srcRaw.count - offset)
                    stream.src_ptr = srcBase + offset
                    stream.src_size = chunk
                    offset += chunk
                }
                stream.dst_ptr = out
                stream.dst_size = outSize
                status = compression_stream_process(&stream, offset >= srcRaw.count ? Int32(COMPRESSION_STREAM_FINALIZE.rawValue) : 0)
                switch status {
                case COMPRESSION_STATUS_OK, COMPRESSION_STATUS_END:
                    let produced = outSize - stream.dst_size
                    if produced > 0 { try handle.write(contentsOf: Data(bytes: out, count: produced)) }
                default:
                    throw ZipError.invalidArchive
                }
            }
            guard status == COMPRESSION_STATUS_END else { throw ZipError.invalidArchive }
        }
    }

    private static func findEOCD(_ d: Data) -> Int? {
        guard d.count >= 22 else { return nil }
        var i = d.count - 22
        let lower = max(0, d.count - 22 - 65535)
        while i >= lower {
            if u32(d, i) == 0x06054b50 { return i }
            i -= 1
        }
        return nil
    }

    private static func u16(_ d: Data, _ o: Int) -> Int { Int(d[o]) | Int(d[o + 1]) << 8 }

    private static func u32(_ d: Data, _ o: Int) -> Int {
        Int(d[o]) | Int(d[o + 1]) << 8 | Int(d[o + 2]) << 16 | Int(d[o + 3]) << 24
    }
}

// MARK: - Small SQLite writer

private final class SQLiteWriter {
    private var db: OpaquePointer?

    private func err(_ what: String) -> Error {
        let code = db.map { Int(sqlite3_errcode($0)) } ?? -1
        let msg = db.map { String(cString: sqlite3_errmsg($0)) } ?? "banco indisponível"
        return NSError(domain: "BHBusaoSQLite", code: code, userInfo: [NSLocalizedDescriptionKey: "SQLite \(what): \(msg) (código \(code))"])
    }

    init(url: URL) throws {
        guard sqlite3_open_v2(url.path, &db, SQLITE_OPEN_READWRITE | SQLITE_OPEN_CREATE, nil) == SQLITE_OK else {
            throw err("open")
        }
    }

    deinit { if let db { sqlite3_close(db) } }

    func close() throws {
        guard sqlite3_close(db) == SQLITE_OK else { throw err("close") }
        db = nil
    }

    func exec(_ sql: String) throws {
        guard sqlite3_exec(db, sql, nil, nil, nil) == SQLITE_OK else {
            throw err("exec \(sql.prefix(80))")
        }
    }

    func prepare(_ sql: String) throws -> OpaquePointer {
        var stmt: OpaquePointer?
        guard sqlite3_prepare_v2(db, sql, -1, &stmt, nil) == SQLITE_OK, let s = stmt else {
            throw err("prepare \(sql.prefix(80))")
        }
        return s
    }

    func step(_ s: OpaquePointer) throws {
        guard sqlite3_step(s) == SQLITE_DONE else { throw err("step") }
        // The same prepared statement is reused for every CSV row.
        sqlite3_reset(s)
    }

    func bindText(_ s: OpaquePointer, _ i: Int32, _ v: String?) {
        if let v { sqlite3_bind_text(s, i, v, -1, unsafeBitCast(-1, to: sqlite3_destructor_type.self)) }
        else { sqlite3_bind_null(s, i) }
    }

    func bindInt(_ s: OpaquePointer, _ i: Int32, _ v: Int?) {
        if let v { sqlite3_bind_int(s, i, Int32(v)) } else { sqlite3_bind_null(s, i) }
    }

    func bindDouble(_ s: OpaquePointer, _ i: Int32, _ v: Double?) {
        if let v { sqlite3_bind_double(s, i, v) } else { sqlite3_bind_null(s, i) }
    }
}
