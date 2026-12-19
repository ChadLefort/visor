import SwiftUI
import VisorKit

struct ConversationView: View {
  @Environment(AppModel.self) private var app
  @State private var model: ConversationModel
  @State private var draft: ConversationDraft
  @State private var git: GitModel
  @AppStorage(ConversationTab.storageKey) private var panelTab = ConversationTab.details.rawValue
  @AppStorage("conversation.drawer") private var drawerOpen = true
  @State private var prompt: ConversationPrompt?
  @State private var reviewing: DiffReview?
  @State private var diff: EditorBridge?
  @State private var pickingFile = false
  @State private var comparing = false
  @State private var review: ReviewDiff
  @AppStorage("review.layout") private var layout = DiffLayout.split
  @State private var readingTranscript = false
  @State private var forking = false
  @State private var devices = DevicePanes.shared
  @State private var browsers = BrowserPanes.shared
  @State private var agent: StageAgent?
  @State private var external: TicketLinks?
  #if DEBUG
    // oxlint-disable-next-line visor/comments -- -VisorShow is passed by the VisorUITests screenshot walk
    /// `-VisorShow stagereview` puts the review stage's diff over a run in another stage, so it can be captured.
    @State private var demoStageReview = false
  #endif
  @FocusState private var composing: Bool
  @Environment(\.dismiss) private var dismiss

  init(key: String, instance: LinkMember? = nil) {
    let model = ConversationModel(key: key, instance: instance)
    let draft = ConversationDraft(key: key, instance: instance)

    model.quote = draft.quote
    _model = State(initialValue: model)
    _draft = State(initialValue: draft)
    _git = State(initialValue: GitModel(target: .conversation(key)))
    _review = State(initialValue: ReviewDiff(key: key))
  }

  private var showsReview: Bool {
    guard model.instance == nil, model.ticket?.checkout != nil, !readingTranscript, reviewing == nil else {
      return false
    }

    #if DEBUG
      if demoStageReview { return true }
    #endif

    return reviewAwaited
  }

  private var reviewAwaited: Bool { model.ticket?.awaitsReview == true && model.ticket?.status != .blocked }

  private var sidePaneShown: Bool {
    (model.instance == nil && browsers.shows(model.key)) || devices.shows(model.key)
  }

  private var showsDiff: Bool { showsReview || reviewing != nil }

  var body: some View {
    ConversationPane(model: model, draft: draft, composing: $composing)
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
          if !showsDiff { ConversationHeader(title: summary, external: external) }
        }
        .overlay(alignment: .bottomTrailing) {
          if model.instance == nil {
            ConnectedTabBadge(conversation: model.key, revision: model.snapshot?.messages.count ?? 0)
              .alignmentGuide(.bottom) { $0[.top] }
              .padding(.trailing, ReadingColumn.side)
          }
        }
      }
      .browserPane(model.key, offered: model.instance == nil)
      .devicePane(shown: devices.shows(model.key)) { devices.set(model.key, false) }
      // oxlint-disable-next-line visor/comments -- macOS lists windows in the Window menu by title
      // The window keeps the title for its Window menu.
      .navigationTitle(title)
      .navigationSubtitle(subtitle)
      .toolbar(removing: .title)
      .inspector(
        isPresented: Binding(
          get: { drawerOpen && !showsDiff && !sidePaneShown },
          set: { if !showsDiff, !sidePaneShown { drawerOpen = $0 } })
      ) {
        RunDrawer(
          git: git, coding: model.ticket?.checkout != nil, reviewing: reviewing != nil, review: { reviewing = $0 },
          external: external
        ) {
          draft.text = Split.addingRun(to: draft.text)
        }
        .detailsDrawer(DrawerWidths.shared.details)
        .pageBackdrop()
      }
      .toolbar { toolbar }
      .task(id: model.ticket?.updatedAt) {
        if model.ticket != nil { external = try? await model.client?.links(of: model.key) }
      }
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
      .agentDrawer($agent)
      .hostsDrawers()
      .focusedSceneValue(
        \.conversationKeys,
        ConversationKeys(toggleDetails: { drawerOpen.toggle() }, focusComposer: { composing = true })
      )
      .opensArtifactsInBrowserPane(model.key, offered: model.instance == nil)
      .environment(model)
      #if DEBUG
        .modifier(
          DemoSheets(
            model: model, git: git, forking: $forking, reviewing: $reviewing,
            stageReview: $demoStageReview, agent: $agent))
      #endif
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
      ticket.repository.map { Project(path: $0).name },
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

  private var keys: KeyMap { Keyboard.shared.preferences.keys }

  @ToolbarContentBuilder private var toolbar: some ToolbarContent {
    if showsDiff {
      ToolbarItem(placement: .navigation) {
        HStack(spacing: Space.xs) {
          if reviewing != nil {
            Button("Back to the conversation", systemImage: "chevron.backward") { reviewing = nil }
              .labelStyle(.iconOnly)
              .buttonStyle(ToolbarButtonStyle(iconOnly: true))
              .help("Back to the conversation")
          }

          PageTitleLabel(title: title, subtitle: subtitle)
        }
      }
      .sharedBackgroundVisibility(.hidden)
    }

    if !showsDiff, let ticket = model.ticket, ticket.kind.hasStages {
      ToolbarItem(placement: .primaryAction) {
        DeskSegments(
          label: "Mode", selection: Binding(get: { ticket.mode }, set: { model.setMode($0) }),
          choices: [(WorkflowMode.manual, "Manual"), (.auto, "Auto")]
        )
        .help("Manual waits for you before each stage; auto carries on")
      }
      .sharedBackgroundVisibility(.hidden)
    }

    if model.instance == nil, reviewAwaited, model.ticket?.checkout != nil, reviewing == nil {
      ToolbarItem(placement: .navigation) {
        DeskSegments(
          label: "Show", selection: $readingTranscript, choices: [(false, "Review"), (true, "Conversation")]
        )
        .help("The branch's diff for review, or the conversation")
      }
      .sharedBackgroundVisibility(.hidden)
    }

    if showsReview {
      ToolbarItem(placement: .primaryAction) {
        DeskSegments(
          label: "Diff layout", selection: $layout, choices: [DiffLayout.unified, .split].map { ($0, $0.label) }
        )
        .help("Show changes side by side or in one column")
      }
      .sharedBackgroundVisibility(.hidden)

      ToolbarItem(placement: .primaryAction) {
        Button("Refresh", systemImage: "arrow.clockwise") { Task { await review.load(model.client) } }
          .buttonStyle(ToolbarButtonStyle(iconOnly: true))
          .help("Read the branch's changes again")
      }
      .sharedBackgroundVisibility(.hidden)

      ToolbarItem(placement: .primaryAction) {
        RequestChangesButton().buttonStyle(ToolbarButtonStyle())
      }
      .sharedBackgroundVisibility(.hidden)

      if model.ticket?.status == .approval {
        ToolbarItem(placement: .primaryAction) {
          Button("Approve") { model.approve() }
            .buttonStyle(ToolbarButtonStyle(prominent: true))
            .help("Approve the review and carry on")
        }
        .sharedBackgroundVisibility(.hidden)
      }
    }

    if reviewing != nil, let diff {
      ConversationDiffItems(git: git, diff: diff, client: model.client, picking: $pickingFile, comparing: $comparing)
    }

    if model.working {
      ToolbarItem(placement: .primaryAction) {
        Button("Stop", systemImage: "stop.fill") { model.stopTurn() }
          .tint(Palette.red)
          .keyboardShortcut(".", modifiers: .command)
      }
    }

    if !showsDiff { runItems }
  }

  @ToolbarContentBuilder private var runItems: some ToolbarContent {
    ToolbarItemGroup(placement: .primaryAction) {
      if model.ticket?.checkout != nil {
        Button {
          toggleChanges()
        } label: {
          Label {
            Text("Changes")
          } icon: {
            Image.gitBranch
          }
        }
        .shortcut("app.diff", in: keys)
        .help("Changes")
      }

      if model.instance == nil {
        let label = browsers.label(model.key)

        Button(label, systemImage: "globe") { browsers.set(model.key, !browsers.shows(model.key)) }
          .shortcut("app.browser", in: keys)
          .help(label)
      }

      if model.instance == nil {
        let shown = devices.shows(model.key)

        Button(shown ? "Close device" : "Open device", systemImage: "iphone") { devices.set(model.key, !shown) }
          .help(shown ? "Close device" : "Open device")
      }

      if !sidePaneShown {
        Toggle("Details", systemImage: "sidebar.right", isOn: $drawerOpen)
          .help(drawerOpen ? "Hide details" : "Show details")
      }
    }

    if model.instance == nil, let ticket = model.ticket {
      ToolbarSpacer(.fixed, placement: .primaryAction)

      ToolbarItem(placement: .primaryAction) {
        Menu("More", systemImage: "ellipsis") {
          if ticket.repository != nil {
            Button("Fork to Pi", systemImage: "arrow.up.forward.app") { forking = true }
              .help("Copy this conversation into the Pi CLI")
          }

          ConversationActionItems(item: ticket) { prompt = $0 }
        }
        .menuIndicator(.hidden)
        .help("More")
        .popover(isPresented: $forking, arrowEdge: .bottom) { PiForkSheet(ticket: ticket).environment(model) }
        .conversationPrompts(ticket, prompt: $prompt, removed: { dismiss() })
        #if DEBUG
          .showsForCapture("rename") { prompt = .rename }
        #endif
      }
    }
  }

  private func toggleChanges() {
    if drawerOpen, panelTab == ConversationTab.changes.rawValue { drawerOpen = false } else { open(.changes) }
  }

  private func open(_ tab: ConversationTab) {
    panelTab = tab.opening(over: panelTab).rawValue
    drawerOpen = true
  }
}

struct DiffReview: Hashable, Identifiable {
  var scope: String?

  var id: String { scope ?? "" }
}
