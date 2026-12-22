import SwiftUI
import VisorKit

struct ConversationView: View {
  @Environment(AppModel.self) private var app
  let key: String
  var instance: LinkMember?

  var body: some View {
    let chat = RecentChats.shared.chat(key, on: instance, in: app.queries)

    ConversationPage(chat: chat, draft: ConversationDraft(key: key, instance: instance))
  }
}

private struct ConversationPage: View {
  @Environment(AppModel.self) private var app
  @State private var chat: OpenChat
  @State private var draft: ConversationDraft
  @State private var git: GitModel
  @AppStorage(ConversationTab.storageKey) private var panelTab = ConversationTab.details.rawValue
  @AppStorage("conversation.drawer") private var drawerOpen = true
  @State private var prompt: ConversationPrompt?
  @State private var reviewing: DiffReview?
  @State private var diff: EditorBridge?
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var comparing = false
  @State private var pickingReviewCommit = false
  @State private var review: ReviewDiff
  @AppStorage("review.layout") private var layout = DiffLayout.split
  @State private var readingTranscript = false
  @State private var forking = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var linking = false
  // swiftlint:disable:next unused_declaration - read only through its $ binding, which the analyzer misses
  @State private var agent: StageAgent?
  @State private var showsChecklist = false
  @FocusState private var composing: Bool
  @Environment(\.paneWidth) private var paneWidth
  @Environment(\.paneModel) private var paneModel
  @Environment(\.accessibilityReduceMotion) private var still
  @Environment(DrawerWidths.self) private var drawers
  @Environment(Keyboard.self) private var keyboard
  @Environment(PaneStore.self) private var paneStore
  @Environment(\.desktopLayout) private var desktopLayout

  init(chat: OpenChat, draft: ConversationDraft) {
    _chat = State(initialValue: chat)
    _draft = State(initialValue: draft)
    _git = State(initialValue: GitModel(target: .conversation(chat.model.key)))
    _review = State(initialValue: ReviewDiff(key: chat.model.key))
  }

  private var model: ConversationModel { chat.model }

  private var links: Cached<TicketLinks>? {
    model.client.map { app.queries(for: $0)[ChatsService.links(of: model.key)] }
  }

  private var external: TicketLinks? { links?.value }

  private var showsReview: Bool {
    guard model.instance == nil, model.ticket?.checkout != nil, !readingTranscript, reviewing == nil else {
      return false
    }

    return reviewAwaited
  }

  private var reviewAwaited: Bool { model.ticket?.awaitsReview == true && model.ticket?.status != .blocked }

  private var showsDiff: Bool { showsReview || reviewing != nil }

  private var drawerFits: Bool {
    paneWidth.map { $0 >= drawers.details.limits.min + desktopLayout.mainRoom } ?? true
  }

  var body: some View {
    #if DEBUG
      let _ = HitchMeter.body("ConversationView")
    #endif
    ConversationPane(chat: chat, draft: draft, showsChecklist: showsChecklist, composing: $composing)
      .opacity(reviewing != nil || showsReview ? 0 : 1)
      .disabled(reviewing != nil || showsReview)
      .accessibilityHidden(reviewing != nil || showsReview)
      .overlay {
        if showsReview {
          ReviewDiffPane(review: review, layout: layout).screenBackground()
        } else if let reviewing, let diff {
          ConversationDiffScreen(git: git, diff: diff)
            .id(reviewing.id)
            .screenBackground()
        }
      }
      .safeAreaBar(edge: .top, spacing: 0) {
        VStack(spacing: 0) {
          if keyboard.focusing, !showsDiff { ChatFocusTitle(title: summary, subtitle: subtitle) }

          if !showsDiff { ConversationHeader(external: external).vimControls(.runHeader) }
        }
      }
      .overlay(alignment: .topLeading) { checklistOverlay }
      .animation(DeskMotion.panel(still: still), value: showsChecklist)
      // oxlint-disable-next-line visor/comments -- macOS lists windows in the Window menu by title
      // The window keeps the title for its Window menu.
      .navigationTitle(title)
      .navigationSubtitle(subtitle)
      .paneTitle(PaneTitle(title: title, subtitle: subtitle))
      .toolbar(removing: .title)
      .slidingDetailsDrawer(
        isPresented: agent != nil || drawerOpen && drawerFits && !keyboard.focusing, covering: !drawerFits
      ) { drawer }
      .pageTools { toolbar }
      .task(id: model.ticket != nil) { if model.ticket != nil { await links?.watch() } }
      .takesAsks(model) { asked in
        switch asked {
        case .prompt(let next): prompt = next
        case .git: open(.changes)
        }
      }
      .gitPrompts(git, client: model.client, isActive: git.opening == nil)
      .gitDestinations(git, client: model.client)
      .onChange(of: git.asked) {
        guard git.asked != nil else { return }

        git.asked = nil
        git.opening = nil
        reviewing = nil
      }
      .onChange(of: reviewing) {
        diff = reviewing.map { ConversationDiffScreen.diff(directory: model.ticket?.checkout ?? "", scope: $0.scope) }
      }
      .onChange(of: model.ticket?.awaitsReview) { readingTranscript = false }
      .onChange(of: showsDiff) { if showsDiff { showsChecklist = false } }
      .opensAgents($agent)
      .hostsDrawers()
      .pageBack(enabled: reviewing != nil && git.opening == nil) { reviewing = nil }
      .paneValue(
        \.conversationKeys,
        ConversationKeys(
          conversation: model.key, toggleDetails: { showsDrawer.wrappedValue.toggle() },
          focusComposer: { composing = true },
          toggleChecklist: { toggleChecklist() }, dismissChecklist: { dismissChecklist() },
          toggleBrowser: model.instance == nil
            ? { paneStore.toggleLinkedPane(for: model.key, kind: .browser, from: paneModel?.id) } : nil)
      )
      .paneValue(
        \.gitKeys,
        model.ticket?.checkout == nil
          ? nil : GitKeys(target: git.target, toggle: { toggleChanges() }, show: { showGit($0) })
      )
      .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
      .opensLinkedPanesForTools(model: model, pane: paneModel?.id)
      .environment(
        \.gitPageDrawer,
        GitPageDrawer(isPresented: $drawerOpen) { AnyView(runDrawer.environment(model)) }
      )
      .environment(model)
      .onDisappear { RecentChats.shared.keep(chat) }
  }

  @ViewBuilder private var drawer: some View {
    if let agent {
      SubagentDrawer(agent: agent) { self.agent = $0 }
        .id(agent.id)
        .environment(\.closeDrawer, CloseDrawer(id: agent.id) { self.agent = nil })
    } else {
      runDrawer
    }
  }

  private var runDrawer: some View {
    RunDrawer(
      git: git, coding: model.ticket?.checkout != nil, reviewing: reviewing != nil, review: { reviewing = $0 },
      external: external, addRun: { draft.text = Split.addingRun(to: draft.text) })
  }

  @ViewBuilder private var checklistOverlay: some View {
    if showsChecklist, !showsDiff, let snapshot = model.snapshot {
      ZStack(alignment: .topLeading) {
        Color.clear
          .ignoresSafeArea(edges: [.bottom, .horizontal])
          .contentShape(.rect)
          .onTapGesture { closeChecklist() }
          .accessibilityHidden(true)

        ProgressPanel(snapshot: snapshot, close: closeChecklist) {
          draft.text = Split.addingRun(to: draft.text)
          closeChecklist()
          composing = true
        }
        .frame(maxWidth: min(600, max((paneWidth ?? 1200) - 44, 300)))
        .padding(.top, Space.xs)
        .padding(.leading, 22)
        .transition(DeskMotion.palette(still: still))
      }
    }
  }

  private func toggleChecklist() {
    guard !showsDiff else { return }

    if !showsChecklist { composing = false }

    DeskMotion.panel { showsChecklist.toggle() }
  }

  private func closeChecklist() {
    DeskMotion.panel { showsChecklist = false }
  }

  private func dismissChecklist() -> Bool {
    guard showsChecklist else { return false }

    closeChecklist()

    return true
  }

  private var title: String { showsDiff ? "Changes" : summary }

  private var summary: String {
    let whole =
      model.ticket?.summary ?? (model.instance == nil ? app.conversation(model.key)?.summary : nil) ?? "Conversation"

    return String(whole.prefix { !$0.isNewline })
  }

  private var subtitle: String {
    if showsReview { return reviewSummary }

    if reviewing != nil { return summary }

    guard let ticket = model.ticket else { return model.instance?.name ?? "" }

    return [
      model.instance?.name, ticket.isLocal && !ticket.isChat ? "Local · \(ticket.kind.label)" : ticket.shownKey,
      app.project(at: ticket.repository)?.name,
    ]
    .compactMap(\.self).joined(separator: " · ")
  }

  private var reviewSummary: String {
    let files = review.files
    let added = files.map(\.added).reduce(0, +)
    let removed = files.map(\.removed).reduce(0, +)
    let against = review.diff.value?.baseBranch.map { " against \($0)" } ?? ""

    return "\(summary) · \(files.count) \(files.count == 1 ? "file" : "files"), +\(added) −\(removed)\(against)"
  }

  private var pillSubtitle: String {
    guard let ticket = model.ticket else { return model.instance?.name ?? "" }

    let keyPart = ticket.isLocal && !ticket.isChat ? "Local · \(ticket.kind.label)" : ticket.shownKey
    let stagePart = ticket.isChat ? nil : ticket.stageName
    let parts = [model.instance?.name, keyPart, stagePart].compactMap(\.self)

    return parts.isEmpty && pillProject == nil ? (model.working ? "Working" : "Chat") : parts.joined(separator: " · ")
  }

  private var pillProject: Project? {
    guard let ticket = model.ticket, ticket.isChat else { return nil }

    return app.project(at: ticket.repository)
  }

  private var keys: KeyMap { keyboard.preferences.keys }

  @PageToolsBuilder private var toolbar: some PageTools {
    if showsDiff {
      PageTool(.leading) {
        HStack(spacing: Space.xs) {
          if reviewing != nil {
            Button("Back to the conversation", systemImage: "chevron.backward") { reviewing = nil }
              .labelStyle(.iconOnly)
              .buttonStyle(ToolbarButtonStyle(iconOnly: true))
              .hint("Back to the conversation")
          }

          PageTitleLabel(title: title, subtitle: subtitle)
        }
        .windowLightsClearance()
      }
    } else {
      PageTool(.leading) {
        ConversationTitlePill(
          title: summary, subtitle: pillSubtitle, project: pillProject, working: model.working,
          staged: model.ticket?.kind.hasStages == true,
          todos: model.snapshot?.todos ?? [],
          open: showsChecklist, shortcut: keys.labels("mac.checklist").first, toggle: toggleChecklist
        )
        .windowLightsClearance()
      }
    }

    if !showsDiff, let ticket = model.ticket, ticket.kind.hasStages {
      PageTool {
        DeskSegments(
          label: "Mode", selection: Binding(get: { ticket.mode }, set: { model.setMode($0) }),
          choices: [(WorkflowMode.manual, "Manual"), (.auto, "Auto")]
        )
        .help("Manual waits for you before each stage; auto carries on")
      }
    }

    if model.instance == nil, reviewAwaited, model.ticket?.checkout != nil, reviewing == nil {
      PageTool(.leading) {
        DeskSegments(
          label: "Show", selection: $readingTranscript, choices: [(false, "Review"), (true, "Conversation")]
        )
        .help("The branch's diff for review, or the conversation")
      }
    }

    if showsReview {
      PageTool {
        Menu {
          Picker(
            "Compare",
            selection: Binding(
              get: { review.scope },
              set: { next in Task { await review.load(model.client, scope: next) } })
          ) {
            ForEach(DiffScope.options(including: review.scope), id: \.self) { scope in
              Text(DiffScope.labels(for: scope).full).tag(scope)
            }
          }
          .pickerStyle(.inline)

          Button("Against a commit…", systemImage: "clock.arrow.circlepath") {
            pickingReviewCommit = true
          }
          .disabled(git.status.value?.head == nil)
        } label: {
          PopUpLabel { Text(DiffScope.labels(for: review.scope).short) }
        }
        .boardPopUp()
        .hint("Compare with")
        .anchoredPopover(isPresented: $pickingReviewCommit, arrowEdge: .bottom) {
          CommitPickerSheet(target: git.target, branch: git.status.value?.branch, client: model.client) { commit in
            Task { await review.load(model.client, scope: DiffScope.commit(commit.id)) }
          }
        }
      }

      PageTool {
        DeskSegments(
          label: "Diff layout", selection: $layout, choices: [DiffLayout.unified, .split].map { ($0, $0.label) }
        )
        .help("Show changes side by side or in one column")
      }

      PageTool {
        Button("Refresh", systemImage: "arrow.clockwise") { Task { await review.load(model.client) } }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .hint("Refresh")
      }

      PageTool {
        RequestChangesButton().buttonStyle(ToolbarButtonStyle())
      }

      if model.ticket?.status == .approval {
        PageTool {
          Button("Approve") { model.approve() }
            .buttonStyle(ToolbarButtonStyle(prominent: true))
            .help("Approve the review and carry on")
        }
      }
    }

    if reviewing != nil, let diff {
      ConversationDiffItems(git: git, diff: diff, client: model.client, comparing: $comparing, drawerOpen: showsDrawer)
    }

    PageToolGroup {
      Button("Stop", systemImage: "stop.fill") { model.stopTurn() }
        .tint(Palette.red)
        .keyboardShortcut(model.working ? KeyboardShortcut(".", modifiers: .command) : nil)
        .hint("Stop")
    }
    .hidden(!model.working)

    if !showsDiff { runItems }
  }

  @PageToolsBuilder private var runItems: some PageTools {
    RunTools(
      model: model, pane: paneModel?.id, store: paneStore, keys: keys, drawerOpen: showsDrawer,
      toggleChanges: toggleChanges)

    if model.instance == nil, let ticket = model.ticket {
      PageGap(placement: .primaryAction)

      PageToolGroup {
        Menu("More", systemImage: "ellipsis") {
          if ticket.isChat {
            Button("Link a ticket or page…", systemImage: "link") { linking = true }
              .help("Link a ticket, pull request, todo or event")
          }

          if ticket.repository != nil {
            Button("Fork to Pi", systemImage: "arrow.up.forward.app") { forking = true }
              .help("Copy this conversation into the Pi CLI")
          }

          ConversationActionItems(item: ticket) { prompt = $0 }
        }
        .menuIndicator(.hidden)
        .hint("More")
        .anchoredPopover(isPresented: $forking, arrowEdge: .bottom) { PiForkSheet(ticket: ticket).environment(model) }
        .anchoredPopover(isPresented: $linking, arrowEdge: .bottom) { ChatLinkPicker().environment(model) }
        .modifier(LeavingPrompts(ticket: ticket, prompt: $prompt))
      }
    }
  }

  private var showsDrawer: Binding<Bool> {
    Binding {
      agent != nil || drawerOpen
    } set: {
      agent = nil
      drawerOpen = $0
    }
  }

  private func toggleChanges() {
    if agent == nil, drawerOpen, panelTab == ConversationTab.changes.rawValue {
      drawerOpen = false
    } else {
      open(.changes)
    }
  }

  private func open(_ tab: ConversationTab) {
    panelTab = tab.opening(over: panelTab).rawValue
    showsDrawer.wrappedValue = true
  }

  private func showGit(_ tab: ConversationTab) {
    panelTab = tab.rawValue
    showsDrawer.wrappedValue = true
  }
}

struct DiffReview: Hashable, Identifiable {
  var scope: String?

  var id: String { scope ?? "" }
}

// oxlint-disable-next-line visor/comments -- SwiftUI replaces \.dismiss whenever a navigationDestination updates
/// The chat's prompts, which leave the page once the chat is removed. SwiftUI replaces `\.dismiss` each time a page is
/// pushed or its destination updates, so `ConversationView` reading it would rebuild the drawer it hands to its Git
/// pages, update their destination and never finish laying out.
private struct LeavingPrompts: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  let ticket: Ticket
  @Binding var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    content.conversationPrompts(ticket, prompt: $prompt, removed: { dismiss() })
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI rebuilds every button of a toolbar item group whose buttons change
/// The run's buttons, one capsule in the page's own bar. In the window's toolbar SwiftUI rebuilds a whole item group
/// when its buttons change, so each button that comes and goes is a group of its own that hides instead; groups side
/// by side still share one glass capsule there.
private struct RunTools: PageTools {
  let model: ConversationModel
  let pane: PaneID?
  let store: PaneStore
  let keys: KeyMap
  @Binding var drawerOpen: Bool
  let toggleChanges: () -> Void

  private var coding: Bool { model.ticket?.checkout != nil }

  func bar(_ edge: PageToolEdge) -> some View {
    PageToolGroup {
      if coding { changes }

      panes

      details
    }
    .bar(edge)
  }

  var items: some ToolbarContent {
    PageToolGroup { changes }.hidden(!coding).items

    if model.instance == nil { PageToolGroup { panes }.items }

    PageToolGroup { details }.items
  }

  private var changes: some View {
    Button {
      toggleChanges()
    } label: {
      Label {
        Text("Changes")
      } icon: {
        Image.gitBranch
      }
    }
    .shortcut(coding ? "app.diff" : nil, in: keys)
    .hint("Changes", action: "app.diff")
  }

  @ViewBuilder private var panes: some View {
    if model.instance == nil {
      let browser = store.linkedPane(for: model.key, kind: .browser)
      let browserLabel = browser.map { store.isLinkedPaneFocused($0) ? "Close browser" : "Focus browser" } ?? "Browser"

      Button(browserLabel, systemImage: "globe") {
        store.toggleLinkedPane(for: model.key, kind: .browser, from: pane)
      }
      .shortcut("app.browser", in: keys)
      .hint(browserLabel, action: "app.browser")

      let device = store.linkedPane(for: model.key, kind: .device)
      let deviceLabel = device.map { store.isLinkedPaneFocused($0) ? "Close device" : "Focus device" } ?? "Open device"

      Button(deviceLabel, systemImage: "iphone") {
        store.toggleLinkedPane(for: model.key, kind: .device, from: pane)
      }
      .hint(deviceLabel)
    }
  }

  private var details: some View {
    Toggle("Details", systemImage: "sidebar.right", isOn: $drawerOpen)
      .hint(drawerOpen ? "Hide details" : "Show details", action: "app.details")
  }
}
