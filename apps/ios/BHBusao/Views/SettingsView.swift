import SwiftUI

struct SettingsView: View {
    @EnvironmentObject private var store: AppStore
    @AppStorage("theme") private var theme = "system"

    var body: some View {
        NavigationStack {
            Form {
                Section("Aparência") {
                    Picker("Tema", selection: $theme) {
                        Text("Sistema").tag("system")
                        Text("Claro").tag("light")
                        Text("Escuro").tag("dark")
                    }
                }
                Section("Dados") {
                    Button("Atualizar agora") { Task { await store.refresh() } }
                    if let last = store.lastUpdate {
                        LabeledContent("Última atualização", value: last.formatted(date: .abbreviated, time: .standard))
                    }
                }
                Section("Privacidade") {
                    Text("Os dados são processados no dispositivo. Nenhuma telemetria é enviada a servidores próprios.")
                        .font(.footnote)
                }
                Section("Sobre") {
                    LabeledContent("Versão", value: Bundle.main.infoDictionary?["CFBundleShortVersionString"] as? String ?? "—")
                    Text("Licença MIT · BH-Busao-Labs")
                }
            }
            .navigationTitle("Ajustes")
        }
    }
}
