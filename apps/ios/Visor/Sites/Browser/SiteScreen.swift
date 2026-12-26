import SwiftUI
import VisorKit

struct SiteScreen: View {
  @Environment(AppModel.self) private var app
  let site: Site?
  private let opened: Route
  @State private var browser: SiteBrowser

  init(site: Site?, layout: SiteLayout?) {
    self.site = site
    opened = site.map { .site($0, layout) } ?? .newPage
    _browser = State(initialValue: SiteBrowser(site: site, start: site?.address, layout: layout ?? .remembered))
  }

  var body: some View {
    if let client = app.client {
      if let site, site.address == nil {
        ContentUnavailableView(
          "\(site.title) stopped", systemImage: "globe", description: Text(site.localUrl))
      } else {
        SitePage(browser: browser, client: client, opened: opened)
      }
    } else {
      ContentUnavailableView("Not connected", systemImage: "network.slash")
    }
  }
}

private struct SitePage: View {
  @Environment(AppModel.self) private var app
  @AppStorage(SiteSettings.screen) private var screen = DesktopScreen.standard
  @State private var desktop = DesktopZoom()
  let browser: SiteBrowser
  let client: VisorClient
  let opened: Route

  var body: some View {
    // The page runs under the glass bar, which blurs it at the scroll edge, while what's laid over it
    // keeps to the screen's safe area.
    Color.clear
      .background {
        SiteWebView(
          browser: browser, client: client, linkedHosts: app.group.hosts, desktop: desktop,
          screen: browser.layout == .desktop ? screen.size : nil
        )
        .ignoresSafeArea()
      }
      .overlay {
        if browser.layout == .desktop { DesktopControls(desktop: desktop) }
      }
      .overlay {
        if let problem = browser.problem {
          ContentUnavailableView {
            Label("Can't open \(browser.site?.title ?? "the page")", systemImage: "globe")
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
              .glassButton(prominent: true)
            }

            Button("Try again") { browser.reload() }.glassButton()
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
      .overlay(alignment: .top) { SiteLoadOverlay(browser: browser) }
      .background { SiteHistorySync(browser: browser, opened: opened) }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .principal) { SiteTitle(browser: browser) }
        ToolbarItem(placement: .topBarTrailing) { SiteMenu(browser: browser) }
      }
  }
}

extension SiteBrowser {
  fileprivate func editAddress() { typing = address?.absoluteString ?? "" }
}

private struct SiteMenu: View {
  @Environment(\.paneCue) private var paneCue
  @AppStorage(SiteSettings.screen) private var screen = DesktopScreen.standard
  @Bindable var browser: SiteBrowser

  var body: some View {
    Menu("More", systemImage: "ellipsis") {
      NewPaneButton()

      ControlGroup {
        Button("Back", systemImage: "chevron.backward") { browser.back() }.disabled(!browser.canGoBack)
        Button("Forward", systemImage: "chevron.forward") { browser.forward() }.disabled(!browser.canGoForward)
        Button("Reload", systemImage: "arrow.clockwise") { browser.reload() }
      }

      Picker("Layout", systemImage: "rectangle.on.rectangle", selection: $browser.layout) {
        ForEach(SiteLayout.allCases, id: \.self) { layout in
          Label(layout.title, systemImage: layout.symbol).tag(layout)
        }
      }

      if browser.layout == .desktop {
        Picker("Screen", systemImage: "display", selection: $screen) {
          ForEach(DesktopScreen.allCases, id: \.self) { Text($0.title).tag($0) }
        }
      }

      Section {
        Button("New", systemImage: "plus") {
          browser.starting = true
          browser.typing = ""
        }

        if paneCue != nil {
          Button("Change address", systemImage: "character.cursor.ibeam") { browser.editAddress() }
        }

        if browser.hasPage {
          // The page at the site's own address, which a ticket the mirror spends once would only spoil.
          Button("Copy address", systemImage: "doc.on.doc") {
            if let site = browser.site, let address = browser.address {
              UIPasteboard.general.url = site.shareable(address)
            }
          }

          if let address = browser.address, browser.site?.mirrors(address) != true {
            // Past the app's own link handling, which would open a site's address here again.
            Button("Open in Safari", systemImage: "safari") { UIApplication.shared.open(address) }
          }
        }
      }
    }
  }
}

private struct SiteTitle: View {
  @Environment(\.paneCue) private var paneCue
  let browser: SiteBrowser

  var body: some View {
    Button {
      if let paneCue { paneCue.change() } else { browser.editAddress() }
    } label: {
      VStack(spacing: 0) {
        Text(browser.title.flatMap { $0.isEmpty ? nil : $0 } ?? browser.site?.shownTitle ?? "New page")
          .font(.subheadline.weight(.semibold)).lineLimit(1).paneTitle()
        Text(shown).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
      .padding(.horizontal, 12)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .accessibilityLabel("Address \(shown)")
    .accessibilityHint(paneCue == nil ? "Type another address" : "Changes what this pane shows")
  }

  private var shown: String {
    guard let address = browser.address else { return "" }

    return address.hostAndPort + address.path()
  }
}

private struct AddressField: View {
  @Environment(\.dismiss) private var dismiss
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
        .controlGlass(in: .capsule, interactive: false)
        .accessibilityIdentifier("site-address")
        .onSubmit {
          if browser.go(typed) {
            browser.typing = nil
          } else {
            browser.notice = "That isn't a web address."
          }
        }
        .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) {
          guard let field = $0.object as? UITextField else { return }

          Task { field.selectAll(nil) }
        }

      Button("Cancel") {
        guard !browser.blank else { return dismiss() }

        browser.typing = nil
        browser.starting = false
      }
      .glassButton()
    }
    .padding(.horizontal, 12)
    .padding(.vertical, 6)
    .onAppear { focused = true }
  }
}
