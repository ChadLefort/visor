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
  @State private var problem: String?
  @State private var busy = false

  var body: some View {
    Form {
      Section {
        if kind == .change { SecureField("Current password", text: $current).textContentType(.password).boardField() }

        SecureField("New password", text: $new).textContentType(.newPassword).boardField()
        SecureField("Confirm new password", text: $again).textContentType(.newPassword).boardField()
      } header: {
        Text(kind == .change ? "Change Password" : "Set a Password").font(.title3.weight(.semibold))
      } footer: {
        Text(
          problem
            ?? (kind == .change
              ? "Other devices stay signed in." : "You'll sign in with it from other devices and browsers.")
        )
        .foregroundStyle(problem == nil ? Palette.muted : Palette.red)
      }
    }
    .formStyle(.grouped)
    .scrollDisabled(true)
    .frame(width: 460)
    .fixedSize(horizontal: false, vertical: true)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      HStack {
        Spacer()
        Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
        Button(kind == .change ? "Change Password" : "Set Password") { Task { await save() } }
          .keyboardShortcut(.defaultAction)
          .disabled(!ready || busy)
      }
      .padding(.horizontal, Space.xl)
      .padding(.bottom, Space.lg)
    }
    .disabled(busy)
  }

  private var ready: Bool { !new.isEmpty && new == again && (kind == .set || !current.isEmpty) }

  private func save() async {
    guard let client = app.homeClient else { return }

    busy = true
    defer { busy = false }

    do {
      switch kind {
      case .set: try await client.setPassword(new)
      case .change: try await client.changePassword(current: current, new: new)
      }

      await saved()
      dismiss()
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}

struct BackupCodesSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @State private var password = ""
  @State private var codes: [String] = []
  @State private var problem: String?
  @State private var busy = false

  var body: some View {
    Form {
      Section {
        if codes.isEmpty {
          SecureField("Password", text: $password)
            .textContentType(.password)
            .boardField()
            .onSubmit { Task { await make() } }
        } else {
          LazyVGrid(columns: [GridItem(.flexible()), GridItem(.flexible())], alignment: .leading, spacing: Space.xs) {
            ForEach(codes, id: \.self) { Text($0).font(.mono(14)).textSelection(.enabled) }
          }
          .padding(.vertical, Space.xs)
        }
      } header: {
        Text("New Backup Codes").font(.title3.weight(.semibold))
      } footer: {
        Text(
          problem
            ?? (codes.isEmpty
              ? "Your old codes stop working once you make new ones."
              : "Keep these somewhere safe. Each one works once, and Visor won't show them again.")
        )
        .foregroundStyle(problem == nil ? Palette.muted : Palette.red)
      }
    }
    .formStyle(.grouped)
    .scrollDisabled(true)
    .frame(width: 460)
    .fixedSize(horizontal: false, vertical: true)
    .safeAreaInset(edge: .bottom, spacing: 0) {
      HStack {
        if !codes.isEmpty { Button("Copy Codes") { Clipboard.copy(codes.joined(separator: "\n")) } }

        Spacer()

        if codes.isEmpty {
          Button("Cancel", role: .cancel) { dismiss() }.keyboardShortcut(.cancelAction)
          Button("Make New Codes") { Task { await make() } }
            .keyboardShortcut(.defaultAction)
            .disabled(password.isEmpty || busy)
        } else {
          Button("Done") { dismiss() }.keyboardShortcut(.defaultAction)
        }
      }
      .padding(.horizontal, Space.xl)
      .padding(.bottom, Space.lg)
    }
    .disabled(busy)
  }

  private func make() async {
    guard let client = app.homeClient, !password.isEmpty else { return }

    busy = true
    defer { busy = false }

    do {
      codes = try await client.newBackupCodes(password: password)
      problem = nil
    } catch {
      problem = VisorError.reaching(client.host, failed: error)?.message
    }
  }
}
