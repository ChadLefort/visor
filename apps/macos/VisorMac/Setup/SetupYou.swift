import SwiftUI
import VisorKit

struct SetupYou: View {
  @Environment(AppModel.self) private var app
  @Bindable var draft: SetupDraft
  @State private var details = Resource<AuthenticationDetails>()
  @State private var settingPassword = false

  var body: some View {
    VStack(spacing: Space.md) {
      VStack(alignment: .leading, spacing: Space.xl) {
        ProfilePhotoField()

        VStack(alignment: .leading, spacing: Space.xs) {
          Text("Name").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)

          TextField("Name", text: $draft.name, prompt: Text("Your name"))
            .labelsHidden()
            .textContentType(.name)
            .boardField()
        }
      }
      .padding(Space.xl)
      .boardCard()

      if let details = details.value, details.passwordConfigured || details.canSetPassword {
        HStack(spacing: Space.md) {
          Image(systemName: "iphone").font(.system(size: 18, weight: .light)).foregroundStyle(Palette.muted)
            .frame(width: 24)

          SettingsLabel(title: copy.title, detail: detail(details))

          if details.passwordConfigured {
            Label("Password set", systemImage: "checkmark.circle").font(.system(size: 13))
              .foregroundStyle(Palette.green)
          } else {
            Button("Set password…") { settingPassword = true }.buttonStyle(BoardButtonStyle())
          }
        }
        .padding(.horizontal, Space.xl)
        .padding(.vertical, Space.md)
        .boardCard()
      }
    }
    .sheet(isPresented: $settingPassword) { PasswordSheet(kind: .set) { await load() } }
    .task { await load() }
  }

  private var copy: Sentences.OwnerPassword { Sentences.shared.ownerPassword }

  private func detail(_ details: AuthenticationDetails) -> String {
    guard details.passwordConfigured, let owner = app.owner else { return copy.about }

    return copy.note(for: owner.username)
  }

  private func load() async { await details.load(app.homeClient) { try await $0.authenticationDetails() } }
}
