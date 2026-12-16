import SwiftUI

struct ContentView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        TabView {
            HomeView()
                .tabItem { Label("Início", systemImage: "house") }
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
        .task { await store.refresh() }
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
