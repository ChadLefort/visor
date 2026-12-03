import SwiftUI
import VisorKit

struct BeszelView: View {
  @Environment(AppModel.self) private var app
  @State private var read = Resource<BeszelSettings>()
  @State private var url = ""
  @State private var token = ""
  @State private var busy = false
  @State private var disconnecting = false

  var body: some View {
    List {
      if let saved = read.value {
        BeszelStatusSection(saved: saved)
        connection(saved)

        if saved.url != nil {
          Section {
            Button("Disconnect", systemImage: "powerplug", role: .destructive) { disconnecting = true }
              .confirmationDialog("Disconnect Beszel?", isPresented: $disconnecting, titleVisibility: .visible) {
                Button("Disconnect", role: .destructive) {
                  Task { await send(.disconnect, "Couldn't disconnect Beszel") }
                }
              } message: {
                Text("Visor forgets its address and token, and Servers stops showing readings.")
              }
          }
          .listRowBackground(Palette.panel)
        }
      } else if read.loading {
        GhostSections(label: "Loading Beszel", rows: [2, 2])
      }
    }
    .listScreen()
    .pageTitle("Beszel")
    .overlay { ResourceStatus(resource: read, failure: "Couldn't load", ghosted: true) }
    .disabled(busy)
    .pinnedBar(.bottom, inset: false) {
      if dirty {
        SaveBar(
          count: (url != (saved?.url ?? "") ? 1 : 0) + (token.isEmpty ? 0 : 1), canSave: valid && !busy,
          discard: reset, save: save)
      }
    }
    .task { await load() }
    .refreshable { await load() }
  }

  private func connection(_ saved: BeszelSettings) -> some View {
    Section {
      TextField("https://beszel.example.com", text: $url)
        .keyboardType(.URL)
        .textContentType(.URL)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
      SecureField(saved.tokenSet ? "Saved. Type a new one to replace it." : "API token", text: $token)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
    } header: {
      Text("Address and API token")
    } footer: {
      Text(
        "Make a token in Beszel's PocketBase admin at /_/ on the hub: open Users, pick a read-only user and choose Impersonate with a long duration. The token stays on Visor's server."
      )
    }
    .listRowBackground(Palette.panel)
  }

  private var saved: BeszelSettings? { read.value }

  private var dirty: Bool { saved != nil && (url != (saved?.url ?? "") || !token.isEmpty) }

  private var typedURL: String { url.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var typedToken: String { token.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var valid: Bool { !typedURL.isEmpty && (saved?.tokenSet == true || !typedToken.isEmpty) }

  private func reset() {
    url = saved?.url ?? ""
    token = ""
  }

  private func load() async {
    var untouched = false

    await read.load(app.client) {
      let answer = try await $0.beszel()

      untouched = !dirty

      return answer
    }

    if untouched { reset() }
  }

  private func save() async {
    await send(.connect(url: typedURL, token: token.isEmpty ? nil : typedToken), "Couldn't save Beszel")
  }

  private func send(_ update: BeszelUpdate, _ what: String) async {
    busy = true
    defer { busy = false }

    if let answer = await app.attempt(what, { try await $0.save(update) }) {
      read.set(answer)
      reset()
      await app.homeSources.loadServers()
    }
  }
}

struct BeszelStatusSection: View {
  let saved: BeszelSettings

  var body: some View {
    Section {
      LabeledContent("Status", value: ConnectorState.text(saved.tokenSet ? saved.status?.connected : nil))

      if let systems = saved.status?.systems {
        LabeledContent("Systems", value: "\(systems)")
      }

      if let expires = saved.expiresAt.flatMap(ISO8601.date) {
        LabeledContent("Token good until", value: expires.formatted(date: .abbreviated, time: .omitted))
      }

      if let error = saved.status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    } footer: {
      Text(
        "Visor reads your servers' systems, stats and containers from Beszel every minute for Servers and Needs you.")
    }
    .listRowBackground(Palette.panel)
  }
}
