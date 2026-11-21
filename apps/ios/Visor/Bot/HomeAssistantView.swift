import SwiftUI
import VisorKit

/// Home Assistant's address and token, and voice through its assistants, as the web's connector edits them.
struct HomeAssistantView: View {
  @Environment(AppModel.self) private var app
  @State private var saved: HomeAssistant?
  @State private var failure: String?
  @State private var url = ""
  @State private var token = ""
  @State private var busy = false
  /// Shown once, after it's made; never read back from Visor.
  @State private var setupCode: String?

  var body: some View {
    List {
      if let saved {
        HomeAssistantStatusSection(saved: saved)
        connection(saved)
        HomeAssistantVoiceSection(
          saved: saved, setupCode: setupCode, busy: busy, create: createVoiceKey, remove: removeVoiceKey)
      } else if failure == nil {
        GhostSections(label: "Loading Home Assistant", rows: [1, 2, 2])
      }
    }
    .scrollContentBackground(.hidden)
    .screenBackground()
    .navigationTitle("Home Assistant")
    .overlay { if saved == nil { BotFailure(failure: failure) } }
    .disabled(busy)
    .safeAreaInset(edge: .bottom) {
      if dirty {
        SaveBar(
          count: (url != (saved?.url ?? "") ? 1 : 0) + (token.isEmpty ? 0 : 1), canSave: tokenValid && !busy,
          discard: reset,
          save: save)
      }
    }
    .task { await load() }
    .refreshable { await load() }
  }

  private func connection(_ saved: HomeAssistant) -> some View {
    Section {
      TextField("http://homeassistant.local:8123", text: $url)
        .keyboardType(.URL)
        .textContentType(.URL)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
      SecureField(saved.tokenSet ? "Saved. Type a new one to replace it." : "Long-lived access token", text: $token)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
    } header: {
      Text("Address and access token")
    } footer: {
      Text(
        tokenValid
          ? "Make a long-lived access token at the bottom of the Security tab of your Home Assistant profile. Visor keeps it in its database and never shows it again."
          : "That's too short for a Home Assistant access token."
      )
    }
    .listRowBackground(Palette.panel)
  }

  private var dirty: Bool { saved != nil && (url != (saved?.url ?? "") || !token.isEmpty) }

  private var typedToken: String { token.trimmingCharacters(in: .whitespacesAndNewlines) }

  private var tokenValid: Bool { token.isEmpty || typedToken.count >= 20 }

  private func reset() {
    url = saved?.url ?? ""
    token = ""
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      let read = try await client.get("/api/home-assistant", as: HomeAssistant.self)
      let untouched = !dirty

      saved = read
      failure = nil
      if untouched { reset() }
    } catch {
      failure = error.localizedDescription
    }
  }

  /// Leaving the token out keeps the saved one, and the model, fast mode and light rings stay as they are.
  private func save() async {
    await run("Couldn't save Home Assistant") { client in
      let update = HomeAssistantUpdate(
        url: url.trimmingCharacters(in: .whitespacesAndNewlines), token: token.isEmpty ? nil : typedToken)

      saved = try await client.post("/api/home-assistant", update, as: HomeAssistant.self)
      reset()
    }
  }

  private func createVoiceKey() {
    Task {
      await run("Couldn't make a voice setup code") { client in
        setupCode = try await client.post("/api/home-assistant/voice-key", as: VoiceSetup.self).setupCode
        saved = try await client.get("/api/home-assistant", as: HomeAssistant.self)
      }
    }
  }

  private func removeVoiceKey() {
    Task {
      await run("Couldn't turn off voice") { client in
        setupCode = nil
        saved = try await client.post("/api/home-assistant/voice-key/remove", as: HomeAssistant.self)
      }
    }
  }

  private func run(_ what: String, _ action: (VisorClient) async throws -> Void) async {
    guard let client = app.client else { return }

    busy = true
    defer { busy = false }

    await app.attempt(what) { _ in try await action(client) }
  }
}

/// What `POST /api/home-assistant` takes from the phone: the address, and a token only when replacing it.
nonisolated struct HomeAssistantUpdate: Encodable {
  let url: String
  let token: String?
}

/// Whether Visor reaches Home Assistant, and what it found there.
struct HomeAssistantStatusSection: View {
  let saved: HomeAssistant

  var body: some View {
    Section {
      LabeledContent("Status", value: state)

      if saved.tokenSet {
        if let version = saved.status?.version { LabeledContent("Version", value: version) }
        LabeledContent("Voice", value: saved.voiceKeySet ? "On" : "Off")
      }

      if let error = saved.status?.error { Text(error).font(.footnote).foregroundStyle(Palette.red) }
    }
    .listRowBackground(Palette.panel)
  }

  private var state: String {
    guard saved.tokenSet, let status = saved.status else { return "Not set up" }

    return status.connected ? "Connected to \(status.location ?? "Home Assistant")" : "Can't reach it"
  }
}

/// Talking to Visor through Home Assistant's voice assistants: the setup code, shown once, and turning it off.
struct HomeAssistantVoiceSection: View {
  let saved: HomeAssistant
  let setupCode: String?
  let busy: Bool
  let create: () -> Void
  let remove: () -> Void

  var body: some View {
    Section {
      if let setupCode { SetupCodeRow(code: setupCode) }

      Button(saved.voiceKeySet ? "New setup code" : "Set up voice", systemImage: "key", action: create)
        .disabled(busy || saved.address == nil)

      if saved.voiceKeySet {
        Button("Turn off voice", systemImage: "mic.slash", role: .destructive, action: remove).disabled(busy)
      }
    } header: {
      Text("Voice")
    } footer: {
      Text(footer)
    }
    .listRowBackground(Palette.panel)
  }

  private var footer: String {
    if saved.address == nil {
      return
        "Voice needs LAN sharing on, so Home Assistant can reach Visor. Set a password in Settings and start the desktop app with its certificate."
    }

    if setupCode != nil {
      return
        "It's shown once. In Home Assistant, add the Visor integration from Settings, Devices & services, paste the code, then pick Visor as an assistant's conversation agent in Voice assistants."
    }

    return "Talk to Visor through Home Assistant's voice assistants. Each day's requests share one chat."
  }
}

/// The voice setup code, selectable and with Copy.
struct SetupCodeRow: View {
  let code: String
  @State private var copied = false

  var body: some View {
    VStack(alignment: .leading, spacing: 8) {
      Text(code).font(.mono(12)).foregroundStyle(Palette.text).lineLimit(4).truncationMode(.middle).textSelection(
        .enabled)

      Button(copied ? "Copied" : "Copy setup code", systemImage: copied ? "checkmark" : "doc.on.doc") {
        UIPasteboard.general.string = code
        copied = true
      }
      .buttonStyle(.glass)
    }
    .padding(.vertical, 4)
  }
}
