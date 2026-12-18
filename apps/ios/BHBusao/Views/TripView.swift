import MapKit
import SwiftUI

/// Stop search + selection backed by the on-device GTFS base.
struct StopPicker: View {
    let title: String
    @Binding var query: String
    @Binding var selection: StopRow?
    let search: (String) -> [StopRow]

    private var results: [StopRow] { selection == nil ? search(query) : [] }

    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            if let selection {
                HStack {
                    Text(selection.name).bold()
                    Spacer()
                    Button("Trocar") {
                        self.selection = nil
                        query = ""
                    }
                    .buttonStyle(.borderless)
                }
            } else {
                TextField(title, text: $query)
                    .textFieldStyle(.roundedBorder)
                    .autocorrectionDisabled()
                    .textInputAutocapitalization(.never)
                    .accessibilityIdentifier(title == "Origem" ? "originField" : "destField")
                ForEach(results) { s in
                    Button {
                        selection = s
                        query = s.name
                    } label: {
                        HStack {
                            Text(s.name)
                            Spacer()
                            if let code = s.code {
                                Text(code).foregroundStyle(.secondary)
                            }
                        }
                    }
                    .buttonStyle(.plain)
                    .accessibilityIdentifier("stopResult-\(s.stopId)")
                }
            }
        }
    }
}

struct TripView: View {
    @EnvironmentObject private var store: AppStore
    @State private var originQuery = ""
    @State private var destQuery = ""
    @State private var origin: StopRow?
    @State private var dest: StopRow?
    @State private var when = AppStore.nowForUi
    @State private var result: TripPlanResult?
    @State private var message = ""

    var body: some View {
        NavigationStack {
            Form {
                Section("De onde para onde") {
                    StopPicker(title: "Origem", query: $originQuery, selection: $origin) { store.searchStops($0) }
                    StopPicker(title: "Destino", query: $destQuery, selection: $dest) { store.searchStops($0) }
                }
                Section("Quando") {
                    DatePicker("Data e hora", selection: $when)
                }
                Section {
                    Button("Planejar viagem") { plan() }
                        .disabled(origin == nil || dest == nil)
                        .accessibilityIdentifier("planButton")
                    if !message.isEmpty {
                        Text(message).foregroundStyle(.orange).font(.footnote)
                    }
                }
                if let result {
                    Section("Itinerário") {
                        Text(
                            "\(result.legs.count) perna(s) · \(result.transfers) transbordo(s) · chegada \(AppStore.timeString(result.arrivalSec))"
                        )
                        .font(.subheadline).bold()
                        .accessibilityIdentifier("journeySummary")
                        ForEach(result.legs) { d in
                            VStack(alignment: .leading, spacing: 2) {
                                Text(routeLabel(d)).bold()
                                Text("Embarque: \(d.boardStopName ?? d.leg.boardStop) · \(AppStore.timeString(d.leg.dep))")
                                Text("Desembarque: \(d.alightStopName ?? d.leg.alightStop) · \(AppStore.timeString(d.leg.arr))")
                            }
                            .font(.footnote)
                        }
                    }
                    Section("Mapa do itinerário") {
                        TripMapView(result: result, store: store)
                    }
                }
            }
            .navigationTitle("Viagens")
        }
    }

    private func routeLabel(_ d: PlannedLegDetail) -> String {
        guard let route = d.route else { return "Viagem \(d.leg.tripId)" }
        let name = [route.shortName, route.longName].compactMap { $0 }.joined(separator: " — ")
        return name.isEmpty ? "Viagem \(d.leg.tripId)" : name
    }

    private func plan() {
        guard let o = origin, let d = dest else { return }
        message = ""
        result = store.planTrip(
            origin: o.stopId,
            destination: d.stopId,
            date: AppStore.brtDateString(when),
            departureSec: AppStore.seconds(fromHHmm: AppStore.brtTimeString(when)) ?? 0
        )
        if result == nil {
            message = "Nenhuma viagem encontrada para essa data e horário."
        }
    }
}

struct MapPoint: Identifiable {
    enum Kind { case board, alight }

    let id = UUID()
    let name: String
    let coordinate: CLLocationCoordinate2D
    let kind: Kind
}

/// Itinerary on MapKit: board/alight markers of every leg, from SQLite stop coordinates.
struct TripMapView: View {
    let result: TripPlanResult
    let store: AppStore
    @State private var region = MKCoordinateRegion(
        center: PbhVehicle.bhCenter,
        span: MKCoordinateSpan(latitudeDelta: 0.1, longitudeDelta: 0.1)
    )

    private var points: [MapPoint] {
        var out: [MapPoint] = []
        for d in result.legs {
            if let s = store.stop(d.leg.boardStop), let lat = s.lat, let lon = s.lon {
                out.append(MapPoint(name: d.boardStopName ?? s.name, coordinate: .init(latitude: lat, longitude: lon), kind: .board))
            }
            if let s = store.stop(d.leg.alightStop), let lat = s.lat, let lon = s.lon {
                out.append(MapPoint(name: d.alightStopName ?? s.name, coordinate: .init(latitude: lat, longitude: lon), kind: .alight))
            }
        }
        return out
    }

    var body: some View {
        Map(coordinateRegion: $region, annotationItems: points) { p in
            MapAnnotation(coordinate: p.coordinate) {
                Image(systemName: p.kind == .board ? "arrow.up.circle.fill" : "arrow.down.circle.fill")
                    .foregroundStyle(p.kind == .board ? Color.blue : Color.green)
                    .background(.white, in: Circle())
                    .accessibilityLabel("\(p.kind == .board ? "Embarque" : "Desembarque") \(p.name)")
            }
        }
        .frame(height: 240)
        .clipShape(RoundedRectangle(cornerRadius: 12))
        .accessibilityIdentifier("tripMap")
        .onAppear {
            if let first = points.first {
                region = MKCoordinateRegion(
                    center: first.coordinate,
                    span: MKCoordinateSpan(latitudeDelta: 0.08, longitudeDelta: 0.08)
                )
            }
        }
    }
}
