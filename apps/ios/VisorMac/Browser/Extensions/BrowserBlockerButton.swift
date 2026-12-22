import SwiftUI
import VisorKit

struct BrowserBlockerButton: View {
  let tab: BrowserTab
  let sites: UBlockSites
  @State private var turning = false

  private var host: String? {
    guard let address = tab.address, ["http", "https"].contains(address.scheme), !UBlockRules.isLocal(address) else {
      return nil
    }

    return address.host()
  }

  var body: some View {
    let off = host.map(sites.isOff(on:)) ?? true

    Button(
      off ? "Block Ads on This Site" : "Stop Blocking Ads on This Site",
      systemImage: off ? "shield.slash" : "shield.lefthalf.filled"
    ) {
      guard let host else { return }

      turning = true

      Task {
        do {
          try await UBlock.shared.turn(host, on: off)
          tab.reload()
        } catch {
          tab.notice = "uBlock Origin Lite didn't answer. \(error.localizedDescription)"
        }

        turning = false
      }
    }
    .foregroundStyle(off ? Palette.muted : Palette.text)
    .buttonStyle(BarButtonStyle())
    .disabled(host == nil || turning)
    .padding(2)
    .controlGlass(in: .capsule)
    .hint(explanation(off: off))
  }

  private func explanation(off: Bool) -> String {
    guard let host else { return "uBlock leaves this page alone" }

    return off ? "uBlock is off on \(host)" : "uBlock is on for \(host)"
  }
}
