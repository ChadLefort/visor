import AuthenticationServices
import SwiftUI
import UIKit
import VisorKit

struct SignInView: View {
  @Environment(AppModel.self) private var app
  @State private var address = ""
  @State private var username = ""
  @State private var password = ""
  @State private var working = false
  @State private var oidcWorking = false
  @State private var error: String?
  @State private var oidcNote: String?
  @State private var scanning = false
  @State private var scanned: PairingLink?
  @State private var nearby = NearbyBrowser()
  @State private var choosing: String?
  @State private var authMethods: AuthMethods?
  @State private var probedOrigin: URL?

  private var resolvedServer: Server? {
    guard let parsed = Server.parse(address) else { return nil }

    if let pairing = app.pairing, pairing.origin == parsed.origin { return pairing }
    if let remembered = app.signInServer, remembered.origin == parsed.origin { return remembered }

    return parsed
  }

  var body: some View {
    ScrollView {
      if let pending = app.pendingTwoFactor {
        TwoFactorStepView(pending: pending) {
          withAnimation(.snappy) {
            error = nil
            app.cancelTwoFactor()
          }
        }
        .transition(.move(edge: .trailing).combined(with: .opacity))
      } else {
        credentialsStep
          .transition(.move(edge: .leading).combined(with: .opacity))
      }
    }
    .animation(.snappy, value: app.pendingTwoFactor != nil)
    .scrollDismissesKeyboard(.interactively)
    .screenBackground()
    // What was scanned is offered once the sheet is gone, as its question can't show over the sheet.
    .sheet(isPresented: $scanning, onDismiss: offerScanned) { PairingScannerSheet { scanned = $0 } }
    .trustOfferAlert()
    .task {
      seedAddressIfNeeded()
      nearby.start()
    }
    .task(id: resolvedServer) { await probeAuthMethods(for: resolvedServer) }
    .onDisappear { nearby.stop() }
    .onChange(of: app.wakes) { nearby.wake() }
    .onChange(of: app.pairing) { _, server in
      if let server { address = server.origin.absoluteString }
    }
    .onChange(of: app.signInServer) { _, server in
      if address.isEmpty, let server { address = server.origin.absoluteString }
    }
  }

  private var credentialsStep: some View {
    VStack(spacing: 28) {
      ScanningMascot(scanning: working || oidcWorking).frame(width: 96).padding(.top, 48)

      VStack(spacing: 6) {
        Wordmark(size: 30)
        Text("Sign in to the Visor on your Mac or server.")
          .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
      }

      NearbyVisors(browser: nearby, choosing: choosing) { visor in Task { await choose(visor) } }

      if let oidc = authMethods?.oidc, let server = resolvedServer {
        oidcSection(oidc, server: server)
      }

      VStack(spacing: 0) {
        field("Server", text: $address, prompt: "Server address, like visor-mac.local", content: .URL)
        Divider().overlay(Palette.borderSubtle)
        field("Username", text: $username, prompt: "Your username", content: .username)
        Divider().overlay(Palette.borderSubtle)
        SecureField("Password", text: $password, prompt: Text("Password").foregroundStyle(Palette.dim))
          .textContentType(.password)
          .padding(16)
      }
      .panel()

      if let error = error ?? app.signedOutReason ?? cleartextNote {
        Text(error).font(.footnote).foregroundStyle(Palette.red).multilineTextAlignment(.center)
      }

      Button {
        Task { await submit() }
      } label: {
        Group {
          if working { MascotDashes() } else { Text("Sign in").fontWeight(.semibold) }
        }
        .frame(maxWidth: .infinity, minHeight: 30)
      }
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
      .disabled(working || oidcWorking || resolvedServer == nil)

      Button {
        scanning = true
      } label: {
        Label("Scan the code from Add a phone", systemImage: "qrcode.viewfinder").frame(
          maxWidth: .infinity, minHeight: 30)
      }
      .buttonStyle(.glass)
      .disabled(working || oidcWorking)

      if app.pairing?.authority != nil {
        Label("Paired with Visor's certificate. Sign in to finish.", systemImage: "checkmark.shield")
          .font(.footnote).foregroundStyle(Palette.accent)
      }
    }
    .padding(20)
  }

  private func oidcSection(_ oidc: OidcMethod, server: Server) -> some View {
    VStack(spacing: 14) {
      Button {
        Task { await signInWithOidc(server: server) }
      } label: {
        Group {
          if oidcWorking {
            MascotDashes()
          } else {
            Label("Sign in with \(oidc.displayName)", systemImage: Self.oidcSymbol(for: oidc.presetKind))
              .fontWeight(.semibold)
          }
        }
        .frame(maxWidth: .infinity, minHeight: 30)
      }
      .buttonStyle(.glassProminent)
      .tint(Color(hexString: oidc.color) ?? Palette.accent)
      .foregroundStyle(Color(hexString: oidc.ink) ?? .white)
      .disabled(working || oidcWorking)

      if let oidcNote {
        Text(oidcNote).font(.footnote).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
      }

      HStack(spacing: 12) {
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
        Text("or").font(.caption).foregroundStyle(Palette.dim)
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      }
      .accessibilityHidden(true)
    }
  }

  private func field(_ label: String, text: Binding<String>, prompt: String, content: UITextContentType) -> some View {
    TextField(label, text: text, prompt: Text(prompt).foregroundStyle(Palette.dim))
      .textContentType(content)
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .keyboardType(content == .URL ? .URL : .default)
      .padding(16)
  }

  // A typed http:// address, which Server.parse turns down off this iPhone.
  private var cleartextNote: String? {
    guard resolvedServer == nil, address.lowercased().hasPrefix("http://") else { return nil }

    return "Visor signs in over https:// only, so your password never crosses the network in the clear."
  }

  private func offerScanned() {
    guard let link = scanned else { return }

    scanned = nil
    app.pair(link)
  }

  private func seedAddressIfNeeded() {
    guard address.isEmpty else { return }

    if let server = app.pairing ?? app.signInServer ?? app.pendingTwoFactor?.server {
      address = server.origin.absoluteString
    }
  }

  private func probeAuthMethods(for server: Server?) async {
    guard let server else {
      authMethods = nil
      probedOrigin = nil
      oidcNote = nil

      return
    }

    if probedOrigin != server.origin {
      authMethods = nil
      oidcNote = nil
    }

    // Debounce typed URLs so we don't fire a probe on every character.
    if server != app.pairing && server != app.signInServer {
      try? await Task.sleep(for: .milliseconds(300))
      guard !Task.isCancelled else { return }
    }

    let client = VisorClient(server: server, cookie: nil)
    let methods = try? await client.authMethods()

    guard !Task.isCancelled else { return }

    probedOrigin = server.origin

    withAnimation(.snappy) { authMethods = methods }
  }

  // A nearby Visor fills in its address. Its own certificate authority, when it has one, matches
  // only the hash its own advert names, so the owner compares its fingerprint before it's trusted.
  private func choose(_ visor: NearbyVisor) async {
    choosing = visor.id
    error = nil
    oidcNote = nil
    address = visor.url.absoluteString

    do {
      if let authority = try await visor.authority() {
        app.trustOffer = TrustOffer(nearby: visor, authority: authority)
      }
    } catch {
      self.error = error.localizedDescription
    }

    choosing = nil
  }

  private func submit() async {
    guard let server = resolvedServer else { return }

    working = true
    error = nil
    oidcNote = nil

    do {
      try await app.signIn(server: server, username: username, password: password)
    } catch {
      self.error = error.localizedDescription
    }

    working = false
  }

  private func signInWithOidc(server: Server) async {
    guard let anchor = OidcWebSession.keyWindow() else {
      error = "Couldn't open the sign-in browser window."

      return
    }

    oidcWorking = true
    error = nil
    oidcNote = nil

    do {
      let pkce = try PkceChallenge()
      let client = VisorClient(server: server, cookie: nil)

      guard let startURL = client.oidcMobileStartURL(codeChallenge: pkce.challenge) else {
        throw VisorError(status: 0, message: "Couldn't build the sign-in address.")
      }

      let webSession = OidcWebSession(anchor: anchor)
      let callbackURL = try await webSession.authenticate(url: startURL)

      switch MobileAuthCallback(callbackURL) {
      case .claim(let claim):
        try await app.signInWithOidc(server: server, claim: claim, codeVerifier: pkce.verifier)
      case .error(let code):
        throw VisorError(status: 0, message: MobileAuthCallback.errorMessage(for: code))
      case nil:
        throw VisorError(status: 0, message: "Visor didn't return a sign-in claim. Try again.")
      }
    } catch let authError as ASWebAuthenticationSessionError where authError.code == .canceledLogin {
      if server.authority != nil {
        oidcNote =
          "Safari didn't trust this self-signed LAN certificate. Install Visor's trust profile in iOS Settings, or sign in with your password."
      }
    } catch {
      if OidcWebSession.isCertificateError(error) {
        self.error =
          "Safari doesn't trust this self-signed LAN certificate. Install Visor's trust profile in iOS Settings, or sign in with your password."
      } else {
        self.error = error.localizedDescription
      }
    }

    oidcWorking = false
  }

  private static func oidcSymbol(for preset: OidcPreset) -> String {
    switch preset {
    case .authentik: "shield.lefthalf.filled"
    case .authelia: "lock.shield.fill"
    case .pocketId: "person.badge.key.fill"
    case .keycloak: "key.fill"
    case .zitadel: "checkmark.shield.fill"
    case .okta: "circle.inset.filled"
    case .google: "globe"
    case .github: "chevron.left.forwardslash.chevron.right"
    case .microsoft: "square.grid.2x2.fill"
    case .custom: "person.badge.shield.checkmark.fill"
    }
  }
}

private struct TwoFactorStepView: View {
  @Environment(AppModel.self) private var app
  let pending: PendingTwoFactor
  let onBack: () -> Void

  @State private var code = ""
  @State private var usingBackupCode: Bool
  @State private var trustDevice = true
  @State private var working = false
  @State private var error: String?

  init(pending: PendingTwoFactor, onBack: @escaping () -> Void) {
    self.pending = pending
    self.onBack = onBack
    _usingBackupCode = State(initialValue: !pending.supportsTotp && pending.supportsBackupCode)
  }

  private var cleanedCode: String {
    usingBackupCode ? code.trimmingCharacters(in: .whitespacesAndNewlines) : code.filter(\.isNumber)
  }

  private var canVerify: Bool {
    usingBackupCode
      ? cleanedCode.count >= TwoFactorMethod.backupCodeMinLength
      : cleanedCode.count == TwoFactorMethod.totpCodeLength
  }

  var body: some View {
    VStack(spacing: 28) {
      ScanningMascot(scanning: working).frame(width: 96).padding(.top, 48)

      VStack(spacing: 6) {
        Text("Two-factor verification").font(.title2.weight(.semibold)).foregroundStyle(Palette.text)
        Text(
          usingBackupCode
            ? "Enter one of your backup codes for \(pending.server.origin.host() ?? "Visor")."
            : "Enter the \(TwoFactorMethod.totpCodeLength)-digit code from your authenticator app."
        )
        .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
      }

      VStack(spacing: 0) {
        if usingBackupCode {
          TextField("Backup code", text: $code, prompt: Text("Backup code").foregroundStyle(Palette.dim))
            .textInputAutocapitalization(.never)
            .autocorrectionDisabled()
            .keyboardType(.default)
            .font(.mono(16, weight: .medium))
            .padding(16)
        } else {
          TextField(
            "\(TwoFactorMethod.totpCodeLength)-digit code",
            text: $code,
            prompt: Text(String(repeating: "0", count: TwoFactorMethod.totpCodeLength)).foregroundStyle(Palette.dim)
          )
          .textContentType(.oneTimeCode)
          .keyboardType(.numberPad)
          .font(.mono(20, weight: .semibold))
          .multilineTextAlignment(.center)
          .padding(16)
        }

        Divider().overlay(Palette.borderSubtle)

        Toggle("Trust this iPhone for \(TwoFactorMethod.trustDeviceDays) days", isOn: $trustDevice)
          .tint(Palette.accent)
          .padding(16)
      }
      .id(usingBackupCode)
      .panel()

      if let error = error ?? app.signedOutReason {
        Text(error).font(.footnote).foregroundStyle(Palette.red).multilineTextAlignment(.center)
      }

      Button {
        Task { await verify() }
      } label: {
        Group {
          if working { MascotDashes() } else { Text("Verify").fontWeight(.semibold) }
        }
        .frame(maxWidth: .infinity, minHeight: 30)
      }
      .buttonStyle(.glassProminent)
      .foregroundStyle(Palette.onAccent)
      .disabled(working || !canVerify)

      if pending.supportsTotp && pending.supportsBackupCode {
        Button {
          withAnimation(.snappy) {
            usingBackupCode.toggle()
            code = ""
            error = nil
          }
        } label: {
          Text(usingBackupCode ? "Use an authenticator code" : "Use a backup code")
            .frame(maxWidth: .infinity, minHeight: 30)
        }
        .buttonStyle(.glass)
        .disabled(working)
      }

      Button {
        onBack()
      } label: {
        Label("Back to sign in", systemImage: "chevron.left").frame(maxWidth: .infinity, minHeight: 30)
      }
      .buttonStyle(.glass)
      .disabled(working)
    }
    .padding(20)
  }

  private func verify() async {
    working = true
    error = nil

    do {
      try await app.verifyTwoFactor(code: cleanedCode, isBackupCode: usingBackupCode, trustDevice: trustDevice)
    } catch {
      self.error = error.localizedDescription
    }

    working = false
  }
}

/// Runs `ASWebAuthenticationSession` with a shared Safari browser session so IdP passkeys and
/// existing logins work seamlessly.
private final class OidcWebSession: NSObject, ASWebAuthenticationPresentationContextProviding {
  private let anchor: ASPresentationAnchor
  private var session: ASWebAuthenticationSession?

  init(anchor: ASPresentationAnchor) {
    self.anchor = anchor
  }

  func authenticate(url: URL) async throws -> URL {
    defer { session = nil }

    return try await withCheckedThrowingContinuation { continuation in
      let authSession = ASWebAuthenticationSession(
        url: url, callback: .https(host: MobileAuthCallback.host, path: MobileAuthCallback.path)
      ) { callbackURL, error in
        if let callbackURL {
          continuation.resume(returning: callbackURL)
        } else {
          continuation.resume(throwing: error ?? URLError(.cancelled))
        }
      }

      authSession.presentationContextProvider = self
      authSession.prefersEphemeralWebBrowserSession = false
      session = authSession

      if !authSession.start() {
        continuation.resume(throwing: VisorError(status: 0, message: "Couldn't open the sign-in browser window."))
      }
    }
  }

  func presentationAnchor(for session: ASWebAuthenticationSession) -> ASPresentationAnchor { anchor }

  static func keyWindow() -> UIWindow? {
    let scenes = UIApplication.shared.connectedScenes.compactMap { $0 as? UIWindowScene }

    return scenes.flatMap(\.windows).first(where: \.isKeyWindow) ?? scenes.first?.windows.first
  }

  static func isCertificateError(_ error: any Error) -> Bool {
    let nsError = error as NSError

    if nsError.domain == NSURLErrorDomain {
      let certCodes: Set<Int> = [
        NSURLErrorSecureConnectionFailed,
        NSURLErrorServerCertificateHasBadDate,
        NSURLErrorServerCertificateUntrusted,
        NSURLErrorServerCertificateHasUnknownRoot,
        NSURLErrorServerCertificateNotYetValid,
        NSURLErrorClientCertificateRejected,
      ]

      if certCodes.contains(nsError.code) { return true }
    }

    if let underlying = nsError.userInfo[NSUnderlyingErrorKey] as? NSError {
      return isCertificateError(underlying)
    }

    return false
  }
}

private struct NearbyVisors: View {
  let browser: NearbyBrowser
  let choosing: String?
  let choose: (NearbyVisor) -> Void
  @State private var waited = false

  var body: some View {
    VStack(alignment: .leading, spacing: 10) {
      Text("On this network").font(.footnote.weight(.semibold)).foregroundStyle(Palette.muted).padding(.leading, 4)

      if let problem = browser.problem {
        note(problem)
      } else if browser.found.isEmpty && browser.conflicts.isEmpty {
        HStack(spacing: 10) {
          if !waited { ProgressView().controlSize(.small) }

          note(
            waited
              ? "No Visors are sharing here. Turn on Share on this network in Visor's Settings, or scan its code."
              : "Looking for Visors…")
        }
      } else {
        if !browser.found.isEmpty { found }

        ForEach(browser.conflicts, id: \.first?.id) { claims in
          note(
            "\(claims.count) Visors here claim to be \(claims[0].name), at \(claims.compactMap { $0.url.host() }.formatted()). "
              + "Only one can be. Scan the code from Add a phone on yours instead.")
        }
      }
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .task {
      try? await Task.sleep(for: .seconds(4))
      waited = true
    }
  }

  private var found: some View {
    VStack(spacing: 0) {
      ForEach(browser.found) { visor in
        Button {
          choose(visor)
        } label: {
          row(visor)
        }
        .buttonStyle(.plain)
        .accessibilityLabel("Sign in to \(visor.name)")

        if visor.id != browser.found.last?.id { Divider().overlay(Palette.borderSubtle).padding(.leading, 60) }
      }
    }
    .panel()
  }

  private func row(_ visor: NearbyVisor) -> some View {
    HStack(spacing: 14) {
      InstanceBadge(
        instance: LinkMember(url: visor.url.absoluteString, name: visor.name, color: visor.color, icon: visor.icon),
        size: 32)

      VStack(alignment: .leading, spacing: 2) {
        Text(visor.name).font(.body.weight(.medium)).foregroundStyle(Palette.text)
        Text(visor.url.host() ?? "").font(.caption).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Spacer(minLength: 0)

      if choosing == visor.id {
        ProgressView().controlSize(.small)
      } else {
        Image(systemName: "chevron.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
      }
    }
    .padding(14)
    .contentShape(.rect)
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.footnote).foregroundStyle(Palette.muted).padding(.horizontal, 4)
  }
}
