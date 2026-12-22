import SwiftUI
import VisorKit

struct BrowserSettingsView: View {
  @Environment(AppModel.self) private var app
  let store: SettingsStore
  @State private var endpoint = ""

  var body: some View {
    SettingsList {
      Section {
        LabeledContent {
          TextField("Chrome debugging address", text: $endpoint, prompt: Text(verbatim: "http://127.0.0.1:9222"))
            .labelsHidden()
            .boardField()
            .frame(width: 320)
            .onSubmit(saveEndpoint)
        } label: {
          Text("Debugging address")
          Text("Optional")
        }
      } header: {
        HStack(spacing: Space.xs) {
          Image("Brand-Chrome").resizable().scaledToFit().frame(width: 18, height: 18)
          Text("Chrome")
        }
      } footer: {
        Text(
          verbatim:
            "For a Chrome that's already running with remote debugging, like http://127.0.0.1:9222 with no path. Press Return to save."
        )
      }
      .listRowBackground(Palette.panel)

      SearchEngineSection(store: store)

      NewTabSettingsSection()

      if CEFRuntime.shared.isBundled { BrowserExtensionsSection() }
    }
    .onAppear { endpoint = store.value(.chromeEndpoint)?.string ?? "" }
    .onChange(of: store.value(.chromeEndpoint)?.string) { endpoint = $1 ?? "" }
    .onDisappear { store.discard() }
  }

  private func saveEndpoint() {
    let typed = endpoint.trimmingCharacters(in: .whitespaces)

    store.stage(.chromeEndpoint, typed.isEmpty ? .null : .string(typed))
    Task { await store.save(app.queries) }
  }
}

struct BrowserExtensionView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  private var pairings: Cached<[ExtensionPairing]>? {
    app.homeClient.map { app.queries(for: $0)[BrowserExtensionService.pairings] }
  }
  @State private var code: ExtensionCode?
  @State private var revoking: ExtensionPairing?

  var body: some View {
    SettingsList {
      Section {
        if let code, Date.now.timeIntervalSince1970 * 1000 < code.expiresAt {
          LabeledContent("Connection code") {
            HStack(spacing: Space.sm) {
              Text(code.code).font(.mono(13)).textSelection(.enabled).lineLimit(1).truncationMode(.middle)
              Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(code.code) }
                .labelStyle(.iconOnly)
                .buttonStyle(HoverRowStyle(radius: 6))
                .foregroundStyle(Palette.muted)
                .hint("Copy code")
            }
          }
        }

        SettingsAction(title: "Connect an extension") { Button("New connection code") { newCode() } }
      } header: {
        HStack(spacing: Space.xs) {
          Image("Brand-Chrome").resizable().scaledToFit().frame(width: 18, height: 18)
          Text("Chrome extension")
        }
      } footer: {
        Text(codeFooter)
      }
      .listRowBackground(Palette.panel)

      Section {
        let connected = pairings?.value?.filter { $0.revokedAt == nil } ?? []

        if connected.isEmpty {
          Text(pairings?.problem ?? "No extensions connected.").foregroundStyle(Palette.muted)
        } else {
          ForEach(connected) { pairing in row(pairing) }
        }
      } header: {
        Text("Connected extensions")
      }
      .listRowBackground(Palette.panel)
    }
    .confirmationDialog(
      "Revoke extension access?", isPresented: $revoking.shown(), titleVisibility: .visible, presenting: revoking
    ) { pairing in
      Button("Revoke access", role: .destructive) { revoke(pairing) }
    } message: { _ in
      Text("That extension stops reaching Visor until it connects with a new code.")
    }
    .task {
      if let every = BrowserExtensionService.pairingPoll {
        await pairings?.poll(every: every, while: true, seen: window.seen)
      }
    }
  }

  private var codeFooter: String {
    guard let code else {
      return "Make a code, then paste it into Visor's Chrome extension. Keep this Visor open there."
    }

    let until = Date(timeIntervalSince1970: code.expiresAt / 1000)

    return until < .now
      ? "This code has expired. Make a new one to connect."
      : "Paste it into the Chrome extension. It expires at \(until.formatted(date: .omitted, time: .shortened))."
  }

  private func row(_ pairing: ExtensionPairing) -> some View {
    HStack(spacing: Space.sm) {
      Image("Brand-Chrome").resizable().scaledToFit().frame(width: 18, height: 18).frame(width: 22)

      VStack(alignment: .leading, spacing: 2) {
        Text(
          "Connected \(Date(timeIntervalSince1970: pairing.createdAt / 1000).formatted(date: .abbreviated, time: .shortened))"
        )
        Text(pairing.extensionId).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }

      Spacer(minLength: Space.md)

      Button("Revoke…", role: .destructive) { revoking = pairing }.buttonStyle(BoardButtonStyle())
    }
    .padding(.vertical, Space.xxs)
    .contextMenu { Button("Revoke…", role: .destructive) { revoking = pairing } }
  }

  private func newCode() {
    guard let client = app.homeClient else { return }

    Task {
      code = await app.attempt("Couldn't make a connection code", on: client) { try await $0.newExtensionCode() }
      await pairings?.refresh()
    }
  }

  private func revoke(_ pairing: ExtensionPairing) {
    guard let client = app.homeClient else { return }

    Task {
      await app.attempt("Couldn't revoke the extension", on: client) { try await $0.revokeExtension(pairing.id) }
      await pairings?.refresh()
    }
  }
}
