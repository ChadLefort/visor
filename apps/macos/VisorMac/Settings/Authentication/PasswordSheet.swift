import SwiftUI
import VisorKit

struct PasswordSheet: View {
  enum Kind: String, Identifiable {
    case set, change

    var id: String { rawValue }
  }

  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let kind: Kind
  let saved: () async -> Void
  @State private var current = ""
  @State private var new = ""
  @State private var again = ""
  @State private var submission = Submission()

  var body: some View {
    let action = kind == .change ? "Change password" : "Set password"

    DeskSheet(kind == .change ? "Change password" : "Set a password") {
      if kind == .change {
        SheetField(label: "Current password") {
          SecureField("Current password", text: $current, prompt: Text(verbatim: "")).textContentType(.password)
            .boardField()
        }
      }

      SheetField(label: "New password") {
        SecureField("New password", text: $new, prompt: Text(Sentences.shared.passwordLength))
          .textContentType(.newPassword).boardField()
      }

      SheetField(label: "Confirm new password") {
        SecureField("Confirm new password", text: $again, prompt: Text(verbatim: "")).textContentType(.newPassword)
          .boardField()
      }

      SheetNote(note, problem: submission.problem ?? NewPassword.problem(new, again: again))
    } actions: {
      Button("Cancel") { dismiss() }
      Button(action) { save() }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .keyboardShortcut(.defaultAction)
        .disabled(!ready)
    }
    .disabled(submission.sending)
  }

  private var ready: Bool { NewPassword.accepts(new) && new == again && (kind == .set || !current.isEmpty) }

  private var note: String {
    guard kind == .set else { return Sentences.shared.passwordChange }

    return ["You'll sign in with it from other devices and browsers.", app.owner.map(usernameNote)]
      .compactMap(\.self).joined(separator: " ")
  }

  private func usernameNote(_ owner: Owner) -> String { Sentences.shared.ownerPassword.note(for: owner.username) }

  private func save() {
    guard let client = app.homeClient else { return }

    submission.run {
      switch kind {
      case .set: try await client.setPassword(new)
      case .change: try await client.changePassword(current: current, new: new)
      }

      await saved()
      dismiss()
    }
  }
}

struct BackupCodesSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var password = ""
  @State private var codes: [String] = []
  @State private var submission = Submission()

  var body: some View {
    DeskSheet("New backup codes") {
      if codes.isEmpty {
        SheetField(label: "Password") {
          SecureField("Password", text: $password, prompt: Text(verbatim: ""))
            .textContentType(.password)
            .boardField()
            .onSubmit { make() }
        }
      } else {
        LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: Space.sm) {
          ForEach(codes, id: \.self) { Text($0).font(.mono(.body)).textSelection(.enabled) }
        }
        .padding(Space.md)
        .deskPanel(Palette.bg, radius: Space.rowRadius)
      }

      SheetNote(
        codes.isEmpty
          ? "Your old codes stop working once you make new ones."
          : "Keep these somewhere safe. Each one works once, and Visor won't show them again.",
        problem: submission.problem)
    } actions: {
      if codes.isEmpty {
        Button("Cancel") { dismiss() }
        Button("Make new codes") { make() }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
          .disabled(password.isEmpty)
      } else {
        Button("Copy codes", systemImage: "doc.on.doc") { Clipboard.copy(codes.joined(separator: "\n")) }
        Button("Done") { dismiss() }
          .buttonStyle(BoardButtonStyle(prominent: true))
          .keyboardShortcut(.defaultAction)
      }
    }
    .disabled(submission.sending)
  }

  private func make() {
    guard let client = app.homeClient, !password.isEmpty else { return }

    submission.run { codes = try await client.newBackupCodes(password: password) }
  }
}
