import Foundation

/// Raw vehicle record from the PBH realtime feed (?param=D, JSON).
struct PbhVehicle: Codable, Identifiable, Hashable {
    let nv: String
    let nl: String?
    let hr: String?
    let lt: String
    let lg: String
    let vl: String?
    let sv: String?
    let dt: String?

    var id: String { nv }
    var latitude: Double? { Double(lt.replacingOccurrences(of: ",", with: ".")) }
    var longitude: Double? { Double(lg.replacingOccurrences(of: ",", with: ".")) }
    var speedKmh: Double? { vl.flatMap { Double($0.replacingOccurrences(of: ",", with: ".")) } }

    /// PBH timestamp `yyyyMMddHHmmss` in America/Sao_Paulo (UTC-3).
    var reportedAt: Date? {
        guard let hr, hr.count == 14 else { return nil }
        let f = DateFormatter()
        f.dateFormat = "yyyyMMddHHmmss"
        f.timeZone = TimeZone(secondsFromGMT: -3 * 3600)
        return f.date(from: hr)
    }

    enum CodingKeys: String, CodingKey {
        case nv = "NV", nl = "NL", hr = "HR", lt = "LT", lg = "LG", vl = "VL", sv = "SV", dt = "DT"
    }
}

struct LineConversion: Codable, Identifiable, Hashable {
    let nl: Int
    let line: String
    let name: String
    var id: Int { nl }
}

enum DataFreshness: String {
    case current, delayed, stale, unavailable
}

extension PbhVehicle {
    func freshness(now: Date = .now) -> DataFreshness {
        guard let reportedAt else { return .unavailable }
        let age = now.timeIntervalSince(reportedAt)
        switch age {
        case ..<120: return .current
        case ..<300: return .delayed
        case ..<600: return .stale
        default: return .unavailable
        }
    }
}
