import SwiftUI
import VisorKit

struct SignInView: View {
  @Environment(AppModel.self) private var app
  @State private var address = ""
  @State private var username = ""
  @State private var password = ""
  @State private var working = false
  @State private var browserWorking: MobileSignInMethod?
  #if os(macOS)
    @State private var browserTask: Task<Void, Never>?
  #endif
  @State private var error: String?
  @State private var browserNote: String?
  @State private var scanning = false
  @State private var scanned: PairingLink?
  @State private var nearby: NearbyBrowser
  @State private var choosing: String?
  @State private var authMethods: AuthMethods?
  @State private var probedOrigin: URL?

  private let inSheet: Bool

  init(nearby: NearbyBrowser = NearbyBrowser(), inSheet: Bool = false) {
    _nearby = State(initialValue: nearby)
    self.inSheet = inSheet
  }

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
    .defaultScrollAnchor(ThisDevice.centersForms ? .center : .top, for: .alignment)
    .animation(.snappy, value: app.pendingTwoFactor != nil)
    .scrollDismissesKeyboard(.interactively)
    .scrollEdgeFades()
    .screenBackground()
    // What was scanned is offered once the sheet is gone, as its question can't show over the sheet.
    .sheet(isPresented: $scanning, onDismiss: offerScanned) { PairingScannerSheet { scanned = $0 } }
    .trustOfferAlert()
    .task {
      seedAddressIfNeeded()
      nearby.start()
    }
    .task(id: resolvedServer) { await probeAuthMethods(for: resolvedServer) }
    .onDisappear {
      cancelBrowserSignIn()
      nearby.stop()
    }
    .onChange(of: resolvedServer) { previous, next in
      if previous != nil, previous != next, browserWorking != nil { cancelBrowserSignIn() }
    }
    .onChange(of: app.wakes) { nearby.wake() }
    .onChange(of: app.pairing) { _, server in
      if let server { address = server.origin.absoluteString }
    }
    .onChange(of: app.signInServer) { _, server in
      if address.isEmpty, let server { address = server.origin.absoluteString }
    }
  }

  private var credentialsStep: some View {
    VStack(spacing: inSheet ? 20 : 28) {
      if !inSheet {
        ScanningMascot(scanning: working || browserWorking != nil).frame(width: 96)
          .padding(.top, ThisDevice.centersForms ? 0 : 48)

        VStack(spacing: 6) {
          Wordmark(size: 30)

          Text("Sign in to the Visor on your Mac or server.")
            .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        }
      }

      NearbyVisors(browser: nearby, choosing: choosing) { visor in Task { await choose(visor) } }

      if let methods = authMethods, methods.passkey || methods.oidc != nil, let server = resolvedServer {
        browserSection(methods, server: server)
      }

      fields

      if needsPassword {
        VStack(spacing: 6) {
          Text(Sentences.shared.noPassword.title).font(.headline).foregroundStyle(Palette.text)
          Text(Sentences.shared.noPassword.about).font(.footnote).foregroundStyle(Palette.muted)
        }
        .multilineTextAlignment(.center)
      }

      if let error = error ?? app.signedOutReason ?? cleartextNote {
        Text(error).font(.footnote).foregroundStyle(Palette.red).multilineTextAlignment(.center)
      }

      Button {
        Task { await submit() }
      } label: {
        Group {
          if working {
            MascotDashes()
          } else {
            Text(needsPassword ? "Check again" : "Sign in").fontWeight(.semibold)
          }
        }
        .frame(maxWidth: .infinity, minHeight: 30)
      }
      .signInActionStyle(tint: Palette.accent, ink: Palette.onAccent)
      .disabled(working || browserWorking != nil || resolvedServer == nil)

      Button {
        scanning = true
      } label: {
        Label(PairingScannerSheet.title, systemImage: PairingScannerSheet.symbol).frame(
          maxWidth: .infinity, minHeight: 30)
      }
      .signInActionStyle()
      .disabled(working || browserWorking != nil)

      if app.pairing?.authority != nil {
        Label("Paired with Visor's certificate. Sign in to finish.", systemImage: "checkmark.shield")
          .font(.footnote).foregroundStyle(Palette.accent)
      }
    }
    .padding(.horizontal, inSheet ? 24 : 20)
    .padding(.top, inSheet ? 0 : 20)
    .padding(.bottom, inSheet ? 24 : 20)
    .frame(maxWidth: inSheet ? .infinity : ThisDevice.formWidth)
  }

  private var needsPassword: Bool { authMethods?.password == false }

  #if os(macOS)
    private var fields: some View {
      VStack(alignment: .leading, spacing: Space.md) {
        SheetField(label: "Server") {
          TextField("Server", text: $address, prompt: Text("visor-mac.local")).boardField()
        }

        if !needsPassword {
          SheetField(label: "Username") {
            TextField("Username", text: $username).textContentType(.username).boardField()
          }
          SheetField(label: "Password") {
            SecureField("Password", text: $password).textContentType(.password).boardField()
          }
        }
      }
      .onSubmit { Task { await submit() } }
    }
  #else
    private var fields: some View {
      VStack(spacing: 0) {
        field("Server", text: $address, prompt: "Server address, like visor-mac.local")
          .textContentType(.URL)
          .keyboardKeys(.url)

        if !needsPassword {
          Divider().overlay(Palette.borderSubtle)
          field("Username", text: $username, prompt: "Your username")
            .textContentType(.username)
          Divider().overlay(Palette.borderSubtle)
          SecureField("Password", text: $password, prompt: Text("Password").foregroundStyle(Palette.dim))
            .textContentType(.password)
            .padding(16)
        }
      }
      .textFieldStyle(.plain)
      .panel()
    }

    private func field(_ label: String, text: Binding<String>, prompt: String) -> some View {
      TextField(label, text: text, prompt: Text(prompt).foregroundStyle(Palette.dim))
        .verbatimInput()
        .padding(16)
    }
  #endif

  private func browserSection(_ methods: AuthMethods, server: Server) -> some View {
    VStack(spacing: 14) {
      #if os(macOS)
        if browserWorking != nil {
          MacBrowserWaitingCard(cancel: cancelBrowserSignIn)
        } else {
          browserButtons(methods, server: server)
        }
      #else
        browserButtons(methods, server: server)
      #endif

      if let browserNote {
        Text(browserNote).font(.footnote).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
      }

      HStack(spacing: 12) {
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
        Text("or").font(.caption).foregroundStyle(Palette.dim)
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
      }
      .accessibilityHidden(true)
    }
  }

  @ViewBuilder
  private func browserButtons(_ methods: AuthMethods, server: Server) -> some View {
    if let oidc = methods.oidc {
      Button {
        startBrowserSignIn(.oidc, server: server)
      } label: {
        browserLabel(.oidc, "Sign in with \(oidc.displayName)", icon: Self.oidcIcon(for: oidc.presetKind))
      }
      .signInActionStyle(
        tint: Color(hexString: oidc.color) ?? Palette.accent,
        ink: Color(hexString: oidc.ink) ?? .white
      )
      .disabled(working || browserWorking != nil)
    }

    if methods.passkey {
      Button {
        startBrowserSignIn(.passkey, server: server)
      } label: {
        browserLabel(.passkey, "Sign in with a passkey", icon: Image(systemName: "person.badge.key"))
      }
      .signInActionStyle()
      .disabled(working || browserWorking != nil)
    }
  }

  private func browserLabel(_ method: MobileSignInMethod, _ title: String, icon: Image) -> some View {
    Group {
      if browserWorking == method {
        MascotDashes()
      } else {
        HStack(spacing: 6) {
          icon
          Text(title)
        }
        .fontWeight(.semibold)
      }
    }
    .frame(maxWidth: .infinity, minHeight: 30)
  }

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
    #if DEBUG && os(macOS)
      if DemoMode.panel?.hasPrefix("sign-in") == true {
        address = BrowserSignIn.previewAddress
        authMethods = BrowserSignIn.previewMethods
        probedOrigin = resolvedServer?.origin

        if DemoMode.panel == "sign-in-waiting", browserTask == nil {
          browserWorking = .oidc
          browserTask = Task {
            await BrowserSignIn.waitForPreviewCancel()
            browserWorking = nil
            browserTask = nil
          }
        }

        return
      }
    #endif

    guard address.isEmpty else { return }

    if let server = app.pairing ?? app.signInServer ?? app.pendingTwoFactor?.server {
      address = server.origin.absoluteString
    }
  }

  private func probeAuthMethods(for server: Server?) async {
    #if DEBUG && os(macOS)
      if DemoMode.panel?.hasPrefix("sign-in") == true { return }
    #endif

    guard let server else {
      authMethods = nil
      probedOrigin = nil
      browserNote = nil

      return
    }

    if probedOrigin != server.origin {
      authMethods = nil
      browserNote = nil
    }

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
    browserNote = nil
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
    browserNote = nil

    defer { working = false }

    if needsPassword {
      await probeAuthMethods(for: server)

      if needsPassword { error = Sentences.shared.noPassword.missing }

      return
    }

    do {
      try await app.signIn(server: server, username: username, password: password)
    } catch {
      self.error = error.localizedDescription
    }
  }

  private func startBrowserSignIn(_ method: MobileSignInMethod, server: Server) {
    #if os(macOS)
      guard browserWorking == nil else { return }

      browserTask = Task { await signInInBrowser(method, server: server) }
    #else
      Task { await signInInBrowser(method, server: server) }
    #endif
  }

  private func cancelBrowserSignIn() {
    #if os(macOS)
      browserTask?.cancel()
      browserTask = nil
    #endif
    browserWorking = nil
  }

  private func signInInBrowser(_ method: MobileSignInMethod, server: Server) async {
    browserWorking = method
    error = nil
    browserNote = nil

    let outcome = await BrowserSignIn.authenticate(method: method, server: server)

    guard !Task.isCancelled else { return }

    switch outcome {
    case .claim(let claim, let verifier):
      do {
        try await app.signInWithClaim(server: server, claim: claim, codeVerifier: verifier)
      } catch {
        self.error = error.localizedDescription
      }
    case .cancelled(let note):
      browserNote = note
    case .failed(let message, let note):
      error = message
      browserNote = note
    }

    guard !Task.isCancelled else { return }

    browserWorking = nil
    #if os(macOS)
      browserTask = nil
    #endif
  }

  private static func oidcIcon(for preset: OidcPreset) -> Image {
    switch preset {
    case .authentik: Image(systemName: "shield.lefthalf.filled")
    case .authelia: Image(systemName: "lock.shield.fill")
    case .pocketId: Image(systemName: "person.badge.key.fill")
    case .keycloak: Image(systemName: "key.fill")
    case .zitadel: Image(systemName: "checkmark.shield.fill")
    case .okta: Image(systemName: "circle.inset.filled")
    case .google: BrandMark.google.image
    case .github: BrandMark.github.image
    case .microsoft: Image(systemName: "square.grid.2x2.fill")
    case .custom: Image(systemName: "person.badge.shield.checkmark.fill")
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
      ScanningMascot(scanning: working).frame(width: 96).padding(.top, ThisDevice.centersForms ? 0 : 48)

      VStack(spacing: 6) {
        Text("Two-factor verification").font(.title2.weight(.semibold)).foregroundStyle(Palette.text)
        Text(
          usingBackupCode
            ? "Enter one of your backup codes for \(pending.server.origin.host() ?? "Visor")."
            : "Enter the \(TwoFactorMethod.totpCodeLength)-digit code from your authenticator app."
        )
        .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
      }

      codeFields.id(usingBackupCode)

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
      .signInActionStyle(tint: Palette.accent, ink: Palette.onAccent)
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
        .signInActionStyle()
        .disabled(working)
      }

      Button {
        onBack()
      } label: {
        Label("Back to sign in", systemImage: "chevron.left").frame(maxWidth: .infinity, minHeight: 30)
      }
      .signInActionStyle()
      .disabled(working)
    }
    .padding(20)
    .frame(maxWidth: ThisDevice.formWidth)
  }

  private var trustLabel: String { "Trust this \(ThisDevice.name) for \(TwoFactorMethod.trustDeviceDays) days" }

  #if os(macOS)
    private var codeFields: some View {
      let label = usingBackupCode ? "Backup code" : "\(TwoFactorMethod.totpCodeLength)-digit code"

      return VStack(alignment: .leading, spacing: Space.md) {
        SheetField(label: label) {
          TextField(label, text: $code).textContentType(.oneTimeCode).boardField(mono: true)
        }
        .onSubmit { if canVerify { Task { await verify() } } }

        Toggle(trustLabel, isOn: $trustDevice).toggleStyle(BoardCheckStyle())
      }
    }
  #else
    private var codeFields: some View {
      VStack(spacing: 0) {
        if usingBackupCode {
          TextField("Backup code", text: $code, prompt: Text("Backup code").foregroundStyle(Palette.dim))
            .verbatimInput()
            .font(.mono(16, weight: .medium))
            .padding(16)
        } else {
          TextField(
            "\(TwoFactorMethod.totpCodeLength)-digit code",
            text: $code,
            prompt: Text(String(repeating: "0", count: TwoFactorMethod.totpCodeLength)).foregroundStyle(Palette.dim)
          )
          .textContentType(.oneTimeCode)
          .keyboardKeys(.numberPad)
          .font(.mono(20, weight: .semibold))
          .multilineTextAlignment(.center)
          .padding(16)
        }

        Divider().overlay(Palette.borderSubtle)

        Toggle(trustLabel, isOn: $trustDevice)
          .tint(Palette.accent)
          .padding(16)
      }
      .panel()
    }
  #endif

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
          if !waited { LoadingRing(size: .small) }

          note(
            waited
              ? "No Visors are sharing here. Turn on Share on this network in Visor's Settings, or \(PairingScannerSheet.hint)."
              : "Looking for Visors…")
        }
      } else {
        if !browser.found.isEmpty { found }

        ForEach(browser.conflicts, id: \.first?.id) { claims in
          note(
            "\(claims.count) Visors here claim to be \(claims[0].name), at \(claims.compactMap { $0.url.host() }.formatted()). "
              + "Only one can be. \(PairingScannerSheet.title) on yours instead.")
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
        MascotDashes(color: Palette.accent)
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
