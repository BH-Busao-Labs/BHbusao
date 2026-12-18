import Foundation
import SwiftUI

/// Stop details + scheduled next departures from the same SQLite calendar rules as the planner.
struct StopView: View {
    @EnvironmentObject private var store: AppStore
    @State private var query = ""
    @State private var selected: StopRow?
    @State private var when = AppStore.nowForUi
    @State private var departures: [DepartureRow] = []

    var body: some View {
        NavigationStack {
            Form {
                Section("Parada") {
                    if let selected {
                        Text(selected.name).bold()
                        if let code = selected.code {
                            Text("Código \(code)").font(.footnote).foregroundStyle(.secondary)
                        }
                        if let lat = selected.lat, let lon = selected.lon {
                            Text(String(format: "%.5f, %.5f", lat, lon)).font(.footnote).foregroundStyle(.secondary)
                        }
                        Button("Trocar parada") {
                            self.selected = nil
                            query = ""
                            departures = []
                        }
                    } else {
                        TextField("Pesquisar parada", text: $query)
                            .autocorrectionDisabled()
                            .textInputAutocapitalization(.never)
                            .accessibilityIdentifier("stopSearchField")
                        ForEach(store.searchStops(query)) { s in
                            Button {
                                selected = s
                                query = s.name
                                load()
                            } label: {
                                HStack {
                                    Text(s.name)
                                    Spacer()
                                    if let code = s.code { Text(code).foregroundStyle(.secondary) }
                                }
                            }
                            .buttonStyle(.plain)
                            .accessibilityIdentifier("stopResult-\(s.stopId)")
                        }
                    }
                }
                if selected != nil {
                    Section("Data e hora") {
                        DatePicker("Consultar a partir de", selection: $when)
                        Button("Atualizar partidas") { load() }
                    }
                    Section("Próximas partidas (programadas)") {
                        if departures.isEmpty {
                            Text("Sem partidas para esta data e horário.")
                                .foregroundStyle(.secondary)
                        }
                        ForEach(departures.indices, id: \.self) { i in
                            let d = departures[i]
                            VStack(alignment: .leading, spacing: 2) {
                                Text("\(AppStore.timeString(d.dep)) · \(d.shortName ?? d.routeId)").bold()
                                Text(d.headsign ?? d.longName ?? "").font(.footnote).foregroundStyle(.secondary)
                            }
                            .accessibilityIdentifier("departureRow-\(i)")
                        }
                        Text("Horários programados da base GTFS local; não representam posições em tempo real.")
                            .font(.caption)
                            .foregroundStyle(.secondary)
                    }
                }
            }
            .navigationTitle("Paradas")
        }
    }

    private func load() {
        guard let s = selected else { return }
        departures = store.nextDepartures(
            stopId: s.stopId,
            date: AppStore.brtDateString(when),
            timeSec: AppStore.seconds(fromHHmm: AppStore.brtTimeString(when)) ?? 0
        )
    }
}
