import SwiftUI
import VisorKit

struct HomepageConnector: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<HomepageSettings>()
  @State private var key: String?
  @State private var busy = false

  var body: some View {
    ConnectorCard(
      name: "Homepage", mark: "Brand-Homepage",
      about:
        "Shows what Visor is working on, what needs you and today's chats on your Homepage dashboard, through a customapi widget that reads /api/homepage/status.",
      connection: read.value?.connection, problem: read.problem
    ) {
      if let key {
        SetupCodeRow(code: key, name: "widget key")
        Text(
          "It's shown once. Homepage sends it as a bearer token; keep it in Homepage's environment, like HOMEPAGE_VAR_PI_KEY."
        )
        .font(.system(size: 12.5)).foregroundStyle(Palette.muted)
      }

      if let saved = read.value {
        HStack(spacing: Space.xs) {
          Button(saved.keySet ? "New key" : "Make a key") { Task { await make() } }
            .buttonStyle(BoardButtonStyle(prominent: !saved.keySet))

          if saved.keySet {
            Button("Turn off widget", role: .destructive) { Task { await remove() } }.buttonStyle(BoardButtonStyle())
          }
        }
      }
    }
    .disabled(busy)
    .task { await read.load(app.client) { try await $0.homepage() } }
  }

  private func make() async {
    busy = true
    defer { busy = false }

    await app.attempt("Couldn't make a widget key") {
      key = try await $0.makeHomepageKey()
      read.set(try await $0.homepage())
    }
  }

  private func remove() async {
    busy = true
    defer { busy = false }

    await app.attempt("Couldn't turn off the widget") {
      read.set(try await $0.removeHomepageKey())
      key = nil
    }
  }
}
