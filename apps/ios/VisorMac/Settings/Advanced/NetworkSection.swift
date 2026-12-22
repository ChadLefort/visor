import SwiftUI
import VisorKit

struct NetworkSection: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var host = ""
  @State private var port = ""
  @State private var origin = ""

  var body: some View {
    Section {
      field("Listen address", about: "127.0.0.1 keeps Visor on this computer.", text: $host, width: 200)
      field("Port", text: $port, width: 90)
      field(
        "Browser address", about: "Other devices need your password and HTTPS.", text: $origin, width: 320)

      if !changes.isEmpty {
        SettingsAction(title: "Unsaved changes", detail: "They take hold once Visor's backend restarts.") {
          Button("Discard", action: show)

          Button("Save") { Task { await store.save(app.queries, now: changes) } }
            .buttonStyle(BoardButtonStyle(prominent: true))
            .disabled(!ready)
        }
      }
    } header: {
      Text("Network")
    } footer: {
      Text("Connection changes need a restart.")
    }
    .onChange(of: saved, initial: true) { show() }
  }

  private func field(_ title: String, about: String? = nil, text: Binding<String>, width: CGFloat) -> some View {
    LabeledContent {
      TextField(title, text: text).labelsHidden().boardField().frame(width: width)
    } label: {
      Text(title)

      if let about { Text(about) }
    }
  }

  private var saved: [JSONValue?] { [.host, .port, .origin].map(store.value) }

  private var changes: [SettingKey: JSONValue] {
    let typed: [SettingKey: JSONValue] = [
      .host: .string(Self.trimmed(host)), .port: Int(port).map { .number(Double($0)) } ?? .null,
      .origin: .string(Self.trimmed(origin)),
    ]

    return store.snapshot == nil ? [:] : typed.filter { $0.value != store.value($0.key) }
  }

  private var ready: Bool { !Self.trimmed(host).isEmpty && !Self.trimmed(origin).isEmpty && Int(port) != nil }

  private func show() {
    host = store.value(.host)?.string ?? ""
    port = store.value(.port)?.number.map { String(Int($0)) } ?? ""
    origin = store.value(.origin)?.string ?? ""
  }

  private static func trimmed(_ text: String) -> String { text.trimmingCharacters(in: .whitespaces) }
}
