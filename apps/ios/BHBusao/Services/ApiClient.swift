import Foundation

enum ApiError: LocalizedError {
    case http(Int)
    case invalidData

    var errorDescription: String? {
        switch self {
        case .http(let code): return "Falha HTTP \(code)"
        case .invalidData: return "Dados inválidos da fonte"
        }
    }
}

/// Client for the official PBH/SUMOB public endpoints.
struct ApiClient {
    static let vehiclesUrl = URL(string: "https://temporeal.pbh.gov.br/?param=D")!
    static let linesUrl = URL(string: "https://ckan.pbh.gov.br/dataset/730aaa4b-d14c-4755-aed6-433cb0ad9430/resource/150bddd0-9a2c-4731-ade9-54aa56717fb6/download/bhtrans_bdlinha.csv")!

    let session: URLSession

    init(session: URLSession = .shared) {
        self.session = session
    }

    func fetchVehicles() async throws -> [PbhVehicle] {
        let (data, response) = try await session.data(from: Self.vehiclesUrl)
        try Self.validate(response)
        do {
            return try JSONDecoder().decode([PbhVehicle].self, from: data)
        } catch {
            throw ApiError.invalidData
        }
    }

    /// bhtrans_bdlinha.csv is ISO-8859-1 with `;` separators: NumeroLinha;Linha;Nome
    func fetchLines() async throws -> [LineConversion] {
        let (data, response) = try await session.data(from: Self.linesUrl)
        try Self.validate(response)
        guard let text = String(data: data, encoding: .isoLatin1) else { throw ApiError.invalidData }
        var out: [LineConversion] = []
        for row in text.split(separator: "\n").dropFirst() {
            let cols = row.split(separator: ";", omittingEmptySubsequences: false)
            guard cols.count >= 3, let nl = Int(cols[0]) else { continue }
            out.append(LineConversion(nl: nl, line: String(cols[1]), name: String(cols[2])))
        }
        if out.isEmpty { throw ApiError.invalidData }
        return out
    }

    static func validate(_ response: URLResponse) throws {
        guard let http = response as? HTTPURLResponse else { throw ApiError.invalidData }
        guard (200..<300).contains(http.statusCode) else { throw ApiError.http(http.statusCode) }
    }
}
