import AppKit
import SwiftUI
import VisorKit

struct SiteScreen: View {
  @Environment(AppModel.self) private var app
  let site: Site?
  @State private var browser: SiteBrowser

  init(site: Site?, layout: SiteLayout?) {
    self.site = site
    _browser = State(initialValue: SiteBrowser(site: site, start: site?.address, layout: layout ?? .desktop))
  }

  var body: some View {
    if let client = app.client {
      if let site, site.address == nil {
        ContentUnavailableView("\(site.title) stopped", systemImage: "globe", description: Text(site.localUrl))
      } else {
        SitePage(browser: browser, client: client)
      }
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
    }
  }
}

private struct SitePage: View {
  @Environment(AppModel.self) private var app
  let browser: SiteBrowser
  let client: VisorClient

  var body: some View {
    SiteWebView(browser: browser, client: client, linkedHosts: app.group.hosts)
      .overlay {
        if let problem = browser.problem { SiteProblem(browser: browser, problem: problem) }
      }
      .overlay {
        if browser.starting {
          SiteGroups { site in
            if let address = site.address { browser.open(address) }
          }
        }
      }
      .overlay(alignment: .top) { SiteLoadOverlay(browser: browser) }
      .background { SiteHistorySync(browser: browser) }
      .safeAreaBar(edge: .top, spacing: 0) { SiteBar(browser: browser) }
      .focusedSceneValue(
        \.pageHistory,
        PageHistory(
          canGoBack: browser.canGoBack, canGoForward: browser.canGoForward, back: browser.back,
          forward: browser.forward)
      )
      .pageTitle(
        browser.title.flatMap { $0.isEmpty ? nil : $0 } ?? browser.site?.shownTitle ?? "New page",
        subtitle: browser.address?.host(percentEncoded: false))
  }
}

private struct SiteProblem: View {
  let browser: SiteBrowser
  let problem: String

  var body: some View {
    ContentUnavailableView {
      Label("Can't open \(browser.site?.title ?? "the page")", systemImage: "globe")
    } description: {
      Text(problem)
      #if DEBUG
        Text("TLS: \(browser.trust ?? "no certificate challenge for this load")").font(.mono(11))
      #endif
    } actions: {
      if browser.localNetwork, let settings = URL(string: Self.localNetworkSettings) {
        Button("Open System Settings") { NSWorkspace.shared.open(settings) }.buttonStyle(
          BoardButtonStyle(prominent: true))
      }

      Button("Try again") { browser.reload() }.buttonStyle(BoardButtonStyle())
    }
    .background(Palette.bg)
  }

  private static let localNetworkSettings =
    "x-apple.systempreferences:com.apple.preference.security?Privacy_LocalNetwork"
}

private struct SiteBar: View {
  let browser: SiteBrowser
  @State private var signingOut = false

  var body: some View {
    HStack(spacing: Space.md) {
      HStack(spacing: 0) {
        Button("Back", systemImage: "chevron.backward") { browser.back() }
          .disabled(!browser.canGoBack)
        Button("Forward", systemImage: "chevron.forward") { browser.forward() }
          .disabled(!browser.canGoForward)
        Button("Reload", systemImage: "arrow.clockwise") { browser.reload() }
          .keyboardShortcut("r", modifiers: .command)
      }
      .buttonStyle(BarButtonStyle())
      .padding(2)
      .controlGlass(in: .capsule)

      AddressField(browser: browser)

      menu
        .menuStyle(.button)
        .buttonStyle(BarButtonStyle())
        .padding(2)
        .controlGlass(in: .capsule)
    }
    .labelStyle(.iconOnly)
    .font(.system(size: 14))
    .foregroundStyle(Palette.text)
    .padding(.top, Space.xxs)
    .padding(.horizontal, Space.lg)
    .padding(.bottom, Space.sm)
    .confirmationDialog("Sign out of this browser?", isPresented: $signingOut) {
      Button("Sign out", role: .destructive) {
        Task {
          await SiteWebView.forgetStorage()
          browser.reload()
        }
      }
    } message: {
      Text("Every site opened here signs out, and this page reloads.")
    }
  }

  private var menu: some View {
    Menu("More", systemImage: "ellipsis") {
      Button("New page", systemImage: "plus") { browser.starting = true }

      if browser.hasPage, let site = browser.site, let address = browser.address {
        Button("Copy address", systemImage: "doc.on.doc") { Clipboard.copy(site.shareable(address)) }
        Button("Open in your browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
      }

      Divider()

      Button("Sign out of this browser", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }
    }
    .menuIndicator(.hidden)
    .fixedSize()
  }
}

private struct AddressField: View {
  @Environment(AppModel.self) private var app
  let browser: SiteBrowser
  @State private var typed = ""
  @FocusState private var focused: Bool

  var body: some View {
    TextField("Address", text: $typed)
      .textFieldStyle(.plain)
      .autocorrectionDisabled()
      .focused($focused)
      .font(.mono(12))
      .padding(.horizontal, Space.md)
      .frame(maxWidth: .infinity, minHeight: 38)
      .controlGlass(in: .capsule)
      .accessibilityIdentifier("site-address")
      .textInputSuggestions {
        ForEach(suggestions) { site in
          Text(site.shownTitle).textInputCompletion(site.localUrl)
        }
      }
      .onSubmit {
        if browser.go(typed) { focused = false } else { browser.notice = "That isn't a web address." }
      }
      .onChange(of: browser.address, initial: true) { _, address in
        if !focused { typed = address?.absoluteString ?? "" }
      }
      .onChange(of: browser.starting, initial: true) { _, starting in
        if starting { focused = true }
      }
      .onExitCommand {
        guard !browser.blank else { return }

        browser.starting = false
        focused = false
        typed = browser.address?.absoluteString ?? ""
      }
      .background {
        Button("Go to address") { focused = true }.keyboardShortcut("l", modifiers: .command).hidden()
      }
  }

  private var suggestions: [Site] {
    let query = typed.trimmingCharacters(in: .whitespaces).lowercased()
    let sites = app.sites.running + app.sites.stopped.filter { $0.address != nil }

    guard focused, !query.isEmpty else { return [] }

    return sites.filter { $0.localUrl.lowercased().contains(query) || $0.shownTitle.lowercased().contains(query) }
  }
}

struct BarButtonStyle: ButtonStyle {
  @Environment(\.isEnabled) private var enabled

  func makeBody(configuration: Configuration) -> some View {
    configuration.label
      .frame(width: 40, height: 34)
      .opacity(enabled ? (configuration.isPressed ? 0.6 : 1) : 0.35)
      .contentShape(.capsule)
  }
}
