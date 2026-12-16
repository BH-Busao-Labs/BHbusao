import MapKit
import SwiftUI

/// Vehicles with usable coordinates for map display.
/// Invalid or out-of-BH coordinates are dropped rather than guessed.
extension PbhVehicle {
    static let bhCenter = CLLocationCoordinate2D(latitude: -19.9167, longitude: -43.9345)

    /// Belo Horizonte bounding box (generous envelope of the municipality).
    static func isWithinBH(_ coord: CLLocationCoordinate2D) -> Bool {
        coord.latitude >= -20.05 && coord.latitude <= -19.78 &&
        coord.longitude >= -44.10 && coord.longitude <= -43.85
    }

    var coordinate: CLLocationCoordinate2D? {
        guard let latitude, let longitude else { return nil }
        let c = CLLocationCoordinate2D(latitude: latitude, longitude: longitude)
        guard CLLocationCoordinate2DIsValid(c), Self.isWithinBH(c) else { return nil }
        return c
    }
}

final class LocationManager: NSObject, ObservableObject, CLLocationManagerDelegate {
    @Published var authorization: CLAuthorizationStatus = .notDetermined
    @Published var location: CLLocation?
    private let manager = CLLocationManager()

    override init() {
        super.init()
        manager.delegate = self
        manager.desiredAccuracy = kCLLocationAccuracyHundredMeters
        authorization = manager.authorizationStatus
    }

    func requestAuthorization() {
        manager.requestWhenInUseAuthorization()
    }

    func start() {
        manager.startUpdatingLocation()
    }

    func locationManagerDidChangeAuthorization(_ manager: CLLocationManager) {
        authorization = manager.authorizationStatus
        if authorization == .authorizedWhenInUse || authorization == .authorizedAlways {
            manager.startUpdatingLocation()
        }
    }

    func locationManager(_ manager: CLLocationManager, didUpdateLocations locations: [CLLocation]) {
        location = locations.last
    }

    func locationManager(_ manager: CLLocationManager, didFailWithError error: Error) {
        // Keep last known location; map shows unavailable state.
    }
}

struct MapTabView: View {
    @EnvironmentObject private var store: AppStore
    @StateObject private var location = LocationManager()
    @State private var region = MKCoordinateRegion(
        center: PbhVehicle.bhCenter,
        span: MKCoordinateSpan(latitudeDelta: 0.18, longitudeDelta: 0.18)
    )
    @State private var selected: PbhVehicle?

    private var mappable: [PbhVehicle] { store.vehicles.filter { $0.coordinate != nil }.prefix(300).map { $0 } }

    var body: some View {
        NavigationStack {
            ZStack(alignment: .bottomTrailing) {
                Map(coordinateRegion: $region,
                    showsUserLocation: location.authorization == .authorizedWhenInUse || location.authorization == .authorizedAlways,
                    annotationItems: mappable) { vehicle in
                    MapAnnotation(coordinate: vehicle.coordinate!) {
                        Button { selected = vehicle } label: {
                            Image(systemName: "bus.fill")
                                .padding(5)
                                .background(freshnessColor(vehicle), in: Circle())
                                .foregroundStyle(.white)
                        }
                        .accessibilityLabel("Veículo \(vehicle.nv)")
                    }
                }
                .ignoresSafeArea(edges: .bottom)

                Button {
                    if let loc = location.location {
                        region.center = loc.coordinate
                        region.span = MKCoordinateSpan(latitudeDelta: 0.02, longitudeDelta: 0.02)
                    } else {
                        location.requestAuthorization()
                    }
                } label: {
                    Image(systemName: "location.fill")
                        .padding(12)
                        .background(.regularMaterial, in: Circle())
                }
                .padding()
                .accessibilityLabel("Centralizar na minha localização")
            }
            .navigationTitle("Mapa")
            .navigationBarTitleDisplayMode(.inline)
            .overlay(alignment: .top) {
                if store.vehicles.isEmpty {
                    Text("Sem veículos disponíveis no momento")
                        .font(.footnote)
                        .padding(8)
                        .background(.regularMaterial, in: Capsule())
                        .padding(.top, 8)
                }
            }
            .sheet(item: $selected) { v in
                NavigationStack { VehicleDetailView(vehicle: v) }
            }
            .onAppear {
                if location.authorization == .notDetermined { location.requestAuthorization() }
            }
        }
    }

    private func freshnessColor(_ v: PbhVehicle) -> Color {
        switch v.freshness() {
        case .current: return .blue
        case .delayed: return .orange
        case .stale: return .gray
        case .unavailable: return .red
        }
    }
}
