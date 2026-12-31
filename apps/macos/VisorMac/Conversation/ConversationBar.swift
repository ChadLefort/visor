import SwiftUI
import VisorKit

struct ConversationBar: View {
  @Environment(ConversationModel.self) private var model
  @Environment(PaneStore.self) private var store
  @Bindable var visit: ConversationVisit
  let title: String
  let subtitle: String
  let external: TicketLinks?
  let pane: PaneID
  let fit: PaneBarFit
  @Binding var drawerOpen: Bool
  let toggleChecklist: () -> Void
  let toggleChanges: () -> Void

  var body: some View {
    ConversationTitle(
      title: title, subtitle: subtitle, external: external, titled: !store.floats(pane), open: visit.showsChecklist,
      toggle: toggleChecklist, pane: pane
    )
    .frame(maxWidth: .infinity, alignment: .leading)
    .vimControls(.runHeader)

    HStack(spacing: Space.xs) {
      if fit != .narrow, let ticket = model.ticket, ticket.kind.hasStages { ModeMenu(ticket: ticket) }

      if model.working { TurnStopButton().barCapsule() }

      if fit != .narrow {
        HStack(spacing: 0) { tools(fit == .wide ? RunTool.allCases : RunTool.kept) }
          .toggleStyle(PageToolToggle())
          .barCapsule()
      }

      ConversationMore(visit: visit) {
        if fit != .wide {
          tools(fit == .narrow ? RunTool.allCases : RunTool.folded)

          Divider()
        }

        if fit == .narrow, let ticket = model.ticket, ticket.kind.hasStages {
          ModePicker(ticket: ticket).pickerStyle(.menu)
        }

        Button("Checklist", systemImage: "checklist", action: toggleChecklist)

        if !store.floats(pane) {
          Divider()

          PaneMenu(pane: pane)
        }
      }
      .barCapsule()
    }
    .labelStyle(.iconOnly)
    .font(.desk(.row))
    .foregroundStyle(Palette.text)
    .fixedSize()
    .vimControls(.pageTools)
  }

  private func tools(_ shown: [RunTool]) -> some View {
    RunButtons(shown: shown, pane: pane, drawerOpen: $drawerOpen, toggleChanges: toggleChanges)
  }
}

struct ConversationTitle: View {
  let title: String
  let subtitle: String
  let external: TicketLinks?
  var titled = true
  var pillHeight: CGFloat = 28
  let open: Bool
  let toggle: () -> Void
  var pane: PaneID?
  @Environment(ConversationModel.self) private var model

  var body: some View {
    VStack(alignment: .leading, spacing: 3) {
      if titled {
        HStack(spacing: 6) {
          if let ticket = model.ticket, ActivityStatus(ticket) == .running || ActivityStatus(ticket).needsOwner {
            StatusIcon(ticket: ticket).font(.system(size: 13)).frame(width: 14, height: 14)
          }

          Text(title)
            .font(.desk(.row, weight: .semibold))
            .foregroundStyle(Palette.text)
            .lineLimit(1)
            .accessibilityAddTraits(.isHeader)
        }
        .help(title)
        .maximizes(pane)
      }

      ConversationLinks(
        external: external, subtitle: subtitle, work: model.listedWork, height: pillHeight, open: open, toggle: toggle)
    }
  }
}

struct ToolbarTitle<Title: View>: View {
  @ViewBuilder let title: () -> Title
  @Environment(DrawerWidths.self) private var drawers

  var body: some View {
    title().frame(width: min(560, max(220, drawers.window - 740)), alignment: .leading).padding(.leading, Space.xs)
  }
}

struct ListedWork {
  let name: String
  let done: Int
  let total: Int
}

extension ConversationModel {
  var listedWork: ListedWork? {
    if !todos.isEmpty { return ListedWork(name: "Checklist", done: todos.count(where: \.done), total: todos.count) }

    if let runs = split?.runs, !runs.isEmpty {
      return ListedWork(name: "Runs", done: runs.count { !$0.active }, total: runs.count)
    }

    guard let members = council?.runs.last?.members, !members.isEmpty else { return nil }

    return ListedWork(name: "Council", done: members.count(where: \.state.settled), total: members.count)
  }
}

struct ProgressButton: View {
  let ticket: Ticket?
  let work: ListedWork?
  var named = true
  let open: Bool
  let toggle: () -> Void
  @Environment(\.barControlHeight) private var height
  @State private var hovering = false

  var body: some View {
    if let ticket, ticket.kind.hasStages {
      let steps = ticket.stageSteps
      let done = steps.filter(\.passed).count

      let finished = ticket.status == .completed

      button(done: done, of: steps.count, tint: finished ? Palette.accent : ticket.stageTint) {
        if named { Text(finished ? "Completed" : ticket.stageName).fontWeight(.semibold).foregroundStyle(Palette.text) }

        if named, !finished, let state = ticket.stageStateLabel {
          Text(state).foregroundStyle(ticket.stageTint)
        } else {
          Text("\(done)/\(steps.count)").foregroundStyle(Palette.muted).monospacedDigit()
        }
      }
      .accessibilityLabel(
        ["Stage \(ticket.stageName)", ticket.stageStateLabel, "\(done) of \(steps.count) done"].compactMap(\.self)
          .joined(separator: ", "))
    } else if let work {
      button(done: work.done, of: work.total, tint: Palette.accent) {
        Text("\(work.done)/\(work.total)").foregroundStyle(Palette.text).monospacedDigit()
      }
      .accessibilityLabel("\(work.name), \(work.done) of \(work.total) done")
    }
  }

  private func button(done: Int, of total: Int, tint: Color, @ViewBuilder words: () -> some View) -> some View {
    Button(action: toggle) {
      HStack(spacing: 7) {
        Ring(percent: 100 * Double(done) / Double(max(total, 1)), color: tint)
          .padding(1.25)
          .frame(width: 15, height: 15)
          .animation(DeskMotion.enter, value: done)
          .accessibilityHidden(true)

        words().font(.desk(.body))

        Image(systemName: open ? "chevron.up" : "chevron.down")
          .font(.system(size: 10, weight: .semibold))
          .foregroundStyle(Palette.muted)
      }
      .lineLimit(1)
      .padding(.horizontal, 10)
      .frame(height: height)
      .fixedSize()
      .background(Palette.text.opacity(hovering ? 0.06 : 0), in: .capsule)
      .controlGlass(in: .capsule, tint: open ? Palette.accent.opacity(0.3) : nil)
      .contentShape(.capsule)
    }
    .buttonStyle(.plain)
    .onHover { hovering = $0 }
    .animation(DeskMotion.hover, value: hovering)
    .accessibilityValue(open ? "Shown" : "Folded")
    .hint(ticket?.kind.hasStages == true ? "Stages and checklist" : "Checklist", action: "mac.checklist")
  }
}

struct ModePicker: View {
  let ticket: Ticket
  @Environment(ConversationModel.self) private var model

  var body: some View {
    Picker("Mode", selection: Binding(get: { ticket.mode }, set: { model.setMode($0) })) {
      Text("Manual").tag(WorkflowMode.manual)
      Text("Auto").tag(WorkflowMode.auto)
    }
  }
}

struct ModeMenu: View {
  let ticket: Ticket
  @Environment(\.barControlHeight) private var height

  var body: some View {
    Menu {
      ModePicker(ticket: ticket).pickerStyle(.inline)
    } label: {
      HStack(spacing: 6) {
        Text(ticket.mode == .auto ? "Auto" : "Manual").font(.desk(.body, weight: .medium))
        Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.muted)
      }
      .foregroundStyle(Palette.text)
      .padding(.horizontal, 12)
      .frame(height: height)
      .controlGlass(in: .capsule)
      .contentShape(.capsule)
    }
    .boardPopUp()
    .accessibilityLabel("Mode")
    .accessibilityValue(ticket.mode == .auto ? "Auto" : "Manual")
    .hint("Manual waits for you before each stage; auto carries on")
  }
}

struct TurnStopButton: View {
  @Environment(ConversationModel.self) private var model

  var body: some View {
    Button("Stop", systemImage: "stop.fill") { model.stopTurn() }
      .foregroundStyle(Palette.red)
      .keyboardShortcut(model.working ? KeyboardShortcut(".", modifiers: .command) : nil)
      .hint("Stop")
  }
}

struct ConversationMore<Extra: View>: View {
  @Environment(ConversationModel.self) private var model
  @Bindable var visit: ConversationVisit
  @ViewBuilder let extra: () -> Extra

  var body: some View {
    let ticket = model.instance == nil ? model.ticket : nil

    Menu("More", systemImage: "ellipsis") {
      if let ticket {
        MoreActions(visit: visit, ticket: ticket)

        Divider()
      }

      extra()
    }
    .menuStyle(.button)
    .menuIndicator(.hidden)
    .menuChoices()
    .hint("More")
    .background {
      if let ticket {
        Color.clear
          .anchoredPopover(isPresented: $visit.forking, arrowEdge: .bottom) {
            PiForkSheet(ticket: ticket).environment(model)
          }
          .anchoredPopover(isPresented: $visit.linking, arrowEdge: .bottom) { ChatLinkPicker().environment(model) }
          .modifier(LeavingPrompts(ticket: ticket, prompt: $visit.prompt))
      }
    }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI makes an NSMenu of these for the overflow menu each time they update, so in a view of their own only their chat updates them
private struct MoreActions: View {
  let visit: ConversationVisit
  let ticket: Ticket

  var body: some View {
    if ticket.isChat {
      Button("Link a ticket or page…", systemImage: "link") { visit.linking = true }
        .help("Link a ticket, pull request, todo or event")
    }

    if ticket.canForkToPi {
      Button("Fork to Pi", systemImage: "arrow.up.forward.app") { visit.forking = true }
        .help("Copy this conversation into the Pi CLI")
    }

    ConversationActionItems(item: ticket) { visit.prompt = $0 }
  }
}

// oxlint-disable-next-line visor/comments -- SwiftUI replaces dismiss whenever a destination updates, so ConversationView reading it would update its Git pages and never settle
private struct LeavingPrompts: ViewModifier {
  @Environment(\.dismiss) private var dismiss
  let ticket: Ticket
  @Binding var prompt: ConversationPrompt?

  func body(content: Content) -> some View {
    content.conversationPrompts(ticket, prompt: $prompt, removed: { dismiss() })
  }
}

enum RunTool: CaseIterable {
  case changes, browser, device, details

  static let kept: [RunTool] = [.changes, .details]
  static let folded: [RunTool] = [.browser, .device]
}

struct RunButtons: View {
  var shown = RunTool.allCases
  let pane: PaneID?
  @Binding var drawerOpen: Bool
  let toggleChanges: () -> Void
  @Environment(ConversationModel.self) private var model
  @Environment(PaneStore.self) private var store
  @Environment(Keyboard.self) private var keyboard

  private var keys: KeyMap { keyboard.preferences.keys }

  var body: some View {
    if shown.contains(.changes), model.ticket?.checkout != nil { changes }

    if model.instance == nil {
      if shown.contains(.browser) {
        linked(.browser, "Browser", symbol: "globe").shortcut("app.browser", in: keys)
          .hint("Browser", action: "app.browser")
      }

      if shown.contains(.device) { linked(.device, "Device", symbol: "iphone").hint("Device") }
    }

    if shown.contains(.details) {
      Toggle("Details", systemImage: "sidebar.right", isOn: $drawerOpen)
        .hint(drawerOpen ? "Hide details" : "Show details", action: "app.details")
    }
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
    .shortcut("app.diff", in: keys)
    .hint("Changes", action: "app.diff")
  }

  private func linked(_ kind: LinkedPaneKind, _ name: String, symbol: String) -> some View {
    let open = store.linkedPane(for: model.key, kind: kind)
    let label = open.map { "\(store.isLinkedPaneFocused($0) ? "Close" : "Focus") \(name.lowercased())" } ?? name

    return Button(label, systemImage: symbol) { store.toggleLinkedPane(for: model.key, kind: kind, from: pane) }
  }
}
