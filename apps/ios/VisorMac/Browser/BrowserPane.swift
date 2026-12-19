import AppKit
import SwiftUI
import VisorKit

extension View {
  func browserPane(_ conversation: String, offered: Bool) -> some View {
    modifier(BrowserSidePane(conversation: conversation, offered: offered))
  }
}

private struct BrowserSidePane: ViewModifier {
  @Environment(AppModel.self) private var app
  let conversation: String
  let offered: Bool
  @State private var panes = BrowserPanes.shared

  func body(content: Content) -> some View {
    let session = panes.session(conversation)
    let shown = offered && panes.shows(conversation)

    content
      .sidePane(panes.width, shown: shown, expanded: session.expanded, label: "Browser pane width") {
        BrowserPane(session: session) { panes.close(conversation) }
      }
      .onChange(of: shown) { if !shown { session.picker.stop() } }
      #if DEBUG
        .task {
          guard offered, let url = BrowserLaunch.url, let client = app.client else { return }

          panes.set(conversation, true)
          session.open(url, BrowserReach(client: client, linkedHosts: app.group.hosts)) { _ in false }
          await drivePicker(session)
        }
      #endif
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -browserPickTake and -browserPick are passed by the screenshot capture scripts
    /// Picks and points for `-browserPickTake` and `-browserPick` once the page has loaded, polling, since a capture has
    /// no pointer to wait on.
    private func drivePicker(_ session: BrowserSession) async {
      guard BrowserLaunch.take != nil || BrowserLaunch.hover != nil else { return }

      for _ in 0..<150 {
        if let tab = session.shown, tab.address != nil, !tab.page.loading, tab.page.progress >= 1 {
          session.picker.toggleElements(in: tab)

          if let take = BrowserLaunch.take { await point(at: take, take: true, in: tab) }
          if let hover = BrowserLaunch.hover { await point(at: hover, take: false, in: tab) }

          return
        }

        do { try await Task.sleep(for: .milliseconds(200)) } catch { return }
      }
    }

    private func point(at selector: String, take: Bool, in tab: BrowserTab) async {
      for _ in 0..<150 {
        if await ElementPicker.point(at: selector, take: take, in: tab.web) { return }

        do { try await Task.sleep(for: .milliseconds(100)) } catch { return }
      }
    }
  #endif
}

private struct BrowserPane: View {
  @Environment(AppModel.self) private var app
  let session: BrowserSession
  let close: () -> Void
  @State private var wide = true

  var body: some View {
    VStack(spacing: 0) {
      if let client = app.client {
        let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

        BrowserTabStrip(session: session, reach: reach)

        if let tab = session.shown {
          BrowserBar(session: session, tab: tab, wide: wide, close: close)

          if let status = status(tab) { statusLine(status) }

          BrowserPage(tab: tab)
            .id(tab.id)
            .overlay(alignment: .top) { loading(tab) }
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity)
    .windowSurface(Palette.panel, in: .rect)
    .onGeometryChange(for: Bool.self) {
      $0.size.width >= 560
    } action: {
      wide = $0
    }
    .task(id: app.client?.server.origin) {
      guard let client = app.client else { return }

      session.start(BrowserReach(client: client, linkedHosts: app.group.hosts))
    }
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Browser")
  }

  private func status(_ tab: BrowserTab) -> String? {
    if session.picker.mode == .element { return BrowserPicker.hint }

    return session.picker.problem ?? tab.page.notice
  }

  private func statusLine(_ text: String) -> some View {
    Text(text)
      .font(.system(size: 12.5))
      .foregroundStyle(Palette.text)
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.horizontal, Space.md)
      .padding(.vertical, Space.xs)
      .background(Palette.accentSoft)
      .overlay(alignment: .bottom) { Divider().overlay(Palette.borderSubtle) }
      .accessibilityAddTraits(.updatesFrequently)
  }

  @ViewBuilder
  private func loading(_ tab: BrowserTab) -> some View {
    if tab.page.loading, tab.address != nil {
      GeometryReader { space in
        Capsule().fill(Palette.accent).frame(width: space.size.width * max(0.08, tab.page.progress), height: 2)
      }
      .frame(height: 2)
      .transition(.opacity)
      .allowsHitTesting(false)
    }
  }
}

private struct BrowserPage: View {
  let tab: BrowserTab

  var body: some View {
    BrowserTabView(tab: tab)
      .overlay {
        if tab.address == nil {
          BrowserStartPage { tab.open($0) }
        } else if let problem = tab.page.problem {
          ContentUnavailableView {
            Label("Can't open the page", systemImage: "globe")
          } description: {
            Text(problem)
          } actions: {
            Button("Try Again") { tab.page.reload() }.buttonStyle(BoardButtonStyle())
          }
          .background(Palette.bg)
        }
      }
      .task(id: "\(tab.address?.absoluteString ?? "") \(tab.page.loading)") {
        guard let address = tab.address, !tab.page.loading else { return }

        BrowserHistory.remember(address, title: tab.page.title)
        await tab.loadIcon()
      }
  }
}

private struct BrowserTabStrip: View {
  let session: BrowserSession
  let reach: BrowserReach

  var body: some View {
    HStack(spacing: Space.xxs) {
      ScrollView(.horizontal) {
        HStack(spacing: Space.xxs) {
          ForEach(session.tabs) { tab in
            BrowserTabButton(tab: tab, chosen: tab.id == session.shown?.id) {
              session.select(tab.id)
            } close: {
              withAnimation(.snappy) { session.close(tab.id) }
            }
          }
        }
        .padding(.vertical, 2)
      }
      .scrollIndicators(.hidden)

      Button("New Tab", systemImage: "plus") { withAnimation(.snappy) { session.add(reach, url: nil) } }
        .labelStyle(.iconOnly)
        .buttonStyle(BarButtonStyle())
        .controlGlass(in: .circle)
        .help("New tab")
        .keyboardShortcut("t", modifiers: .command)
    }
    .padding(.horizontal, Space.sm)
    .padding(.top, Space.sm)
    .padding(.bottom, Space.xs)
  }
}

private struct BrowserTabButton: View {
  let tab: BrowserTab
  let chosen: Bool
  let select: () -> Void
  let close: () -> Void
  @State private var hovering = false

  var body: some View {
    HStack(spacing: Space.xxs) {
      Button(action: select) {
        HStack(spacing: 6) {
          BrowserFavicon(image: tab.favicon).opacity(chosen ? 1 : 0.75)

          Text(tab.label)
            .font(.system(size: 12, weight: chosen ? .medium : .regular))
            .foregroundStyle(chosen || hovering ? Palette.text : Palette.muted)
            .lineLimit(1)
            .truncationMode(.tail)
        }
        .frame(minWidth: 56, maxWidth: 164, alignment: .leading)
        .contentShape(.capsule)
      }
      .buttonStyle(.plain)
      .accessibilityAddTraits(chosen ? .isSelected : [])
      .help(tab.address?.absoluteString ?? tab.label)

      Button("Close \(tab.label)", systemImage: "xmark", action: close)
        .labelStyle(.iconOnly)
        .font(.system(size: 9, weight: .bold))
        .foregroundStyle(Palette.dim)
        .frame(width: 18, height: 18)
        .contentShape(.circle)
        .buttonStyle(.plain)
        .opacity(chosen || hovering ? 1 : 0)
        .help("Close tab")
    }
    .padding(.leading, Space.sm)
    .padding(.trailing, 6)
    .frame(height: 30)
    .background {
      if !chosen, hovering { Capsule().fill(Palette.text.opacity(0.06)) }
    }
    .controlGlass(in: .capsule, tint: chosen ? nil : .clear)
    .opacity(chosen ? 1 : 0.9)
    .onHover { hovering = $0 }
    .itemActions {
      Button("Close Tab", systemImage: "xmark", action: close)

      if let address = tab.address {
        Button("Copy Address", systemImage: "link") { Clipboard.copy(address.absoluteString) }
      }
    }
  }
}

struct BrowserFavicon: View {
  let image: NSImage?
  var size: CGFloat = 14

  var body: some View {
    if let image {
      Image(nsImage: image).resizable().interpolation(.high).scaledToFit()
        .frame(width: size, height: size)
        .clipShape(.rect(cornerRadius: 2))
    } else {
      Image(systemName: "globe").font(.system(size: size - 2)).foregroundStyle(Palette.dim).frame(
        width: size, height: size)
    }
  }
}

private struct BrowserBar: View {
  let session: BrowserSession
  let tab: BrowserTab
  let wide: Bool
  let close: () -> Void
  @State private var signingOut = false

  var body: some View {
    Group {
      if wide {
        HStack(spacing: Space.xs) {
          navigation
          BrowserAddress(tab: tab)
          tools
        }
      } else {
        VStack(spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            navigation
            Spacer(minLength: 0)
            tools
          }

          BrowserAddress(tab: tab)
        }
      }
    }
    .labelStyle(.iconOnly)
    .font(.system(size: 14))
    .foregroundStyle(Palette.text)
    .padding(.horizontal, Space.sm)
    .padding(.bottom, Space.sm)
    .overlay(alignment: .bottom) { Divider().overlay(Palette.borderSubtle) }
    .confirmationDialog("Sign out of this browser?", isPresented: $signingOut) {
      Button("Sign Out", role: .destructive) {
        Task {
          await SiteWebView.forgetStorage()
          tab.page.reload()
        }
      }
    } message: {
      Text("Every site in this browser signs out, and its pages reload. Sites shares it, so it signs out there too.")
    }
  }

  private var navigation: some View {
    HStack(spacing: 0) {
      Button("Back", systemImage: "chevron.backward") { tab.page.back() }
        .disabled(!tab.page.canGoBack)
        .help("Back")
      Button("Forward", systemImage: "chevron.forward") { tab.page.forward() }
        .disabled(!tab.page.canGoForward)
        .help("Forward")
      Button("Reload", systemImage: "arrow.clockwise") { tab.page.reload() }
        .disabled(tab.address == nil)
        .help("Reload")
    }
    .buttonStyle(BarButtonStyle())
    .padding(2)
    .controlGlass(in: .capsule)
  }

  private var tools: some View {
    let picker = session.picker
    let picking = picker.mode == .element
    let page = tab.address != nil

    return HStack(spacing: Space.xs) {
      HStack(spacing: 0) {
        Button(picking ? "Stop Picking" : "Pick an Element", systemImage: "cursorarrow.rays") {
          picker.toggleElements(in: tab)
        }
        .foregroundStyle(picking ? Palette.onAccent : Palette.text)
        .background { if picking { Capsule().fill(Palette.accent).padding(1) } }
        .disabled(!page || picker.mode == .view)
        .help(picking ? "Stop picking" : "Pick an element for Visor")
        .accessibilityAddTraits(picking ? .isSelected : [])

        Button("Capture the Page", systemImage: "camera") { picker.capturePage(in: tab) }
          .disabled(!page || picker.mode != nil)
          .help("Capture the page for Visor")
      }
      .buttonStyle(BarButtonStyle())
      .padding(2)
      .controlGlass(in: .capsule)

      HStack(spacing: 0) {
        Menu("More", systemImage: "ellipsis") {
          if let address = tab.address {
            Button("Open in Your Browser", systemImage: "safari") { NSWorkspace.shared.open(address) }
            Button("Copy Address", systemImage: "link") { Clipboard.copy(address.absoluteString) }

            Divider()
          }

          Button("Sign Out of This Browser…", systemImage: "rectangle.portrait.and.arrow.right") { signingOut = true }
        }
        .menuStyle(.button)
        .menuIndicator(.hidden)
        .fixedSize()
        .help("More")

        Button(
          session.expanded ? "Collapse Browser" : "Expand Browser",
          systemImage: session.expanded
            ? "arrow.down.right.and.arrow.up.left" : "arrow.up.left.and.arrow.down.right"
        ) {
          session.expanded.toggle()
        }
        .help(session.expanded ? "Collapse browser" : "Expand browser")

        Button("Close Browser", systemImage: "xmark", action: close)
          .help("Close browser")
      }
      .buttonStyle(BarButtonStyle())
      .padding(2)
      .controlGlass(in: .capsule)
    }
  }
}

private struct BrowserAddress: View {
  @Environment(AppModel.self) private var app
  let tab: BrowserTab
  @State private var typed = ""
  @FocusState private var focused: Bool

  var body: some View {
    HStack(spacing: Space.xs) {
      BrowserFavicon(image: tab.address == nil ? nil : tab.favicon)

      TextField("Search or enter an address", text: $typed)
        .textFieldStyle(.plain)
        .autocorrectionDisabled()
        .focused($focused)
        .font(.system(size: 13))
        .textInputSuggestions {
          ForEach(suggestions, id: \.url) { suggestion in
            Text(suggestion.title).textInputCompletion(suggestion.url)
          }
        }
        .onSubmit {
          if let url = BrowserHistory.address(typed) {
            tab.open(url)
            focused = false
          } else {
            tab.page.notice = "That isn't a web address."
          }
        }
        .onExitCommand {
          focused = false
          typed = tab.address?.absoluteString ?? ""
        }
    }
    .padding(.horizontal, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 36)
    .controlGlass(in: .capsule)
    .onChange(of: tab.address, initial: true) { _, address in
      if !focused { typed = address?.absoluteString ?? "" }
    }
    .task(id: tab.id) { if tab.address == nil { focused = true } }
    .background {
      Button("Go to Address") { focused = true }.keyboardShortcut("l", modifiers: .command).hidden()
    }
    .accessibilityLabel("Browser address")
  }

  private var suggestions: [(title: String, url: String)] {
    guard focused else { return [] }

    let query = typed == tab.address?.absoluteString ? "" : typed
    let visits = BrowserHistory.matching(query, current: tab.address).map {
      ($0.title.isEmpty ? $0.url : $0.title, $0.url)
    }
    let text = query.trimmingCharacters(in: .whitespaces).lowercased()
    let sites = app.sites.running
      .filter { text.isEmpty || $0.localUrl.lowercased().contains(text) || $0.shownTitle.lowercased().contains(text) }
      .map { ($0.shownTitle, $0.localUrl) }
      .filter { site in !visits.contains { $0.1 == site.1 } }

    return (visits + sites).map { (title: $0.0, url: $0.1) }
  }
}
