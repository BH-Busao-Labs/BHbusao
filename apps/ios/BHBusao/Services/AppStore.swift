import Foundation

@MainActor
final class AppStore: ObservableObject {
    @Published private(set) var vehicles: [PbhVehicle] = []
    @Published private(set) var lines: [LineConversion] = []
    @Published private(set) var favorites: Set<String> = []
    @Published private(set) var lastUpdate: Date?
    @Published private(set) var isLoading = false
    @Published var errorMessage: String?
    /// Local GTFS base lifecycle: the UI is only usable when this is `.ready`.
    @Published private(set) var gtfsState: GtfsState = .preparing

    private let api = ApiClient()
    private let cache = CacheStore()
    private let provisioner = GtfsProvisioner()
    private var gtfs: GtfsDatabase?

    /// Opens the existing base or provisions it (official GTFS) with real progress.
    func bootstrapGtfs() async {
        if gtfs != nil { gtfsState = .ready; return }
        if let db = GtfsDatabase.open(provisioner.databaseURL), db.schemaIsValid() {
            gtfs = db
            gtfsState = .ready
            return
        }
        gtfsState = .preparing
        if Self.isUiTest && Self.uiTestGtfsURL == nil && Self.uiTestGtfsData == nil {
            let hasEnv = ProcessInfo.processInfo.environment["BHBUSAO_UI_TEST_GTFS_B64"] != nil
            gtfsState = .failed("Fixture de UI test ausente (env=\(hasEnv))")
            return
        }
        do {
            let progress: (Int, String) -> Void = { [weak self] pct, msg in
                Task { @MainActor [weak self] in
                    self?.gtfsState = .provisioning(pct, msg)
                }
            }
            if let data = Self.uiTestGtfsData {
                try await provisioner.provision(sourceZipData: data, progress: progress)
            } else {
                try await provisioner.provision(sourceZip: Self.uiTestGtfsURL, progress: progress)
            }
            guard let db = GtfsDatabase.open(provisioner.databaseURL), db.schemaIsValid() else {
                gtfsState = .failed("Base importada ilegível")
                return
            }
            gtfs = db
            gtfsState = .ready
        } catch is CancellationError {
            gtfsState = .failed("Provisionamento cancelado")
        } catch {
            gtfsState = .failed(error.localizedDescription)
        }
    }

    func searchStops(_ query: String) -> [StopRow] {
        let q = query.trimmingCharacters(in: .whitespaces)
        guard q.count >= 2 else { return [] }
        return gtfs?.searchStops(q, limit: 20) ?? []
    }

    func stop(_ id: String) -> StopRow? { gtfs?.stop(id: id) }

    /// Plans with the on-device SQLite base (same calendar rules as departures).
    func planTrip(origin: String, destination: String, date: String, departureSec: Int, maxRides: Int = 4) -> TripPlanResult? {
        guard let gtfs else { return nil }
        let services = gtfs.activeServices(date: date)
        guard !services.isEmpty else { return nil }
        let provider = PlannerSQLiteProvider(gtfs: gtfs, services: services)
        guard let journey = PlanCore.planJourney(
            provider: provider, origin: origin, destination: destination,
            departureSec: departureSec, maxRides: maxRides
        ) else { return nil }
        let legs = journey.legs.map { l in
            PlannedLegDetail(
                leg: l,
                route: gtfs.tripRoute(tripId: l.tripId),
                boardStopName: gtfs.stopName(stopId: l.boardStop),
                alightStopName: gtfs.stopName(stopId: l.alightStop)
            )
        }
        return TripPlanResult(legs: legs, arrivalSec: journey.arrivalSec, transfers: journey.transfers, services: services)
    }

    func nextDepartures(stopId: String, date: String, timeSec: Int, limit: Int = 15) -> [DepartureRow] {
        guard let gtfs else { return [] }
        let services = gtfs.activeServices(date: date)
        guard !services.isEmpty else { return [] }
        return gtfs.departures(stopId: stopId, afterSec: timeSec, services: services, limit: limit)
    }

    // MARK: - BRT date/time helpers (America/Sao_Paulo, fixed -03:00)

    static let brt: TimeZone = TimeZone(secondsFromGMT: -3 * 3600) ?? .current

    /// UI tests launch with `-uiTestGtfs`: bundled tiny GTFS archive, deterministic clock.
    static var isUiTest: Bool { ProcessInfo.processInfo.arguments.contains("-uiTestGtfs") }
    static var uiTestGtfsURL: URL? {
        isUiTest ? Bundle.main.url(forResource: "ios-ui-test-gtfs", withExtension: "zip") : nil
    }
    static var uiTestGtfsData: Data? {
        guard isUiTest, let b64 = ProcessInfo.processInfo.environment["BHBUSAO_UI_TEST_GTFS_B64"] else { return nil }
        return Data(base64Encoded: b64)
    }
    static var nowForUi: Date {
        guard isUiTest else { return Date() }
        var c = DateComponents(); c.year = 2026; c.month = 1; c.day = 5; c.hour = 9; c.minute = 30
        var cal = Calendar(identifier: .gregorian); cal.timeZone = brt
        return cal.date(from: c) ?? Date()
    }

    static func brtDateString(_ d: Date = Date()) -> String {
        let f = DateFormatter(); f.timeZone = brt; f.dateFormat = "yyyyMMdd"
        return f.string(from: d)
    }

    static func brtTimeString(_ d: Date = Date()) -> String {
        let f = DateFormatter(); f.timeZone = brt; f.dateFormat = "HH:mm"
        return f.string(from: d)
    }

    static func seconds(fromHHmm s: String) -> Int? {
        let parts = s.split(separator: ":")
        guard parts.count == 2, let h = Int(parts[0]), let m = Int(parts[1]), h < 24, m < 60 else { return nil }
        return h * 3600 + m * 60
    }

    static func timeString(_ sec: Int) -> String {
        String(format: "%02d:%02d", (sec % 86400) / 3600, (sec % 3600) / 60)
    }

    init() {
        favorites = Set(UserDefaults.standard.stringArray(forKey: "favorites") ?? [])
        // Offline-first: show cached data immediately.
        if let cached = cache.loadVehicles() { vehicles = cached }
        if let cachedLines = cache.loadLines() { lines = cachedLines }
    }

    func refresh() async {
        guard !isLoading else { return }
        isLoading = true
        defer { isLoading = false }
        errorMessage = nil
        do {
            let fresh = try await api.fetchVehicles()
            if !fresh.isEmpty {
                vehicles = fresh
                cache.saveVehicles(fresh)
            }
        } catch {
            errorMessage = "Fonte de veículos indisponível: \(error.localizedDescription)"
        }
        do {
            if lines.isEmpty {
                let freshLines = try await api.fetchLines()
                lines = freshLines
                cache.saveLines(freshLines)
            }
        } catch {
            errorMessage = "Tabela de linhas indisponível: \(error.localizedDescription)"
        }
        lastUpdate = .now
    }

    func line(for vehicle: PbhVehicle) -> LineConversion? {
        lines.first { String($0.nl) == vehicle.nl }
    }

    func toggleFavorite(_ id: String) {
        if favorites.contains(id) { favorites.remove(id) } else { favorites.insert(id) }
        UserDefaults.standard.set(Array(favorites), forKey: "favorites")
    }

    func searchLines(_ query: String) -> [LineConversion] {
        guard !query.isEmpty else { return Array(lines.prefix(50)) }
        let q = query.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pt_BR"))
        return lines.filter {
            $0.line.localizedCaseInsensitiveContains(q) ||
            $0.name.folding(options: [.diacriticInsensitive, .caseInsensitive], locale: Locale(identifier: "pt_BR")).contains(q)
        }.prefix(50).map { $0 }
    }
}

enum GtfsState: Equatable {
    case preparing
    case provisioning(Int, String)
    case ready
    case failed(String)
}

struct PlannedLegDetail: Identifiable {
    let id = UUID()
    let leg: PlannedLeg
    let route: TripRoute?
    let boardStopName: String?
    let alightStopName: String?
}

struct TripPlanResult {
    let legs: [PlannedLegDetail]
    let arrivalSec: Int
    let transfers: Int
    let services: Set<String>
}

/// File-based cache in Application Support (sandbox-safe).
struct CacheStore {
    private let dir: URL = {
        let base = FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
        let d = base.appendingPathComponent("BHbusao", isDirectory: true)
        try? FileManager.default.createDirectory(at: d, withIntermediateDirectories: true)
        return d
    }()

    func saveVehicles(_ v: [PbhVehicle]) {
        if let data = try? JSONEncoder().encode(v) {
            try? data.write(to: dir.appendingPathComponent("vehicles.json"), options: .atomic)
        }
    }

    func loadVehicles() -> [PbhVehicle]? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("vehicles.json")) else { return nil }
        return try? JSONDecoder().decode([PbhVehicle].self, from: data)
    }

    func saveLines(_ v: [LineConversion]) {
        if let data = try? JSONEncoder().encode(v) {
            try? data.write(to: dir.appendingPathComponent("lines.json"), options: .atomic)
        }
    }

    func loadLines() -> [LineConversion]? {
        guard let data = try? Data(contentsOf: dir.appendingPathComponent("lines.json")) else { return nil }
        return try? JSONDecoder().decode([LineConversion].self, from: data)
    }
}
