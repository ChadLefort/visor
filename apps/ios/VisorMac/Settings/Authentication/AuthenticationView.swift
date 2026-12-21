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

        if let oidc = details.oidc, oidc.configured { singleSignOnSection(oidc) }

        localSection(details)
      } else if let problem = details.problem {
        Section { Text(problem).foregroundStyle(Palette.muted) }.listRowBackground(Palette.panel)
      } else {
        GhostSections(label: "Loading how you sign in", rows: [1, 1, 1, 1])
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
      Button("Turn Off", role: .destructive) {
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
          Button("Change Password…") { password = .change }
        } else if details.canSetPassword {
          Button("Set Password…") { password = .set }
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
        if on { Button("New Backup Codes…") { codes = true } }
      }
    } header: {
      Text("Two-factor authentication")
    } footer: {
      Text(
        on
          ? "Backup codes sign you in when your authenticator app can't. Turn two-factor off from Visor in a browser."
          : "Turn it on from Visor in a browser.")
    }
    .listRowBackground(Palette.panel)
  }

  @ViewBuilder
  private func passkeySection(_ details: AuthenticationDetails) -> some View {
    Section {
      if passkeys.loading {
        GhostRows(label: "Loading passkeys", count: 1)
      } else if let list = passkeys.value, !list.isEmpty {
        ForEach(list) { passkey in passkeyRow(passkey) }
      } else {
        Text(passkeys.problem ?? "No passkeys yet.").foregroundStyle(Palette.muted)
      }
    } header: {
      Text("Passkeys")
    } footer: {
      Text(
        details.passkeysAvailable == false
          ? "Passkeys need Visor at an HTTPS address." : "Add a passkey from Visor in a browser at its own address.")
    }
    .listRowBackground(Palette.panel)
  }

  private func passkeyRow(_ passkey: PasskeySummary) -> some View {
    HStack(spacing: Space.sm) {
      Image(systemName: "person.badge.key").foregroundStyle(Palette.muted).frame(width: 22)

      VStack(alignment: .leading, spacing: 2) {
        Text(passkey.name ?? "Passkey")
        Text(Self.passkeyDetail(passkey)).font(.system(size: 12)).foregroundStyle(Palette.muted)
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
      LabeledContent("Provider", value: oidc.displayName)
      LabeledContent("Status", value: oidc.enabled ? "On" : "Off")
      SettingsAction(title: "Linked account", value: oidc.linked ? (oidc.boundEmail ?? "Linked") : "Not linked") {
        if oidc.linked { Button("Unlink…") { unlinking = true } }
      }
    } header: {
      Text("Single sign-on")
    } footer: {
      Text("Set up the provider from Visor in a browser.")
    }
    .listRowBackground(Palette.panel)
  }

  private func localSection(_ details: AuthenticationDetails) -> some View {
    Section {
      SettingsAction(title: "Sign in without a password", value: Self.localTrust(details.localTrust)) {
        if details.canRevokeLocalTrust { Button("Turn Off…") { revoking = true } }
      }
    } header: {
      Text("Computer Visor runs on")
    } footer: {
      Text("Visor's own app on that computer can sign in as you without a password.")
    }
    .listRowBackground(Palette.panel)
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
