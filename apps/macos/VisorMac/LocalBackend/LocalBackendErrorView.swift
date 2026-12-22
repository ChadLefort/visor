import AppKit
import SwiftUI
import VisorKit

struct LocalBackendErrorView: View {
  @Environment(AppModel.self) private var app
  let failure: LocalBackendFailure
  @State private var copied = false

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(spacing: Space.xl) {
          MascotMark(glow: failure.code == .noClaim ? Palette.yellow : Palette.red)
            .frame(width: 84)

          VStack(spacing: Space.xs) {
            Text(failure.title)
              .font(.system(size: 22, weight: .semibold))
              .foregroundStyle(Palette.text)
              .multilineTextAlignment(.center)
              .accessibilityAddTraits(.isHeader)

            Text(failure.message)
              .font(.system(size: 14))
              .foregroundStyle(Palette.muted)
              .multilineTextAlignment(.center)
              .textSelection(.enabled)
              .fixedSize(horizontal: false, vertical: true)
          }

          logCard

          HStack(spacing: Space.sm) {
            Button("Retry") { app.launchLocalBackend() }
              .buttonStyle(BoardButtonStyle(prominent: true, height: 36))
              .keyboardShortcut(.defaultAction)
              .accessibilityIdentifier("local-backend-retry")

            Button(failure.code == .noClaim ? "Sign in with password" : "Connect to another Visor") {
              app.signInManuallyFromLocalFailure()
            }
            .buttonStyle(BoardButtonStyle(height: 36))
            .accessibilityIdentifier("local-backend-sign-in")
          }
        }
        .frame(maxWidth: 520)
        .padding(.horizontal, Space.xxl)
        .padding(.vertical, Space.xxxl)
        .frame(maxWidth: .infinity, minHeight: geometry.size.height)
      }
      .scrollEdgeFades()
    }
  }

  private var logCard: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.sm) {
        Text("Backend log").font(.system(size: 14, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        Spacer(minLength: Space.sm)

        Button(copied ? "Copied" : "Copy path") { copyPath() }
          .cardAction()

        Button("Reveal in Finder") { revealLog() }
          .cardAction()
          .disabled(revealTarget == nil)
      }
      .padding(.horizontal, Space.lg)
      .padding(.vertical, Space.sm)

      Rectangle().fill(CardLook.hairline).frame(height: 1)

      Text(LocalBackendBundle.displayPath(failure.logPath))
        .font(.mono(12.5))
        .foregroundStyle(Palette.text)
        .textSelection(.enabled)
        .frame(maxWidth: .infinity, alignment: .leading)
        .fixedSize(horizontal: false, vertical: true)
        .padding(.horizontal, Space.lg)
        .padding(.vertical, Space.md)
        .accessibilityIdentifier("local-backend-log-path")
    }
    .boardCard()
  }

  private var revealTarget: URL? {
    let file = URL(filePath: failure.logPath)

    if FileManager.default.fileExists(atPath: file.path) { return file }

    let folder = file.deletingLastPathComponent()

    return FileManager.default.fileExists(atPath: folder.path) ? folder : nil
  }

  private func copyPath() {
    NSPasteboard.general.clearContents()
    NSPasteboard.general.setString(failure.logPath, forType: .string)
    copied = true
    Task {
      try? await Task.sleep(for: .seconds(1.5))
      copied = false
    }
  }

  private func revealLog() {
    guard let target = revealTarget else { return }

    NSWorkspace.shared.activateFileViewerSelecting([target])
  }
}

struct LocalBackendStoppedView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    GeometryReader { geometry in
      ScrollView {
        VStack(spacing: Space.xl) {
          MascotMark(glow: Palette.dim)
            .frame(width: 84)

          VStack(spacing: Space.xs) {
            Text("Visor's backend is stopped")
              .font(.system(size: 22, weight: .semibold))
              .foregroundStyle(Palette.text)
              .multilineTextAlignment(.center)
              .accessibilityAddTraits(.isHeader)

            Text("Start the local backend to resume chats and live updates on this Mac.")
              .font(.system(size: 14))
              .foregroundStyle(Palette.muted)
              .multilineTextAlignment(.center)
              .fixedSize(horizontal: false, vertical: true)
          }

          HStack(spacing: Space.sm) {
            Button("Start backend") { app.launchLocalBackend() }
              .buttonStyle(BoardButtonStyle(prominent: true, height: 36))
              .keyboardShortcut(.defaultAction)
              .accessibilityIdentifier("local-backend-start")

            Button("Connect to another Visor") { app.signInManuallyFromLocalFailure() }
              .buttonStyle(BoardButtonStyle(height: 36))
              .accessibilityIdentifier("local-backend-sign-in")
          }
        }
        .frame(maxWidth: 520)
        .padding(.horizontal, Space.xxl)
        .padding(.vertical, Space.xxxl)
        .frame(maxWidth: .infinity, minHeight: geometry.size.height)
      }
      .scrollEdgeFades()
    }
  }
}
