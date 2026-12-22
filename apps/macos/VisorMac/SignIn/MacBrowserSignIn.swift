import AppKit
import SwiftUI
import VisorKit

enum BrowserSignIn {
  static func authenticate(method: MobileSignInMethod, server: Server) async -> BrowserSignInOutcome {
    let listener = LoopbackAuthServer(theme: ThemeStore.shared.theme)

    do {
      let pkce = try PkceChallenge()
      let callbackURL = try await listener.start()
      let client = VisorClient(server: server, cookie: nil)

      guard let startURL = client.mobileSignInURL(method, codeChallenge: pkce.challenge, callback: callbackURL) else {
        listener.cancel()

        return .failed(message: "Couldn't build the sign-in address.", note: nil)
      }

      guard NSWorkspace.shared.open(startURL) else {
        listener.cancel()

        return .failed(message: "Couldn't open your default browser.", note: nil)
      }

      let callback = try await listener.waitForCallback()

      bringToFront()

      switch callback {
      case .claim(let claim):
        return .claim(claim, verifier: pkce.verifier)
      case .error(let code):
        return .failed(message: MobileAuthCallback.errorMessage(for: code), note: nil)
      }
    } catch is CancellationError {
      listener.cancel()

      return .cancelled(note: nil)
    } catch {
      listener.cancel()

      let note =
        server.authority != nil
        ? "\(SignInBrowser.browserName) may not trust this self-signed LAN certificate. \(SignInBrowser.trustAdvice), or sign in with your password."
        : nil

      return .failed(message: error.localizedDescription, note: note)
    }
  }

  private static func bringToFront() {
    #if DEBUG
      guard CaptureFrame.size == nil else { return }
    #endif

    NSApp.activate()
    let main = NSApp.windows.first { $0.identifier?.rawValue.hasPrefix(VisorWindow.main) == true }

    (main ?? NSApp.windows.first(where: \.isVisible))?.makeKeyAndOrderFront(nil)
  }

  #if DEBUG
    static let previewAddress = "https://visor.example.test"

    static let previewMethods = AuthMethods(
      passkey: true,
      oidc: OidcMethod(preset: "authentik", displayName: "Authentik", color: "#fd4b2d", ink: "#ffffff")
    )

    static func waitForPreviewCancel() async {
      let listener = LoopbackAuthServer(theme: ThemeStore.shared.theme)

      defer { listener.cancel() }

      _ = try? await listener.start()
      _ = try? await listener.waitForCallback()
    }
  #endif
}

struct MacBrowserWaitingCard: View {
  let cancel: () -> Void

  var body: some View {
    HStack(spacing: 12) {
      LoadingRing(size: .small)

      Text("Waiting for your browser…")
        .font(.subheadline.weight(.medium))
        .foregroundStyle(Palette.text)

      Spacer(minLength: 0)

      Button("Cancel", role: .cancel, action: cancel)
        .buttonStyle(BoardButtonStyle())
        .keyboardShortcut(.cancelAction)
    }
    .padding(.horizontal, 16)
    .padding(.vertical, 12)
    .deskPanel(radius: 14)
  }
}

struct MacSignInButtonStyle: ButtonStyle {
  var tint: Color?
  var ink = Palette.text
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .font(.system(size: 14, weight: tint != nil ? .semibold : .medium))
      .foregroundStyle(ink)
      .frame(maxWidth: .infinity, minHeight: 38)
      .controlGlass(in: .capsule, tint: tint)
      .overlay {
        Capsule().fill(.black.opacity(configuration.isPressed ? 0.12 : 0))
          .animation(DeskMotion.hover, value: configuration.isPressed)
          .allowsHitTesting(false)
      }
      .contentShape(.capsule)
      .vimKeyboardRing(in: Capsule())
      .opacity(enabled ? 1 : 0.45)
  }
}

extension View {
  func signInActionStyle(tint: Color? = nil, ink: Color = Palette.text) -> some View {
    buttonStyle(MacSignInButtonStyle(tint: tint, ink: ink))
  }
}
