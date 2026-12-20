import ARKit
import SwiftUI

private struct ARItem: Identifiable {
    let id = UUID()
    let mode: ARMode
}

struct RootView: View {
    @State private var item: ARItem?
    private let products = Catalog.shared.products
    // Asked here directly, so the AR view is only created when an AR screen opens.
    private let hasLiDAR = ARWorldTrackingConfiguration.supportsFrameSemantics(.sceneDepth)

    var body: some View {
        NavigationStack {
            List {
                Section {
                    Button {
                        item = ARItem(mode: .measure)
                    } label: {
                        Label(L.t("measure"), systemImage: "camera.viewfinder")
                            .font(.headline)
                    }
                } header: {
                    Text(L.t("tagline"))
                } footer: {
                    Text(L.t("measureFooter") + " " + L.t(hasLiDAR ? "lidarOn" : "lidarOff"))
                }

                Section(L.t("catalog")) {
                    ForEach(products) { p in
                        Button {
                            item = ARItem(mode: .place(Catalog.shared.spec(for: p)))
                        } label: {
                            HStack {
                                VStack(alignment: .leading, spacing: 2) {
                                    Text(p.title).foregroundStyle(.primary)
                                    Text(L.dims(w: p.w, d: p.d, h: p.h))
                                        .font(.caption.monospacedDigit())
                                        .foregroundStyle(.secondary)
                                }
                                Spacer()
                                Image(systemName: "arkit").foregroundStyle(.tint)
                            }
                        }
                    }
                }

                Section {
                    NavigationLink(L.t("custom")) {
                        CustomSizeView { spec in item = ARItem(mode: .place(spec)) }
                    }
                }
            }
            .navigationTitle("Oku")
        }
        .fullScreenCover(item: $item) { it in
            ARScreen(mode: it.mode)
        }
    }
}
