import SwiftUI
import VisorKit

struct DevicePicker: View {
  let list: DeviceList
  let device: Device
  @Binding var chosen: String
  @State private var open = false
  @State private var keyed: String?

  var body: some View {
    Button {
      open.toggle()
    } label: {
      HStack(spacing: Space.xs) {
        Image(systemName: device.platform == .ios ? "iphone" : "smartphone").font(.system(size: 13))
          .foregroundStyle(Palette.muted)
        Text(device.name).font(.system(size: 13.5, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Text(device.version).font(.system(size: 12.5)).foregroundStyle(Palette.dim).lineLimit(1)
        Image(systemName: "chevron.down").font(.system(size: 9, weight: .semibold)).foregroundStyle(Palette.dim)
      }
      .padding(.horizontal, 14)
      .frame(height: 30)
      .boardCapsule(prominent: false, pressed: open)
    }
    .buttonStyle(.plain)
    .fixedSize()
    .help("Choose a simulator or emulator")
    .anchoredPopover(isPresented: $open, arrowEdge: .bottom) {
      PopoverPanel(width: PopoverWidth.rich) {
        ForEach(Array(platforms.enumerated()), id: \.element.platform) { index, group in
          if index > 0 { PopoverSeparator() }
          PopoverHeading(group.platform == .ios ? "iOS simulators" : "Android emulators")

          ForEach(group.devices) { item in
            PopoverRow(
              item.name, detail: item.booted ? "\(item.version) · On" : item.version, selected: item.id == device.id,
              highlighted: keyed == item.id
            ) {
              pick(item.id)
            } lead: {
              Circle().fill(item.booted ? Palette.green : Palette.text.opacity(0.2)).frame(width: 8, height: 8)
            }
          }
        }
      }
      .popoverKeys(platforms.flatMap { $0.devices.map(\.id) }, highlighted: $keyed, choose: pick)
    }
  }

  private var platforms: [(platform: Device.Platform, devices: [Device])] {
    Device.Platform.allCases.compactMap { platform in
      let listed = list.devices.filter { $0.platform == platform }

      return listed.isEmpty ? nil : (platform, listed)
    }
  }

  private func pick(_ id: String) {
    chosen = id
    open = false
  }
}
