import Foundation
import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        Group {
            if store.gtfsState == .ready {
                TabView {
                    HomeView()
                        .tabItem { Label("Início", systemImage: "house") }
                    TripView()
                        .tabItem { Label("Viagens", systemImage: "arrow.triangle.swap") }
                    StopView()
                        .tabItem { Label("Paradas", systemImage: "mappin.and.ellipse") }
                    LinesView()
                        .tabItem { Label("Linhas", systemImage: "list.bullet") }
                    MapTabView()
                        .tabItem { Label("Mapa", systemImage: "map") }
                    VehiclesView()
                        .tabItem { Label("Veículos", systemImage: "bus") }
                    FavoritesView()
                        .tabItem { Label("Favoritos", systemImage: "star") }
                    SettingsView()
                        .tabItem { Label("Ajustes", systemImage: "gearshape") }
                }
            } else {
                GtfsBootstrapView()
            }
        }
        .task {
            await store.bootstrapGtfs()
            await store.refresh()
        }
    }
}

/// Shown until the local GTFS base is ready: real provisioning stages, never a fake percentage.
struct GtfsBootstrapView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        VStack(spacing: 16) {
            Image(systemName: "bus.fill").font(.system(size: 44))
            Text("BH Busão").font(.title2).bold()
            switch store.gtfsState {
            case .preparing:
                ProgressView("Preparando dados...")
            case .provisioning(let pct, let msg):
                if pct >= 0 {
                    ProgressView(value: Double(min(max(pct, 0), 100)), total: 100)
                } else {
                    ProgressView()
                }
                Text(progressText(msg)).multilineTextAlignment(.center)
                Text("A base oficial é baixada uma única vez; depois o app funciona offline.")
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
            case .ready:
                ProgressView("Abrindo...")
            case .failed(let err):
                Text("Não foi possível preparar os dados").font(.headline)
                Text(err)
                    .font(.footnote)
                    .foregroundStyle(.secondary)
                    .multilineTextAlignment(.center)
                Button("Tentar novamente") {
                    Task { await store.bootstrapGtfs() }
                }
                .buttonStyle(.borderedProminent)
            }
            Spacer()
        }
        .padding(24)
    }

    private func progressText(_ msg: String) -> String {
        if msg.hasPrefix("importing stop_times") { return "Importando horários..." }
        switch msg {
        case "downloading": return "Baixando dados oficiais..."
        case "validating": return "Validando arquivos..."
        case "importing": return "Importando linhas, paradas e viagens..."
        case "materializing connections": return "Preparando conexões..."
        case "materializing departures": return "Preparando partidas..."
        case "compacting": return "Compactando base local..."
        case "verifying": return "Verificando base SQLite..."
        case "ready": return "Concluído"
        default: return msg
        }
    }
}

struct HomeView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        NavigationStack {
            List {
                Section("Resumo") {
                    LabeledContent("Veículos", value: "\(store.vehicles.count)")
                    LabeledContent("Linhas", value: "\(store.lines.count)")
                    if let last = store.lastUpdate {
                        LabeledContent("Atualizado", value: last.formatted(date: .omitted, time: .shortened))
                    }
                }
                if let error = store.errorMessage {
                    Section { Text(error).foregroundStyle(.orange) }
                }
                Section("Sobre") {
                    Text("BH Busão — transporte público de Belo Horizonte/MG. Open source MIT, local-first.")
                    Link("Repositório no GitHub", destination: URL(string: "https://github.com/BH-Busao-Labs/BHbusao")!)
                }
            }
            .navigationTitle("BH Busão")
            .refreshable { await store.refresh() }
        }
    }
}
