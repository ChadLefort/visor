import SwiftUI
import VisorKit

struct HomepageSheet: View {
  @Environment(AppModel.self) private var app
  @State private var key: String?
  @State private var busy = false

  var body: some View {
    ConnectorSheetFrame(connector: .homepage) { _ in
      Text(LocalizedStringKey(Connector.homepage.about)).foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

      if let key {
        SetupCodeRow(code: key, name: "widget key")
        SheetNote(HomepageKey.about)
      }
    } actions: { settings in
      let on = settings.values["keySet"]?.bool == true

      if on { Button("Turn off widget", role: .destructive) { Task { await remove() } }.disabled(busy) }

      Button(on ? "New key" : "Make a key") { Task { await make() } }
        .buttonStyle(BoardButtonStyle(prominent: !on))
        .disabled(busy)
    }
  }

  private func make() async {
    busy = true
    defer { busy = false }

    key = await app.attempt("Couldn't make a widget key", ConnectorService.makeHomepageKey) ?? key
  }

  private func remove() async {
    busy = true
    defer { busy = false }

    if await app.attempt("Couldn't turn off the widget", ConnectorService.removeHomepageKey) != nil { key = nil }
  }
}
