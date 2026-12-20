import RealityKit
import UIKit
import SwiftUI

enum ARMode {
    case place(ModelSpec)
    case measure
}

/// Wraps the shared ARView. The view itself lives in ARHost.
private struct ARContainer: UIViewRepresentable {
    func makeUIView(context: Context) -> ARView { ARHost.shared.arView }
    func updateUIView(_ uiView: ARView, context: Context) {}
}

/// Result of one measurement: the photo that was sent, all boxes, the chosen one.
private struct MeasureState {
    let snapshot: Snapshot
    let result: DetectionResult
    var selected: Int
    var measurement: Result<SizeMeasurement, MeasureError>
}

struct ARScreen: View {
    @Environment(\.dismiss) private var dismiss
    @State private var mode: ARMode
    @State private var placed = false
    @State private var busy = false
    @State private var message: String?
    @State private var state: MeasureState?

    init(mode: ARMode) {
        _mode = State(initialValue: mode)
    }

    var body: some View {
        ZStack {
            ARContainer().ignoresSafeArea()
            VStack(spacing: 12) {
                topBar
                Spacer()
                if let s = state {
                    resultPanel(s)
                } else {
                    bottomPanel
                }
            }
            .padding()
        }
        .onAppear {
            ARHost.shared.onPlaced = { placed = true }
            start(reset: true)
        }
        .onDisappear {
            ARHost.shared.onPlaced = nil
            ARHost.shared.stop()
        }
    }

    // MARK: Pieces

    private var title: String {
        switch mode {
        case .place(let spec): return spec.title
        case .measure: return L.t("measure")
        }
    }

    private var topBar: some View {
        HStack {
            Button { dismiss() } label: {
                Image(systemName: "xmark")
                    .font(.headline)
                    .frame(width: 40, height: 40)
                    .background(.regularMaterial, in: Circle())
            }
            .accessibilityLabel(L.t("close"))
            Text(title)
                .font(.headline)
                .lineLimit(1)
                .padding(.horizontal, 12)
                .padding(.vertical, 8)
                .background(.regularMaterial, in: Capsule())
            Spacer()
        }
    }

    @ViewBuilder private var bottomPanel: some View {
        switch mode {
        case .place(let spec):
            hint(placed ? L.t("placed") : L.t(spec.wall ? "tapWall" : "tapFloor"))
        case .measure:
            VStack(spacing: 10) {
                hint(message ?? L.t("measureHint"))
                Button(action: measure) {
                    Text(busy ? L.t("busy") : L.t("measureBtn"))
                        .font(.headline)
                        .frame(maxWidth: .infinity)
                        .padding(.vertical, 6)
                }
                .buttonStyle(.borderedProminent)
                .disabled(busy)
            }
        }
    }

    private func hint(_ text: String) -> some View {
        Text(text)
            .font(.callout)
            .multilineTextAlignment(.center)
            .padding(12)
            .frame(maxWidth: .infinity)
            .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 14))
    }

    private func resultPanel(_ s: MeasureState) -> some View {
        let r = s.result
        return VStack(spacing: 10) {
            Image(uiImage: s.snapshot.image)
                .resizable()
                .scaledToFit()
                .overlay(GeometryReader { g in
                    ForEach(r.detections.indices, id: \.self) { i in
                        let d = r.detections[i]
                        let sel = i == s.selected
                        Rectangle()
                            .stroke(sel ? Color.accentColor : Color.white, lineWidth: sel ? 3 : 1.5)
                            .frame(width: CGFloat(d.width / r.imageWidth) * g.size.width,
                                   height: CGFloat(d.height / r.imageHeight) * g.size.height)
                            .contentShape(Rectangle())
                            .position(x: CGFloat(d.x / r.imageWidth) * g.size.width,
                                      y: CGFloat(d.y / r.imageHeight) * g.size.height)
                            .onTapGesture { select(i) }
                    }
                })
                .clipShape(RoundedRectangle(cornerRadius: 12))
                .frame(maxHeight: 340)

            VStack(spacing: 4) {
                Text(L.label(r.detections[s.selected].label))
                    .font(.headline)
                switch s.measurement {
                case .success(let m):
                    Text("\(L.t("width").prefix(1)) \(L.cm(m.w)) · \(L.t("depth").prefix(1)) \(L.cm(m.d)) · \(L.t("height").prefix(1)) \(L.cm(m.h)) cm")
                        .font(.title3.monospacedDigit())
                    Text(note(m))
                        .font(.caption)
                        .foregroundStyle(.secondary)
                case .failure(let e):
                    Text(e == .noFloor ? L.t("noFloor") : L.t("nothing"))
                        .font(.callout)
                        .multilineTextAlignment(.center)
                }
                if r.detections.count > 1 {
                    Text(L.t("tapBox")).font(.caption2).foregroundStyle(.secondary)
                }
            }

            HStack(spacing: 8) {
                if case .success(let m) = s.measurement {
                    Button(L.t("showAR")) { showMeasured(m) }
                        .buttonStyle(.borderedProminent)
                }
                if let p = Catalog.shared.match(label: r.detections[s.selected].label) {
                    Button(L.t("product")) { showProduct(p) }
                        .buttonStyle(.bordered)
                }
                Button(L.t("again")) { state = nil; message = nil }
                    .buttonStyle(.bordered)
            }
            .font(.callout)
        }
        .padding(12)
        .background(.regularMaterial, in: RoundedRectangle(cornerRadius: 18))
    }

    private func note(_ m: SizeMeasurement) -> String {
        var parts = [L.t(m.lidar ? "lidar" : "floorMethod")]
        if m.depthEstimated { parts.append(L.t("depthEstimated")) }
        return parts.joined(separator: ", ")
    }

    // MARK: Actions

    private func start(reset: Bool) {
        placed = false
        switch mode {
        case .place(let spec): ARHost.shared.startPlacing(spec, reset: reset)
        case .measure: ARHost.shared.startMeasuring(reset: reset)
        }
    }

    private func measure() {
        guard let frame = ARHost.shared.arView.session.currentFrame,
              let snap = Capture.take(frame) else {
            message = L.t("noFrame")
            return
        }
        busy = true
        message = nil
        Task {
            do {
                let r = try await Detector.detect(jpeg: snap.jpeg)
                busy = false
                guard let first = r.detections.first else {
                    message = L.t("nothing")
                    return
                }
                let box = Measurer.box(first, imageWidth: r.imageWidth, imageHeight: r.imageHeight)
                state = MeasureState(snapshot: snap, result: r, selected: 0,
                                     measurement: Measurer.measure(snap, box: box, label: first.label))
            } catch {
                busy = false
                message = L.t("netError")
            }
        }
    }

    private func select(_ i: Int) {
        guard var s = state, i < s.result.detections.count else { return }
        let d = s.result.detections[i]
        let box = Measurer.box(d, imageWidth: s.result.imageWidth, imageHeight: s.result.imageHeight)
        s.selected = i
        s.measurement = Measurer.measure(s.snapshot, box: box, label: d.label)
        state = s
    }

    /// A box of the measured size, put where the object stands (same session, no reset).
    private func showMeasured(_ m: SizeMeasurement) {
        let spec = ModelSpec.custom(
            title: "\(L.label(m.label)) \(L.dims(w: m.w, d: m.d, h: m.h))",
            w: m.w, d: m.d, h: m.h, cylinder: false, colorHex: "#b5603c", wall: false
        )
        state = nil
        mode = .place(spec)
        start(reset: false)
        if let c = m.center {
            ARHost.shared.place(spec, at: c, widthAxis: m.widthAxis)
        }
    }

    private func showProduct(_ p: Product) {
        state = nil
        mode = .place(Catalog.shared.spec(for: p))
        start(reset: false)
    }
}
