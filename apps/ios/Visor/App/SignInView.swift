import SwiftUI
import VisorKit

/// The server's address and the owner's sign-in. On loopback, like the demo, no password is needed.
struct SignInView: View {
  @Environment(AppModel.self) private var app
  @State private var address = Self.defaultAddress
  @State private var username = ""
  @State private var password = ""
  @State private var working = false
  @State private var error: String?
  @State private var scanning = false

  #if DEBUG
    private static let defaultAddress = "http://127.0.0.1:3142"
  #else
    private static let defaultAddress = ""
  #endif

  var body: some View {
    ScrollView {
      VStack(spacing: 28) {
        SentinelMark().frame(width: 96).padding(.top, 48)

        VStack(spacing: 6) {
          Text("Visor").font(.mono(30, weight: .semibold))
          Text("Sign in to the Visor on your Mac or server.")
            .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        }

        VStack(spacing: 0) {
          field("Server", text: $address, prompt: "visor.local", content: .URL)
          Divider().overlay(Palette.borderSubtle)
          field("Username", text: $username, prompt: "Your username", content: .username)
          Divider().overlay(Palette.borderSubtle)
          SecureField("Password", text: $password, prompt: Text("Password").foregroundStyle(Palette.dim))
            .textContentType(.password)
            .padding(16)
        }
        .panel()

        if let error = error ?? app.signedOutReason {
          Text(error).font(.footnote).foregroundStyle(Palette.red).multilineTextAlignment(.center)
        }

        Button {
          Task { await submit() }
        } label: {
          Group {
            if working { ProgressView() } else { Text("Sign in").fontWeight(.semibold) }
          }
          .frame(maxWidth: .infinity, minHeight: 30)
        }
        .buttonStyle(.glassProminent)
        .foregroundStyle(Palette.onAccent)
        .disabled(working || Server.parse(address) == nil)

        Button {
          scanning = true
        } label: {
          Label("Scan the code from Add a phone", systemImage: "qrcode.viewfinder").frame(
            maxWidth: .infinity, minHeight: 30)
        }
        .buttonStyle(.glass)

        if app.pairing != nil {
          Label("Paired with Visor's certificate. Sign in to finish.", systemImage: "checkmark.shield")
            .font(.footnote).foregroundStyle(Palette.accent)
        }
      }
      .padding(20)
    }
    .scrollDismissesKeyboard(.interactively)
    .background(Palette.bg)
    .sheet(isPresented: $scanning) { PairingScannerSheet() }
    .onChange(of: app.pairing) { _, server in
      if let server { address = server.origin.absoluteString }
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

  private func submit() async {
    guard let parsed = Server.parse(address) else { return }

    // A paired server keeps its CA, as long as the address is still the one it paired with.
    let server = app.pairing.flatMap { $0.origin == parsed.origin ? $0 : nil } ?? parsed

    working = true
    error = nil

    do {
      try await app.signIn(server: server, username: username, password: password)
    } catch {
      self.error = error.localizedDescription
    }

    working = false
  }
}
