import SwiftUI
import VisorKit

/// Sign-in until there's a server, then Home and everything pushed from it.
struct RootView: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    @Bindable var app = app

    Group {
      if app.signedOut {
        SignInView()
      } else if app.connecting {
        // Where the launch screen draws the mark, so it carries on into the scan.
        SentinelLoading(caption: "Connecting to \(app.server?.origin.host() ?? "Visor")", size: 120)
          .ignoresSafeArea()
      } else {
        AppStack()
      }
    }
    .screenBackground()
    #if DEBUG
      // The runs' StandBy layout, which the simulator can't show itself, for the tours.
      .overlay {
        if DemoMode.standBy, let name = DemoMode.activity {
          // On its side, scaled up from the Lock Screen's size to an iPhone 17's, as StandBy shows it;
          // the app itself stays upright.
          StandByActivity(state: LiveActivities.sample(name))
          .frame(width: 437, height: 201)
          .scaleEffect(2)
          .rotationEffect(.degrees(90))
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(.black)
          .ignoresSafeArea()
        }
      }
    #endif
    .preferredColorScheme(ThemeStore.shared.theme.light ? .light : .dark)
    .onOpenURL { app.open($0) }
    .failureAlert()
  }
}

/// One navigation stack with Home at its root, and the sidebar that slides out from under it, as the
/// desktop app keeps its places in a sidebar. A swipe from the left edge of Home pulls it out; on a
/// pushed screen that swipe stays the system's Back.
struct AppStack: View {
  @Environment(AppModel.self) private var app
  // Letting go animates the finger's offset back with the open or close, so it doesn't jump first.
  @GestureState(resetTransaction: Transaction(animation: .snappy)) private var drag: CGFloat = 0

  var body: some View {
    @Bindable var app = app

    GeometryReader { geometry in
      let width = min(geometry.size.width * 0.82, 330)
      let shown = max(0, min(width, (app.sidebarOpen ? width : 0) + drag))

      let corner = 32 * min(1, shown / 60)

      ZStack(alignment: .leading) {
        Sidebar()
          .padding(.top, Self.windowInsets.top)
          .padding(.bottom, Self.windowInsets.bottom)
          .frame(width: width)
          .offset(x: (shown - width) * 0.25)

        // The stack's shadow, drawn by a plain shape behind it: a shadow on the stack itself would
        // render all of it, glass included, off screen on every frame of the slide.
        RoundedRectangle(cornerRadius: corner)
          .fill(Palette.bg)
          .shadow(color: .black.opacity(0.35 * min(1, shown / 60)), radius: 20)
          .offset(x: shown)
          .ignoresSafeArea()

        NavigationStack(path: $app.path) {
          HomeView().routes()
        }
        // The screens' own colour behind their bars and composers, not the sidebar's from under the stack.
        .background(Palette.bg.ignoresSafeArea())
        .overlay {
          Color.black.opacity(0.3 * shown / width)
            .ignoresSafeArea()
            .allowsHitTesting(shown > 0)
            .onTapGesture { slide(open: false) }
        }
        .clipShape(.rect(cornerRadius: corner))
        .offset(x: shown)
        .gesture(pull(width: width), including: app.path.isEmpty ? .all : .subviews)
      }
    }
    // The stack is clipped for the sidebar's slide, so all of this reaches under the status bar and
    // the home indicator, or those strips would show the sidebar's colour; the sidebar keeps clear of
    // them by the window's own insets.
    .ignoresSafeArea()
    .background(Palette.panelDark.ignoresSafeArea())
    .fullScreenCover(isPresented: $app.sentinelOpen) {
      SentinelView()
    }
    .sheet(isPresented: $app.paletteOpen) { CommandPalette() }
    // A link that asked for the palette at launch, before this stack was on screen, opens it now.
    .task {
      guard app.paletteOpen else { return }

      app.paletteOpen = false
      try? await Task.sleep(for: .milliseconds(400))
      app.paletteOpen = true
    }
    // ⌘K on a keyboard opens the palette from anywhere, as on the desktop.
    .background {
      Button("Open the palette") { app.paletteOpen = true }
        .keyboardShortcut("k", modifiers: .command)
        .hidden()
    }
  }

  private static var windowInsets: UIEdgeInsets {
    UIApplication.shared.connectedScenes.compactMap { ($0 as? UIWindowScene)?.keyWindow }.first?.safeAreaInsets ?? .zero
  }

  private func pull(width: CGFloat) -> some Gesture {
    // Measured on the screen, not the stack, which moves under the finger as it drags.
    DragGesture(minimumDistance: 12, coordinateSpace: .global)
      .updating($drag) { value, state, _ in
        guard app.sidebarOpen || value.startLocation.x < 36 else { return }

        state = value.translation.width
      }
      .onEnded { value in
        guard app.sidebarOpen || value.startLocation.x < 36 else { return }

        let travelled = value.predictedEndTranslation.width

        slide(open: app.sidebarOpen ? travelled > -width / 3 : travelled > width / 3)
      }
  }

  private func slide(open: Bool) {
    withAnimation(.snappy) { app.sidebarOpen = open }
  }
}

/// The desktop sidebar's places, recent conversations, and Settings with the owner at its foot.
struct Sidebar: View {
  @Environment(AppModel.self) private var app

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: 12) {
        SentinelMark().frame(width: 34)
        Wordmark(size: 22)
      }
      .padding(.horizontal, 20)
      .padding(.top, 12)
      .padding(.bottom, 8)

      List {
        Section {
          ForEach(PlaceStore.shared.shown(off: app.dashboard?.sidebar?.off ?? []).filter(app.available)) { item in
            place(item)
          }
          Button {
            withAnimation(.snappy) { app.sidebarOpen = false }
            app.paletteOpen = true
          } label: {
            HStack(spacing: 12) {
              TintedIcon(symbol: "magnifyingglass", tint: Palette.purple)
              Text("Go to")
              Spacer()
            }
            .foregroundStyle(Palette.text)
          }
          .listRowBackground(Color.clear)
        }

        Section {
          Button {
            go([.sidebarSettings])
          } label: {
            Label("Edit sidebar", systemImage: "slider.horizontal.3").font(.subheadline).foregroundStyle(Palette.dim)
          }
          .listRowBackground(Color.clear)
        }

        if !pinned.isEmpty {
          Section("Pinned") {
            ForEach(pinned) { item in conversation(item) }
          }
        }

        if let others = app.link?.others, !others.isEmpty {
          Section("Linked") {
            ForEach(others) { instance in
              Button {
                Task { await app.switchTo(instance) }
              } label: {
                LinkedInstanceRow(instance: instance, now: app.group.now(on: instance))
              }
              .accessibilityIdentifier("linked-instance")
              .listRowBackground(Color.clear)
            }
          }
        }

        if !recent.isEmpty {
          Section("Recent") {
            ForEach(recent) { item in conversation(item) }
          }
        }
      }
      .listStyle(.plain)
      .scrollContentBackground(.hidden)
      .environment(\.defaultMinListRowHeight, 44)

      Button {
        go([.settings])
      } label: {
        HStack(spacing: 12) {
          AccountAvatar(owner: app.owner, size: 34)

          VStack(alignment: .leading, spacing: 1) {
            Text(app.owner?.name ?? "Account").lineLimit(1)
            Text("Settings").font(.caption).foregroundStyle(Palette.dim)
          }

          Spacer()
          Image(systemName: "gearshape").foregroundStyle(Palette.dim)
        }
        .foregroundStyle(Palette.text)
        .padding(.horizontal, 20)
        .padding(.vertical, 14)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
    }
    .background(Palette.panelDark)
  }

  private var recent: [Ticket] {
    (app.dashboard?.conversations ?? []).filter { !$0.isArchived && !(app.dashboard?.pinned($0.key) ?? false) }
      .sorted { $0.updated > $1.updated }.prefix(8)
      .map(\.self)
  }

  // In the order they were pinned, as the web's sidebar keeps them.
  private var pinned: [Ticket] {
    (app.dashboard?.pins ?? []).compactMap { pin in pin.key.flatMap { app.dashboard?.conversation($0) } }
  }

  private func conversation(_ item: Ticket) -> some View {
    Button {
      go([.conversation(item.key)])
    } label: {
      ConversationRow(item: item)
    }
    .listRowBackground(Color.clear)
    .conversationMenu(item)
  }

  private func count(_ place: Place) -> Int {
    switch place {
    case .needs: app.needRows.count
    case .todos: (app.dashboard?.todos ?? []).filter { !$0.done && ($0.due.map { $0 < .now } ?? false) }.count
    default: 0
    }
  }

  private func place(_ item: Place) -> some View {
    let count = count(item)

    return Button {
      go(item.path)
    } label: {
      HStack(spacing: 12) {
        TintedIcon(symbol: item.symbol, tint: item.tint, mark: item.mark)
        Text(item.title)
        Spacer()
        if count > 0 { Text("\(count)").font(.subheadline.monospacedDigit()).foregroundStyle(Palette.yellow) }
      }
      .foregroundStyle(Palette.text)
    }
    .listRowBackground(Color.clear)
  }

  private func go(_ path: [Route]) {
    app.path = path
    withAnimation(.snappy) { app.sidebarOpen = false }
  }
}

/// The owner's profile photo, or their initials until there's one, as a rounded square like the
/// web's account badge.
struct AccountAvatar: View {
  @Environment(AppModel.self) private var app
  let owner: Owner?
  var size: CGFloat = 44

  var body: some View {
    Group {
      if let photo = app.ownerPhoto {
        Image(uiImage: photo).resizable().scaledToFill()
      } else {
        Text(owner?.initials ?? "?")
          .font(.mono(size * 0.38, weight: .semibold))
          .foregroundStyle(Palette.onAccent)
          .frame(maxWidth: .infinity, maxHeight: .infinity)
          .background(Palette.purple)
      }
    }
    .frame(width: size, height: size)
    .clipShape(.rect(cornerRadius: size * 0.24))
    .overlay(RoundedRectangle(cornerRadius: size * 0.24).stroke(Palette.borderSubtle))
    .accessibilityHidden(true)
  }
}

/// What went wrong with something the owner did. A sheet carries its own, since an alert from the
/// screen under a sheet can't show over it.
private struct FailureAlert: ViewModifier {
  @Environment(AppModel.self) private var app

  func body(content: Content) -> some View {
    content.alert("Something went wrong", isPresented: .constant(app.failure != nil)) {
      Button("OK") { app.failure = nil }
    } message: {
      Text(app.failure ?? "")
    }
  }
}

extension View {
  func failureAlert() -> some View { modifier(FailureAlert()) }

  /// Where each pushed route goes.
  func routes() -> some View {
    navigationDestination(for: Route.self) { route in
      switch route {
      case .conversation(let key): ConversationView(key: key)
      case .linked(let key, let instance): ConversationView(key: key, instance: instance)
      case .needsYou: NeedsYouView()
      case .archived: ArchivedView()
      case .chats: ChatsView()
      case .todos: TodosView()
      case .calendar: CalendarView()
      case .code: CodeView()
      case .work: WorkView()
      case .folder(let folder): FolderView(folder: folder)
      case .file(let folder, let path): FileView(folder: folder, path: path)
      case .jira: JiraView()
      case .jiraIssue(let key): JiraIssueView(key: key)
      case .github: GithubView()
      case .pull(let repository, let number): PullView(repository: repository, number: number)
      case .pullFiles(let repository, let number): PullFilesView(repository: repository, number: number)
      case .run(let repository, let id): RunView(repository: repository, id: id)
      case .settings: SettingsView()
      case .customizeHome: CustomizeHomeView()
      case .servers: ServersView()
      case .server(let id, let name): ServerDetailView(id: id, name: name)
      case .editor(let folder, let path): EditorScreen(folder: folder, path: path)
      case .sidebarSettings: SidebarSettingsView()
      case .terminal(let id): TerminalScreen.shell(id)
      case .terminals: TerminalsView()
      case .rexTerminal(let session, let block, _): TerminalScreen(source: .rex(session: session, block: block))
      }
    }
  }
}
