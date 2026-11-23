import SwiftUI
import VisorKit

/// A site inside the app under the navigation bar: its title and host, which take another address to
/// open, and a menu with back, forward and reload, the Phone and Desktop layouts, New, copy and Safari.
struct SiteScreen: View {
  @Environment(AppModel.self) private var app
  let site: Site
  let layout: SiteLayout

  var body: some View {
    if let client = app.client, let address = site.address {
      SitePage(browser: SiteBrowser(site: site, start: address, layout: layout), client: client)
        .task { app.sites.remember(site) }
    } else if app.client == nil {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
    } else {
      ContentUnavailableView("\(site.title) stopped", systemImage: "globe", description: Text(site.localUrl))
    }
  }
}

private struct SitePage: View {
  @State var browser: SiteBrowser
  let client: VisorClient

  var body: some View {
    // The page runs under the glass bar, which blurs it at the scroll edge, while what's laid over it
    // keeps to the screen's safe area.
    Color.clear
      .background { SiteWebView(browser: browser, client: client).ignoresSafeArea() }
      .overlay {
        if let problem = browser.problem {
          ContentUnavailableView {
            Label("Can't open \(browser.site.title)", systemImage: "globe")
          } description: {
            Text(problem)
            #if DEBUG
              Text("TLS: \(browser.trust ?? "no certificate challenge for this load")").font(.mono(11))
            #endif
          } actions: {
            if browser.localNetwork {
              Button("Open Settings") {
                if let settings = URL(string: UIApplication.openSettingsURLString) {
                  UIApplication.shared.open(settings)
                }
              }
              .buttonStyle(.glassProminent)
            }

            Button("Try again") { browser.reload() }.buttonStyle(.glass)
          }
          .background(Palette.bg)
        }
      }
      .overlay {
        if browser.starting { SiteStart(browser: browser) }
      }
      .safeAreaInset(edge: .top, spacing: 0) {
        if let typing = browser.typing { AddressField(browser: browser, typed: typing) }
      }
      .overlay(alignment: .top) {
        VStack(spacing: 8) {
          if browser.loading {
            ProgressView(value: browser.progress)
              .progressViewStyle(.linear)
              .tint(Palette.accent)
              .frame(height: 2)
              .accessibilityLabel("Loading")
          }

          if let notice = browser.notice, browser.problem == nil {
            NoticeBanner(notice: notice) { browser.notice = nil }
          }
        }
      }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar(.hidden, for: .tabBar)
      .toolbar {
        ToolbarItem(placement: .principal) { SiteTitle(browser: browser) }
        ToolbarItem(placement: .topBarTrailing) { menu }
      }
  }

  private var menu: some View {
    Menu("More", systemImage: "ellipsis") {
      ControlGroup {
        Button("Back", systemImage: "chevron.backward") { browser.back() }.disabled(!browser.canGoBack)
        Button("Forward", systemImage: "chevron.forward") { browser.forward() }.disabled(!browser.canGoForward)
        Button("Reload", systemImage: "arrow.clockwise") { browser.reload() }
      }

      Picker("Layout", systemImage: "rectangle.on.rectangle", selection: $browser.layout) {
        ForEach(SiteLayout.allCases, id: \.self) { layout in
          Label(layout.title, systemImage: layout == .desktop ? "desktopcomputer" : "iphone").tag(layout)
        }
      }

      Section {
        Button("New", systemImage: "plus") { browser.starting = true }

        // The page at the site's own address, which a ticket the mirror spends once would only spoil.
        Button("Copy address", systemImage: "doc.on.doc") {
          UIPasteboard.general.url = browser.site.shareable(browser.address)
        }

        // Past the app's own link handling, which would open a site's address here again.
        Button("Open in Safari", systemImage: "safari") { UIApplication.shared.open(browser.address) }
      }
    }
  }
}

/// What's wrong with the page showing, over it, so a page left blank still says why.
private struct NoticeBanner: View {
  let notice: String
  let dismiss: () -> Void

  var body: some View {
    HStack(alignment: .top, spacing: 8) {
      Image(systemName: "exclamationmark.triangle.fill").foregroundStyle(Palette.yellow)
      Text(notice).font(.mono(11)).lineLimit(4).frame(maxWidth: .infinity, alignment: .leading)
      Button("Dismiss", systemImage: "xmark", action: dismiss).labelStyle(.iconOnly)
    }
    .padding(10)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 12))
    .padding(.horizontal, 12)
    .accessibilityElement(children: .combine)
    .accessibilityLabel("Page problem: \(notice)")
  }
}

/// New's start: the sites running and the ones opened lately, to open here instead of typing.
private struct SiteStart: View {
  @Environment(AppModel.self) private var app
  let browser: SiteBrowser

  var body: some View {
    List {
      if !app.sites.running.isEmpty {
        Section("Running now") { rows(app.sites.running, running: true) }
      }

      if !app.sites.stopped.isEmpty {
        Section("Recently open") { rows(app.sites.stopped, running: false) }
      }
    }
    .listScreen()
    .task { await app.sites.load(app.client) }
  }

  private func rows(_ sites: [Site], running: Bool) -> some View {
    ForEach(sites) { site in
      Button {
        if let address = site.address { browser.open(address) }
      } label: {
        SiteRow(site: site, running: running)
      }
      .disabled(site.address == nil)
      .listRowBackground(Palette.panel)
    }
  }
}

/// The page's title with its host beneath, in the bar; a tap, or New, opens the field to type another
/// address.
private struct SiteTitle: View {
  let browser: SiteBrowser

  var body: some View {
    Button {
      browser.typing = browser.address.absoluteString
    } label: {
      VStack(spacing: 0) {
        Text(browser.title.flatMap { $0.isEmpty ? nil : $0 } ?? browser.site.title)
          .font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text).lineLimit(1)
        Text(shown).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
      .padding(.horizontal, 12)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Address \(shown)")
    .accessibilityHint("Type another address")
    .onChange(of: browser.starting, initial: true) { _, starting in
      if starting { browser.typing = "" }
    }
  }

  private var shown: String {
    let address = browser.address

    return (address.host() ?? "") + (address.port.map { ":\($0)" } ?? "") + address.path()
  }
}

/// The address to open, under the bar while it's being typed.
private struct AddressField: View {
  let browser: SiteBrowser
  @State private var typed: String
  @FocusState private var focused: Bool

  init(browser: SiteBrowser, typed: String) {
    self.browser = browser
    _typed = State(initialValue: typed)
  }

  var body: some View {
    HStack(spacing: 8) {
      TextField("Address", text: $typed)
        .keyboardType(.URL)
        .textContentType(.URL)
        .textInputAutocapitalization(.never)
        .autocorrectionDisabled()
        .submitLabel(.go)
        .focused($focused)
        .font(.mono(13))
        .padding(.horizontal, 12)
        .frame(maxWidth: .infinity, minHeight: 36)
        .glassEffect(Palette.glass, in: .capsule)
        .accessibilityIdentifier("site-address")
        .onSubmit {
          if browser.go(typed) {
            browser.typing = nil
          } else {
            browser.notice = "That isn't a web address."
          }
        }
        // Typing replaces the address shown, as a browser's address bar does.
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) {
          guard let field = $0.object as? UITextField else { return }

          Task { field.selectAll(nil) }
        }

      Button("Cancel") {
        browser.typing = nil
        browser.starting = false
      }
      .buttonStyle(.glass)
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
    .onAppear { focused = true }
  }
}
