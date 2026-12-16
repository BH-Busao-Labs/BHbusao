import SwiftUI

struct FavoritesView: View {
    @EnvironmentObject private var store: AppStore

    var body: some View {
        NavigationStack {
            List(Array(store.favorites).sorted(), id: \.self) { id in
                Text(id)
            }
            .navigationTitle("Favoritos")
            .overlay {
                if store.favorites.isEmpty {
                    ContentUnavailableView("Nenhum favorito", systemImage: "star", description: Text("Marque linhas, paradas ou veículos como favoritos."))
                }
            }
        }
    }
}
