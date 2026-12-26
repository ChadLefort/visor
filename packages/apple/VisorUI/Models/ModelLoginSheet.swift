import AuthenticationServices
import SwiftUI
import VisorKit

struct ModelLoginSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  @Environment(\.scenePhase) private var scenePhase
  let logins: ModelLogins
  let provider: ModelLoginProvider

  var body: some View {
    let login = logins.chosenLogin

    layout(login)
      .task(id: login?.status == .waiting) { await logins.poll(app) }
      .onChange(of: scenePhase) { _, phase in
        if phase == .active { Task { await logins.load(app) } }
      }
      .failureAlert()
  }

  @ViewBuilder
  private func steps(_ login: ModelLoginState?) -> some View {
    if provider.signsItselfIn {
      ClaudePlanSteps(logins: logins)
    } else {
      LoginSteps(
        provider: provider, login: login, elsewhere: login == nil && logins.login?.status == .waiting,
        starting: logins.starting,
        answer: { await logins.answer($0, app) },
        start: { await logins.start(provider, $0, app) },
        open: browse)
    }
  }

  #if os(macOS)
    private func layout(_ login: ModelLoginState?) -> some View {
      DeskSheet(LoginSteps.title(provider, login)) { Form { steps(login) }.formStyle(SheetForm()) }
    }
  #else
    private func layout(_ login: ModelLoginState?) -> some View {
      NavigationStack {
        List { steps(login) }
          .scrollContentBackground(.hidden)
          .scrollEdgeFades()
          .navigationTitle(LoginSteps.title(provider, login))
          .inlineBarTitle()
          .toolbar {
            ToolbarItem(placement: .barClose) {
              if login?.status == .waiting {
                Button("Cancel") { dismiss() }
              } else {
                Button("Close", systemImage: "xmark") { dismiss() }
              }
            }
          }
      }
      .drawer()
    }
  #endif

  private func browse(_ browser: ModelLoginState.Browser) async {
    switch browser {
    case .safari(let page):
      await SystemLinks.open(page)
    case .authSession(let page):
      guard let anchor = SignInBrowser.keyWindow() else {
        app.failure = "Couldn't open the sign-in browser window."

        return
      }

      do {
        _ = try await SignInBrowser(anchor: anchor).authenticate(
          url: page, callback: .customScheme(ModelLoginRules.neverCalledBack))
      } catch {
        // oxlint-disable-next-line visor/comments -- ASWebAuthenticationSession reports the owner's Cancel as canceledLogin
        // A provider's page never opens the app, so the owner closing the browser sheet is the way back.
        if (error as? ASWebAuthenticationSessionError)?.code != .canceledLogin {
          app.failure = error.localizedDescription
        }
      }

      await logins.load(app)
    }
  }
}

struct LoginSteps: View {
  let provider: ModelLoginProvider
  let login: ModelLoginState?
  var elsewhere = false
  var starting = false
  let answer: (String) async -> Void
  let start: (LoginMethod) async -> Void
  let open: (ModelLoginState.Browser) async -> Void

  static func title(_ provider: ModelLoginProvider, _ login: ModelLoginState?) -> String {
    (login?.method ?? provider.method) == .apiKey ? "Add your \(provider.name) key" : "Sign in to \(provider.name)"
  }

  var body: some View {
    if let login {
      steps(login)
    } else if elsewhere && !starting {
      Section {
        Text("Visor started signing in to another provider. Try again to sign in to \(provider.name) instead.")
          .foregroundStyle(Palette.muted)
        Button("Try again", systemImage: "arrow.counterclockwise") { Task { await start(provider.method) } }
      }
      .listRowBackground(Palette.panel)
    } else {
      Section {
        HStack(spacing: 10) {
          LoadingRing()
          Text("Starting…").foregroundStyle(Palette.muted)
        }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func steps(_ login: ModelLoginState) -> some View {
    switch login.status {
    case .done:
      Section {
        Label(
          login.method == .apiKey ? "Saved your \(provider.name) key." : "Signed in to \(provider.name).",
          systemImage: "checkmark.circle.fill"
        )
        .foregroundStyle(Palette.green)
      }
      .listRowBackground(Palette.panel)
    case .failed:
      Section {
        Text(login.error ?? "Sign-in failed.").foregroundStyle(Palette.red)
        Button("Try again", systemImage: "arrow.counterclockwise") { Task { await start(login.method) } }
      }
      .listRowBackground(Palette.panel)
    default:
      waiting(login)
    }

    if login.method == .oauth && provider.apiKey && login.status != .done {
      Section {
        Button("Use an API key instead") { Task { await start(.apiKey) } }
      }
      .listRowBackground(Palette.panel)
    }
  }

  @ViewBuilder
  private func waiting(_ login: ModelLoginState) -> some View {
    Section {
      HStack(spacing: 10) {
        LoadingRing()
        Text(login.message ?? "Waiting for \(provider.name)…").foregroundStyle(Palette.muted)
      }
    }
    .listRowBackground(Palette.panel)

    if login.url != nil, let browser = login.browser {
      Section {
        Text("Open the \(provider.name) sign-in page and approve Visor.")
        Button("Open sign-in page", systemImage: "safari") { Task { await open(browser) } }
      } footer: {
        if case .safari = browser {
          Text("It opens in Safari. When the page after signing in doesn't load, copy its address and paste it below.")
        }
      }
      .listRowBackground(Palette.panel)
    }

    if let code = login.code {
      DeviceCodeSection(code: code, page: login.url == nil ? login.browser : nil, name: provider.name, open: open)
    }

    if let prompt = login.prompt {
      if prompt.kind == .select {
        Section(prompt.message) {
          ForEach(prompt.options ?? []) { option in
            Button(option.label) { Task { await answer(option.id) } }
          }
        }
        .listRowBackground(Palette.panel)
      } else {
        AnswerField(prompt: prompt, answer: answer).id(prompt.message)
      }
    }
  }
}

private struct DeviceCodeSection: View {
  let code: ModelLoginState.DeviceCode
  let page: ModelLoginState.Browser?
  let name: String
  let open: (ModelLoginState.Browser) async -> Void

  var body: some View {
    let host = URL(string: code.verificationUri)?.host() ?? name

    Section {
      Text("Copy this code, then enter it on \(host).")

      HStack {
        Text(code.userCode).font(.mono(22, weight: .semibold)).textSelection(.enabled)
        Spacer()
        Button("Copy code", systemImage: "doc.on.doc") { Clipboard.copy(code.userCode) }
          .labelStyle(.iconOnly)
          .hint("Copy code")
      }

      if let page {
        Button("Open \(host)", systemImage: "safari") {
          Clipboard.copy(code.userCode)
          Task { await open(page) }
        }
      }
    } footer: {
      Text("Opening it copies the code too.")
    }
    .listRowBackground(Palette.panel)
  }
}

private struct AnswerField: View {
  let prompt: LoginPrompt
  let answer: (String) async -> Void
  @State private var value = ""
  @State private var sending = false

  var body: some View {
    Section {
      Group {
        if prompt.kind == .secret {
          SecureField(prompt.placeholder ?? "Paste your key", text: $value)
        } else {
          TextField(prompt.placeholder ?? "", text: $value)
        }
      }
      #if os(macOS)
        .boardField(mono: true)
      #else
        .font(.mono(15))
      #endif
      .verbatimInput()
      .submitLabel(.continue)
      .onSubmit(send)
      .accessibilityLabel(prompt.message)

      HStack {
        if prompt.kind == .manualCode { PasteCodeButton(value: $value) }

        Spacer()

        Button(prompt.kind == .secret ? "Save key" : "Continue", action: send)
          #if os(macOS)
            .buttonStyle(BoardButtonStyle(prominent: true))
          #else
            .fontWeight(.semibold)
            .glassButton(prominent: true)
            .foregroundStyle(Palette.onAccent)
          #endif
          .disabled(sending || !(prompt.kind == .text || !typed.isEmpty))
      }
    } header: {
      Text(prompt.message).textCase(nil)
    }
    .listRowBackground(Palette.panel)
  }

  private var typed: String { value.trimmingCharacters(in: .whitespacesAndNewlines) }

  // oxlint-disable-next-line visor/comments -- Pi's Copilot sign-in takes a blank Enterprise domain
  // A blank answer is allowed for text: Copilot asks for an Enterprise domain, blank for github.com.
  private func send() {
    let sent = typed

    guard !sending, prompt.kind == .text || !sent.isEmpty else { return }

    sending = true
    value = ""

    Task {
      await answer(sent)
      sending = false
    }
  }
}
