import Foundation

@MainActor
final class AppStore: ObservableObject {
    @Published private(set) var vehicles: [PbhVehicle] = []
    @Published private(set) var lines: [LineConversion] = []
    @Published private(set) var favorites: Set<String> = []
    @Published private(set) var lastUpdate: Date?
    @Published private(set) var isLoading = false
    @Published var errorMessage: String?

    private let api = ApiClient()
    private let cache = CacheStore()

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
