import SwiftUI
import VisorKit

/// A site inside the app under its own bar: back and forward, the address, which takes another to
/// open, and the Phone and Desktop layouts, with New, reload, copy and Safari in the menu.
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
    SiteWebView(browser: browser, client: client)
      .ignoresSafeArea(edges: .bottom)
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
      .pinnedBar(.top, capsule: false) {
        if let notice = browser.notice, browser.problem == nil {
          NoticeBanner(notice: notice) { browser.notice = nil }
        }
      }
      .pinnedBar(.bottom, capsule: false) { SiteBar(browser: browser) }
      .navigationBarTitleDisplayMode(.inline)
      .toolbar(.hidden, for: .tabBar)
      .toolbar {
        ToolbarItem(placement: .principal) {
          VStack(spacing: 0) {
            Text(browser.title.flatMap { $0.isEmpty ? nil : $0 } ?? browser.site.title)
              .font(.subheadline.weight(.semibold)).lineLimit(1)

            if let owner = browser.site.owner {
              Text(owner.label).font(.caption2).foregroundStyle(Palette.muted).lineLimit(1)
            }
          }
        }

        ToolbarItem(placement: .topBarTrailing) { menu }
      }
  }

  private var menu: some View {
    Menu("More", systemImage: "ellipsis") {
      let other: SiteLayout = browser.layout == .phone ? .desktop : .phone

      Button("New", systemImage: "plus") { browser.starting = true }

      Button("View as \(other.title)", systemImage: other == .desktop ? "desktopcomputer" : "iphone") {
        browser.layout = other
      }

      Button("Reload", systemImage: "arrow.clockwise") { browser.reload() }

      // The page at the site's own address, which a ticket the mirror spends once would only spoil.
      Button("Copy address", systemImage: "doc.on.doc") {
        UIPasteboard.general.url = browser.site.shareable(browser.address)
      }

      // Past the app's own link handling, which would open a site's address here again.
      Button("Open in Safari", systemImage: "safari") { UIApplication.shared.open(browser.address) }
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

/// Back and forward, where the page is, which a tap turns into a field to type another, and the
/// layout switch.
private struct SiteBar: View {
  @Bindable var browser: SiteBrowser
  @State private var typed = ""
  @State private var editing = false
  @FocusState private var focused: Bool

  var body: some View {
    HStack(spacing: 8) {
      if editing {
        field

        Button("Cancel") { stopEditing() }.labelStyle(.titleOnly)
      } else {
        Button("Back", systemImage: "chevron.backward") { browser.back() }
          .disabled(!browser.canGoBack)

        Button("Forward", systemImage: "chevron.forward") { browser.forward() }
          .disabled(!browser.canGoForward)

        Button {
          edit(browser.address.absoluteString)
        } label: {
          HStack(spacing: 6) {
            Circle().fill(browser.loading ? Palette.yellow : Palette.green).frame(width: 6, height: 6)
            Text(shown).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
          }
          .padding(.horizontal, 10)
          .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
          .contentShape(.capsule)
        }
        .buttonStyle(.plain)
        .glassEffect(Palette.glass.interactive(), in: .capsule)
        .accessibilityLabel("Address \(shown)")
        .accessibilityHint("Type another address")

        Picker("Layout", selection: $browser.layout) {
          ForEach(SiteLayout.allCases, id: \.self) { Text($0.title).tag($0) }
        }
        .pickerStyle(.segmented)
        .fixedSize()
        .padding(3)
        .glassEffect(Palette.glass.interactive(), in: .capsule)
      }
    }
    .labelStyle(.iconOnly)
    .buttonStyle(.glass)
    .padding(.horizontal, 12)
    .padding(.bottom, 6)
    .onChange(of: browser.starting, initial: true) { _, starting in
      if starting { edit("") }
    }
  }

  private var field: some View {
    TextField("Address", text: $typed)
      .keyboardType(.URL)
      .textContentType(.URL)
      .textInputAutocapitalization(.never)
      .autocorrectionDisabled()
      .submitLabel(.go)
      .focused($focused)
      .font(.mono(13))
      .padding(.horizontal, 12)
      .frame(maxWidth: .infinity, minHeight: 34)
      .glassEffect(Palette.glass, in: .capsule)
      .accessibilityIdentifier("site-address")
      .onSubmit {
        if browser.go(typed) {
          editing = false
        } else {
          browser.notice = "That isn't a web address."
        }
      }
      // Typing replaces the address shown, as a browser's address bar does.
      .onReceive(NotificationCenter.default.publisher(for: UITextField.textDidBeginEditingNotification)) {
        guard let field = $0.object as? UITextField else { return }

        Task { field.selectAll(nil) }
      }
  }

  private func edit(_ address: String) {
    typed = address
    editing = true
    focused = true
  }

  private func stopEditing() {
    editing = false
    focused = false
    browser.starting = false
  }

  private var shown: String {
    let address = browser.address

    return (address.host() ?? "") + (address.port.map { ":\($0)" } ?? "") + address.path()
  }
}
