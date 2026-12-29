import SwiftUI
import VisorKit

struct AuthenticationView: View {
  @Environment(AppModel.self) private var app
  @State private var details = Resource<AuthenticationDetails>()
  @State private var passkeys = Resource<[PasskeySummary]>()
  @State private var password: PasswordSheet.Kind?
  @State private var codes = false
  @State private var renaming: PasskeySummary?
  @State private var newName = ""
  @State private var removing: PasskeySummary?
  @State private var revoking = false
  @State private var unlinking = false

  var body: some View {
    SettingsList {
      if let details = details.value {
        passwordSection(details)
        twoFactorSection(details)
        passkeySection(details)

        if let oidc = details.oidc { singleSignOnSection(oidc) }

        localSection(details)
      } else if let problem = details.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(
          label: "Loading how you sign in",
          sections: [
            GhostSection("Password", [.button("Password"), .value("This session signed in with")]),
            GhostSection("Two-factor authentication", [.button("Two-factor codes")]),
            GhostSection("Passkeys", [.item]),
            GhostSection("Computer Visor runs on", [.button("Sign in without a password")]),
          ])
      }
    }
    .sheet(item: $password) { kind in PasswordSheet(kind: kind) { await reload() } }
    .sheet(isPresented: $codes) { BackupCodesSheet() }
    .alert("Rename passkey", isPresented: $renaming.shown()) {
      TextField("Name", text: $newName)
      Button("Cancel", role: .cancel) {}
      Button("Rename") { rename() }.disabled(newName.trimmingCharacters(in: .whitespaces).isEmpty)
    }
    .confirmationDialog(
      "Remove this passkey?", isPresented: $removing.shown(), titleVisibility: .visible,
      presenting: removing
    ) { passkey in
      Button("Remove", role: .destructive) { remove(passkey) }
    } message: { _ in
      Text("Sessions it signed in end, and it can't sign in to this Visor again.")
    }
    .confirmationDialog("Turn off sign-in from this computer?", isPresented: $revoking, titleVisibility: .visible) {
      Button("Turn off", role: .destructive) {
        change("Couldn't turn off sign-in from this computer") { try await $0.revokeLocalTrust() }
      }
    } message: {
      Text(
        "The app on the computer Visor runs on asks for your password again. Password sessions and running tasks carry on."
      )
    }
    .confirmationDialog("Unlink single sign-on?", isPresented: $unlinking, titleVisibility: .visible) {
      Button("Unlink", role: .destructive) {
        change("Couldn't unlink single sign-on") { _ = try await $0.unlinkSingleSignOn() }
      }
    } message: {
      Text("Sessions it signed in end. You can link it again from Visor in a browser.")
    }
    .task { await reload() }
  }

  private func passwordSection(_ details: AuthenticationDetails) -> some View {
    Section {
      SettingsAction(title: "Password", value: details.passwordConfigured ? "Set" : "Not set") {
        if details.canChangePassword {
          Button("Change password…") { password = .change }
        } else if details.canSetPassword {
          Button("Set password…") { password = .set }
        }
      }

      if let source = details.authSource {
        LabeledContent("This session signed in with", value: Self.source(source))
      }
    } header: {
      Text("Password")
    }
    .listRowBackground(Palette.panel)
  }

  private func twoFactorSection(_ details: AuthenticationDetails) -> some View {
    let on = details.twoFactorEnabled == true

    return Section {
      SettingsAction(title: "Two-factor codes", value: on ? "On" : "Off") {
        if on { Button("New backup codes…") { codes = true } }
        if details.passwordConfigured { browser(on ? "Turn off in browser" : "Set up in browser") }
      }
    } header: {
      Text("Two-factor authentication")
    } footer: {
      Text(
        on
          ? "Backup codes sign you in when your authenticator app can't."
          : details.passwordConfigured
            ? "Asks for a code from your authenticator app after your password." : "Set a password first.")
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func passkeySection(_ details: AuthenticationDetails) -> some View {
    Section {
      if passkeys.loading {
        GhostRows(label: "Loading passkeys", count: 1, row: .item)
      } else if let list = passkeys.value, !list.isEmpty {
        ForEach(list) { passkey in passkeyRow(passkey) }
      } else {
        Text(passkeys.problem ?? "No passkeys yet.").foregroundStyle(Palette.muted)
      }
    } header: {
      HStack(spacing: Space.sm) {
        Text("Passkeys")
        Spacer(minLength: Space.md)
        if details.passkeysAvailable != false { browser("Add in browser").buttonStyle(BoardButtonStyle()) }
      }
    } footer: {
      Text(
        details.passkeysAvailable == false
          ? "Passkeys need Visor at an HTTPS address."
          : "A passkey belongs to the address it's made at, so a browser makes it at Visor's own.")
    }
    .listRowBackground(Palette.panel)
  }

  private func passkeyRow(_ passkey: PasskeySummary) -> some View {
    HStack(spacing: Space.sm) {
      Image(systemName: "person.badge.key").foregroundStyle(Palette.muted).frame(width: 22)

      VStack(alignment: .leading, spacing: 2) {
        Text(passkey.name ?? "Passkey")
        Text(Self.passkeyDetail(passkey)).font(.desk(.caption)).foregroundStyle(Palette.muted)
      }

      Spacer(minLength: Space.md)

      Menu("Actions", systemImage: "ellipsis.circle") { passkeyActions(passkey) }
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .labelStyle(.iconOnly)
        .fixedSize()
        .hint("Actions")
    }
    .padding(.vertical, Space.xxs)
    .contextMenu { passkeyActions(passkey) }
  }

  @ViewBuilder
  private func passkeyActions(_ passkey: PasskeySummary) -> some View {
    Button("Rename…") {
      newName = passkey.name ?? ""
      renaming = passkey
    }
    Button("Remove…", role: .destructive) { removing = passkey }
  }

  private func singleSignOnSection(_ oidc: SingleSignOnStatus) -> some View {
    Section {
      if oidc.configured {
        SettingsAction(title: oidc.displayName, value: oidc.enabled ? "On" : "Off") { browser("Change in browser") }
        SettingsAction(title: "Linked account", value: oidc.linked ? (oidc.boundEmail ?? "Linked") : "Not linked") {
          if oidc.linked { Button("Unlink…") { unlinking = true } }
        }
      } else {
        SettingsAction(title: "Provider", value: "Not set up") { browser("Set up in browser") }
      }
    } header: {
      Text("Single sign-on")
    } footer: {
      Text("Sign in through your identity provider, like Authentik or Google.")
    }
    .listRowBackground(Palette.panel)
  }

  private func localSection(_ details: AuthenticationDetails) -> some View {
    Section {
      SettingsAction(title: "Sign in without a password", value: Self.localTrust(details.localTrust)) {
        if details.canRevokeLocalTrust { Button("Turn off…") { revoking = true } }
      }
    } header: {
      Text("Computer Visor runs on")
    } footer: {
      Text("Visor's own app on that computer can sign in as you without a password.")
    }
    .listRowBackground(Palette.panel)
  }

  private func browser(_ title: String) -> some View {
    Button(title, systemImage: "arrow.up.forward") {
      guard let origin = app.homeClient?.server.origin, let page = SettingsSection.webPath("account") else { return }

      NSWorkspace.shared.open(origin.appending(path: page))
    }
  }

  private func reload() async {
    async let read: Void = details.load(app.homeClient) { try await $0.authenticationDetails() }
    async let keys: Void = passkeys.load(app.homeClient) { try await $0.passkeys() }

    _ = await (read, keys)
  }

  private func change(_ what: String, _ action: @escaping (VisorClient) async throws -> Void) {
    guard let client = app.homeClient else { return }

    Task {
      await app.attempt(what, on: client, action)
      await reload()
    }
  }

  private func rename() {
    guard let passkey = renaming else { return }

    let name = newName.trimmingCharacters(in: .whitespaces)

    change("Couldn't rename the passkey") { try await $0.renamePasskey(passkey.id, to: name) }
  }

  private func remove(_ passkey: PasskeySummary) {
    change("Couldn't remove the passkey") { try await $0.removePasskey(passkey.id) }
  }

  private static func source(_ source: String) -> String {
    switch source {
    case "password": "Password"
    case "passkey": "Passkey"
    case "oidc": "Single sign-on"
    case "trusted-local": "This computer"
    default: source
    }
  }

  private static func localTrust(_ trust: String) -> String {
    switch trust {
    case "enabled": "On"
    case "disabled": "Off"
    default: "Unavailable"
    }
  }

  private static func passkeyDetail(_ passkey: PasskeySummary) -> String {
    let added = passkey.createdAt.map {
      "Added \(Date(timeIntervalSince1970: $0 / 1000).formatted(date: .abbreviated, time: .omitted))"
    }

    return [added, passkey.backedUp ? "Synced" : "This device only"].compactMap(\.self).joined(separator: " · ")
  }
}
