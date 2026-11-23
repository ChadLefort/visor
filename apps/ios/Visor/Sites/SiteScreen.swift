import SwiftUI
import VisorKit

/// A site inside the app under its own bar: back and forward, the address through Visor, and the
/// Phone and Desktop layouts, with reload, copy and Safari in the menu.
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
  @Environment(\.openURL) private var openURL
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
          } actions: {
            Button("Try again") { browser.reload() }.buttonStyle(.glass)
          }
          .background(Palette.bg)
        }
      }
      .safeAreaInset(edge: .top) {
        if let notice = browser.notice, browser.problem == nil {
          NoticeBanner(notice: notice) { browser.notice = nil }
        }
      }
      .safeAreaInset(edge: .bottom) { SiteBar(browser: browser) }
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

      Button("View as \(other.title)", systemImage: other == .desktop ? "desktopcomputer" : "iphone") {
        browser.layout = other
      }

      Button("Reload", systemImage: "arrow.clockwise") { browser.reload() }

      Button("Copy address", systemImage: "doc.on.doc") { UIPasteboard.general.url = browser.address }

      Button("Open in Safari", systemImage: "safari") { openURL(browser.address) }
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

/// Back and forward, where the page is, and the layout switch.
private struct SiteBar: View {
  @Bindable var browser: SiteBrowser

  var body: some View {
    HStack(spacing: 8) {
      Button("Back", systemImage: "chevron.backward") { browser.back() }
        .disabled(!browser.canGoBack)

      Button("Forward", systemImage: "chevron.forward") { browser.forward() }
        .disabled(!browser.canGoForward)

      HStack(spacing: 6) {
        Circle().fill(browser.loading ? Palette.yellow : Palette.green).frame(width: 6, height: 6)
        Text(shown).font(.mono(11)).foregroundStyle(Palette.muted).lineLimit(1).truncationMode(.middle)
      }
      .padding(.horizontal, 10)
      .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
      .glassEffect(Palette.glass, in: .capsule)
      .accessibilityElement(children: .combine)
      .accessibilityLabel("Address \(shown)")

      Picker("Layout", selection: $browser.layout) {
        ForEach(SiteLayout.allCases, id: \.self) { Text($0.title).tag($0) }
      }
      .pickerStyle(.segmented)
      .fixedSize()
    }
    .labelStyle(.iconOnly)
    .buttonStyle(.glass)
    .padding(.horizontal, 12)
    .padding(.bottom, 6)
  }

  private var shown: String {
    let address = browser.address

    return (address.host() ?? "") + (address.port.map { ":\($0)" } ?? "") + address.path()
  }
}
