import SwiftUI
import VisorKit

/// The server's address and the owner's sign-in: picked from the Visors on this network, typed, or
/// scanned from Add a phone. On loopback, like the demo, no password is needed.
struct SignInView: View {
  @Environment(AppModel.self) private var app
  @State private var address = Self.defaultAddress
  @State private var username = ""
  @State private var password = ""
  @State private var working = false
  @State private var error: String?
  @State private var scanning = false
  @State private var nearby = NearbyBrowser()
  @State private var choosing: String?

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
          Wordmark(size: 30)
          Text("Sign in to the Visor on your Mac or server.")
            .font(.subheadline).foregroundStyle(Palette.muted).multilineTextAlignment(.center)
        }

        NearbyVisors(browser: nearby, choosing: choosing) { visor in Task { await choose(visor) } }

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
    .task { nearby.start() }
    .onDisappear { nearby.stop() }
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

  // A nearby Visor fills in its address, and its own certificate authority when it has one, checked
  // against the one its advert names, as pairing would.
  private func choose(_ visor: NearbyVisor) async {
    choosing = visor.id
    error = nil
    address = visor.url.absoluteString

    do {
      if let authority = try await visor.authority() { app.pairing = Server(origin: visor.url, authority: authority) }
    } catch {
      self.error = error.localizedDescription
    }

    choosing = nil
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

/// The Visors sharing on this network, each a tap from its address.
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
      } else if browser.found.isEmpty {
        HStack(spacing: 10) {
          if !waited { ProgressView().controlSize(.small) }

          note(
            waited
              ? "No Visors are sharing here. Turn on Share on this network in Visor's Settings, or scan its code."
              : "Looking for Visors…")
        }
      } else {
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
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .task {
      try? await Task.sleep(for: .seconds(4))
      waited = true
    }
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
