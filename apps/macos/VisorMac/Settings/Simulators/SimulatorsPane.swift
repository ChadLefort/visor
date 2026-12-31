import SwiftUI
import VisorKit

struct SimulatorsPane: View {
  @Environment(AppModel.self) private var app
  @State private var tools: DeviceList.Tools?
  @State private var problem: String?

  var body: some View {
    List {
      SettingsHeadingRow()

      Section {
        SettingsCardTitle(title: "Simulators and emulators", detail: "What the device pane found on this machine.")
          .settingsCardHeader(first: true)

        if let problem {
          SettingsLabel(title: "Couldn't check", detail: problem).settingsCardRow(last: true)
        } else {
          fact("Xcode", tools.map { $0.xcode }).settingsCardRow(last: false)
          fact("Android SDK", tools.map { $0.android }).settingsCardRow(last: false)
          row("Device hub", path: tools?.hub.summary).settingsCardRow(last: true)
        }
      }
    }
    .settingsPane()
    .task { await check() }
  }

  private func fact(_ name: String, _ tool: DeviceList.Tool?) -> some View {
    row(name, path: tool?.path, problem: tool?.problem)
  }

  private func row(_ name: String, path: String?, problem: String? = nil) -> some View {
    HStack(spacing: Space.xl) {
      SettingsLabel(title: name, detail: problem)

      if let path {
        Text(path)
          .font(.mono(.note))
          .foregroundStyle(Palette.muted)
          .lineLimit(1)
          .truncationMode(.middle)
          .textSelection(.enabled)
      } else if problem == nil {
        LoadingRing(size: .small)
      }
    }
  }

  private func check() async {
    guard let client = app.client else { return }

    do {
      tools = try await client.devices().tools
    } catch {
      problem = error.localizedDescription
    }
  }
}
