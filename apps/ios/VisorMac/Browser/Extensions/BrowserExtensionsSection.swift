import SwiftUI
import VisorKit

struct BrowserExtensionsSection: View {
  @State private var extensions = BrowserExtensions.shared

  var body: some View {
    Section {
      ForEach(ChromiumExtension.all) { item in
        Toggle(isOn: Binding(get: { extensions.isOn(item) }, set: { extensions.turn(item, on: $0) })) {
          Text(item.name)
          Text(item.summary)
        }

        if extensions.isOn(item), let download = extensions.downloads[item.id] {
          state(download, of: item)
        } else if extensions.waitsForRelaunch(item) {
          Text("Quit and reopen Visor to turn \(item.name) \(extensions.isOn(item) ? "on" : "off").")
            .foregroundStyle(Palette.muted)
        }
      }
    } header: {
      Text("Extensions")
    } footer: {
      Text(
        "For Visor's own browser. Each is the maker's official release, downloaded the first time it's on. \(licences)")
    }
    .listRowBackground(Palette.panel)
  }

  private var licences: String {
    ChromiumExtension.all.map { "\($0.name) \($0.version) is \($0.licence)." }.joined(separator: " ")
  }

  @ViewBuilder
  private func state(_ download: BrowserExtensions.Download, of item: ChromiumExtension) -> some View {
    switch download {
    case .running:
      LabeledContent("Downloading \(item.name)") { LoadingRing() }
    case .failed(let reason):
      SettingsAction(title: "\(item.name) isn't working", detail: reason) {
        Button("Try Again") { extensions.fetch(item) }
      }
    }
  }
}
