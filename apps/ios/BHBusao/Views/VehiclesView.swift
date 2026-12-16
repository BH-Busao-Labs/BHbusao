import SwiftUI

struct VehiclesView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        NavigationStack {
            List(store.vehicles.prefix(100)) { v in
                NavigationLink {
                    VehicleDetailView(vehicle: v)
                } label: {
                    VStack(alignment: .leading, spacing: 2) {
                        Text("Veículo \(v.nv)").font(.headline)
                        Text(store.line(for: v)?.line ?? v.nl ?? "Linha não identificada")
                            .font(.subheadline)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Veículos")
            .overlay {
                if store.vehicles.isEmpty {
                    ContentUnavailableView("Sem veículos", systemImage: "bus", description: Text("Nenhuma posição disponível no momento."))
                }
            }
            .refreshable { await store.refresh() }
        }
    }
}

struct VehicleDetailView: View {
    let vehicle: PbhVehicle
    @EnvironmentObject private var store: AppStore

    var body: some View {
        List {
            Section("Identificação") {
                LabeledContent("ID oficial", value: vehicle.nv)
                LabeledContent("Linha", value: store.line(for: vehicle)?.line ?? vehicle.nl ?? "—")
                LabeledContent("Nome", value: store.line(for: vehicle)?.name ?? "—")
            }
            Section("Localização") {
                LabeledContent("Latitude", value: vehicle.latitude.map { String(format: "%.6f", $0) } ?? "—")
                LabeledContent("Longitude", value: vehicle.longitude.map { String(format: "%.6f", $0) } ?? "—")
                LabeledContent("Velocidade", value: vehicle.speedKmh.map { String(format: "%.0f km/h", $0) } ?? "Não disponível")
            }
            Section("Confiabilidade") {
                LabeledContent("Horário da posição", value: vehicle.reportedAt?.formatted(date: .abbreviated, time: .standard) ?? "Não disponível")
                LabeledContent("Estado", value: vehicle.freshness().rawValue)
            }
        }
        .navigationTitle("Veículo \(vehicle.nv)")
        .navigationBarTitleDisplayMode(.inline)
    }
}
