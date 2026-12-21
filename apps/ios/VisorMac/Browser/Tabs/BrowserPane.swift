import AppKit
import SwiftUI
import VisorKit

struct BrowserPaneView: View {
  @Environment(AppModel.self) private var app
  let model: BrowserPaneModel
  var pane: PaneID?
  @State private var wide = true

  private var session: BrowserSession { model.session }

  var body: some View {
    VStack(spacing: 0) {
      if let conversation = model.conversation, let pane {
        LinkedConversationBanner(conversation: conversation, pane: pane, kind: "browser")
      }

      if let client = app.client {
        let reach = BrowserReach(client: client, linkedHosts: app.group.hosts)

        BrowserTabStrip(session: session, reach: reach)

        if let tab = session.shown {
          BrowserBar(session: session, tab: tab, wide: wide)

          if let status = status(tab) { statusLine(status) }

          BrowserPage(tab: tab)
            .id(tab.id)
            .overlay(alignment: .top) { loading(tab) }
            .clipShape(PaneLook.shape)
            .overlay { PaneLook.shape.strokeBorder(Palette.borderSubtle) }
            .padding([.horizontal, .bottom], Space.floatInset)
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

      model.start(BrowserReach(client: client, linkedHosts: app.group.hosts))
    }
    .paneValue(
      \.pageHistory,
      session.shown.map { tab in
        PageHistory(
          canGoBack: tab.canGoBack, canGoForward: tab.canGoForward, back: tab.back,
          forward: tab.forward)
      }
    )
    .accessibilityElement(children: .contain)
    .accessibilityLabel("Browser")
    #if DEBUG
      .task(id: model.conversation) {
        guard model.conversation != nil else { return }

        await drivePicker(session)
      }
    #endif
  }

  private func status(_ tab: BrowserTab) -> String? {
    if session.picker?.mode == .element { return BrowserPicker.hint }

    return session.picker?.problem ?? tab.notice
  }

  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -browserPickTake and -browserPick are passed by the screenshot capture scripts
    /// Picks and points for `-browserPickTake` and `-browserPick` once the page has loaded, polling, since a capture has
    /// no pointer to wait on.
    private func drivePicker(_ session: BrowserSession) async {
      guard BrowserLaunch.take != nil || BrowserLaunch.hover != nil else { return }

      for _ in 0..<150 {
        if let tab = session.shown, tab.address != nil, !tab.loading, tab.progress >= 1 {
          session.picker?.toggleElements(in: tab)

          if let take = BrowserLaunch.take { await point(at: take, take: true, in: tab) }
          if let hover = BrowserLaunch.hover { await point(at: hover, take: false, in: tab) }

          return
        }

        do { try await Task.sleep(for: .milliseconds(200)) } catch { return }
      }
    }

    private func point(at selector: String, take: Bool, in tab: BrowserTab) async {
      for _ in 0..<150 {
        if await ElementPicker.point(at: selector, take: take, in: tab) { return }

        do { try await Task.sleep(for: .milliseconds(100)) } catch { return }
      }
    }
  #endif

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
    if tab.loading, tab.address != nil {
      GeometryReader { space in
        Capsule().fill(Palette.accent).frame(width: space.size.width * max(0.08, tab.progress), height: 2)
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
        } else if let problem = tab.problem {
          ContentUnavailableView {
            Label("Can't open the page", systemImage: "globe")
          } description: {
            Text(problem)
          } actions: {
            Button("Try Again") { tab.reload() }.buttonStyle(BoardButtonStyle())
          }
          .background(Palette.bg)
        }
      }
      .task(id: "\(tab.address?.absoluteString ?? "") \(tab.loading)") {
        guard let address = tab.address, !tab.loading else { return }

        BrowserHistory.remember(address, title: tab.title)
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
              DeskMotion.panel { session.close(tab.id) }
            }
          }
        }
        .padding(.vertical, 2)
      }
      .scrollIndicators(.hidden)
      .scrollEdgeFades(.horizontal)

      Button("New Tab", systemImage: "plus") { DeskMotion.panel { session.add(reach, url: nil) } }
        .labelStyle(.iconOnly)
        .buttonStyle(BarButtonStyle())
        .controlGlass(in: .circle)
        .hint("New tab")
        .keyboardShortcut("t", modifiers: [.command, .option])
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
        .hint("Close tab")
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
        CEFRuntime.shared.clearStorage()
        tab.reload()
      }
    } message: {
      Text("Every site in this browser signs out, and its pages reload.")
    }
  }

  private var navigation: some View {
    HStack(spacing: 0) {
      Button("Back", systemImage: "chevron.backward") { tab.back() }
        .disabled(!tab.canGoBack)
        .hint("Back")
      Button("Forward", systemImage: "chevron.forward") { tab.forward() }
        .disabled(!tab.canGoForward)
        .hint("Forward")
      Button("Reload", systemImage: "arrow.clockwise") { tab.reload() }
        .disabled(tab.address == nil)
        .hint("Reload")
    }
    .buttonStyle(BarButtonStyle())
    .padding(2)
    .controlGlass(in: .capsule)
  }

  private var tools: some View {
    let page = tab.address != nil

    return HStack(spacing: Space.xs) {
      if let picker = session.picker {
        let picking = picker.mode == .element

        HStack(spacing: 0) {
          Button(picking ? "Stop Picking" : "Pick an Element", systemImage: "cursorarrow.rays") {
            picker.toggleElements(in: tab)
          }
          .foregroundStyle(picking ? Palette.onAccent : Palette.text)
          .background { if picking { Capsule().fill(Palette.accent).padding(1) } }
          .disabled(!page || picker.mode == .view)
          .hint(picking ? "Stop picking" : "Pick an element")
          .accessibilityAddTraits(picking ? .isSelected : [])

          Button("Capture the Page", systemImage: "camera") { picker.capturePage(in: tab) }
            .disabled(!page || picker.mode != nil)
            .hint("Capture the page")
        }
        .buttonStyle(BarButtonStyle())
        .padding(2)
        .controlGlass(in: .capsule)
      }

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
      .buttonStyle(BarButtonStyle())
      .padding(2)
      .controlGlass(in: .capsule)
      .hint("More")
    }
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
            tab.notice = "That isn't a web address."
          }
        }
        .onExitCommand(perform: leave)

      VimFieldBadge(focused: focused)
    }
    .padding(.horizontal, Space.sm)
    .frame(maxWidth: .infinity, minHeight: 36)
    .controlGlass(in: .capsule)
    .vimFieldChrome(focused: focused, in: Capsule(), badge: nil, onLeave: leave)
    .onChange(of: tab.address, initial: true) { _, address in
      if !focused { typed = address?.absoluteString ?? "" }
    }
    .task(id: tab.id) { if tab.awaitsAddress { focused = true } }
    .background {
      Button("Go to Address") { focused = true }.keyboardShortcut("l", modifiers: .command).hidden()
    }
    .accessibilityLabel("Browser address")
  }

  private func leave() {
    focused = false
    typed = tab.address?.absoluteString ?? ""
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
