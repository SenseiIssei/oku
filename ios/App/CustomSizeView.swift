import SwiftUI
import UIKit

/// Type in the size from a shop page and see a box of exactly that size in the room.
struct CustomSizeView: View {
    let onShow: (ModelSpec) -> Void

    @State private var w: Double = 120
    @State private var d: Double = 60
    @State private var h: Double = 75
    @State private var cylinder = false
    @State private var wall = false
    @State private var color = Color(red: 196.0 / 255, green: 154.0 / 255, blue: 108.0 / 255)

    var body: some View {
        Form {
            Section {
                field(L.t("width"), $w)
                field(L.t("depth"), $d)
                field(L.t("height"), $h)
            }
            Section {
                Picker(L.t("shape"), selection: $cylinder) {
                    Text(L.t("box")).tag(false)
                    Text(L.t("cylinder")).tag(true)
                }
                Picker(L.t("place"), selection: $wall) {
                    Text(L.t("floor")).tag(false)
                    Text(L.t("wall")).tag(true)
                }
                ColorPicker(L.t("color"), selection: $color, supportsOpacity: false)
            }
            Section {
                Button(L.t("showAR")) { show() }
                    .disabled(!(w > 0 && d > 0 && h > 0))
            }
        }
        .navigationTitle(L.t("custom"))
    }

    private func field(_ title: String, _ value: Binding<Double>) -> some View {
        HStack {
            Text(title)
            Spacer()
            TextField(title, value: value, format: .number.precision(.fractionLength(0...1)))
                .keyboardType(.decimalPad)
                .multilineTextAlignment(.trailing)
                .frame(maxWidth: 110)
            Text("cm").foregroundStyle(.secondary)
        }
    }

    private func show() {
        let fw = Float(min(max(w, 0.5), 2000)), fd = Float(min(max(d, 0.5), 2000)), fh = Float(min(max(h, 0.5), 1000))
        onShow(.custom(
            title: "\(L.t("custom")) \(L.dims(w: fw, d: fd, h: fh))",
            w: fw, d: fd, h: fh, cylinder: cylinder,
            colorHex: UIColor(color).hexString, wall: wall
        ))
    }
}
