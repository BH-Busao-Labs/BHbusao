import SwiftUI

struct LinesView: View {
    @EnvironmentObject private var store: AppStore
    @State private var query = ""

    var body: some View {
        NavigationStack {
            List(store.searchLines(query)) { line in
                VStack(alignment: .leading, spacing: 2) {
                    Text(line.line).font(.headline)
                    Text(line.name).font(.subheadline).foregroundStyle(.secondary)
                }
            }
            .searchable(text: $query, prompt: "Número ou nome da linha")
            .navigationTitle("Linhas")
            .overlay {
                if store.lines.isEmpty {
                    EmptyStateView(title: "Tabela de linhas não sincronizada", systemImage: "wifi.slash", description: "Conecte-se para sincronizar os dados oficiais da PBH.")
                }
            }
        }
    }
}
