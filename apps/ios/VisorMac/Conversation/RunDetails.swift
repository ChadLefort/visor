import SwiftUI
import VisorKit

struct RunDetails: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  let git: GitModel
  let review: (() -> Void)?
  let external: TicketLinks?
  let addRun: () -> Void
  @State private var linking = false
  @State private var artifact: ArtifactSummary?
  @State private var editorFailure: String?

  var body: some View {
    VStack(spacing: 0) {
      sections

      if let review {
        Button("Review changes", systemImage: "chevron.left.forwardslash.chevron.right", action: review)
          .buttonStyle(BoardButtonStyle())
          .help("The whole diff, where you can comment on lines and send the review to Visor")
          .padding(.vertical, Space.md)
          .frame(maxWidth: .infinity)
      }
    }
    .detailSheet(item: $artifact) { ArtifactViewer(id: $0.id).environment(model) }
    .task(id: ticket.key) {
      async let planned: Void? = read(ChatsService.planning(ticket.key))?.watch()
      async let missed: Void? = read(ChatsService.cacheMisses(ticket.key))?.watch()

      _ = await (planned, missed)
    }
    .alert(
      "Couldn't open the editor", isPresented: Binding(get: { editorFailure != nil }, set: { _ in editorFailure = nil })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(editorFailure ?? "")
    }
  }

  private func read<Value>(_ query: Query<Value>) -> Cached<Value>? {
    model.client.map { app.queries(for: $0)[query] }
  }

  private var planning: LinkedPlanning? { read(ChatsService.planning(ticket.key))?.value }
  private var misses: CacheMisses? { read(ChatsService.cacheMisses(ticket.key))?.value }

  private var sections: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        DetailsSection(ticket.isChat ? "Chat details" : "Ticket details", symbol: "list.clipboard", ruled: false) {
          VStack(alignment: .leading, spacing: 0) { details }
        }

        if let planning, !planning.todos.isEmpty || !planning.events.isEmpty { PlanningCard(planning: planning) }

        if let snapshot = model.snapshot { RunProgress(snapshot: snapshot, addRun: addRun) }

        if let next {
          DetailsSection("Next", symbol: "arrow.forward.circle") {
            Text(next).lineSpacing(2).foregroundStyle(Palette.text).padding(.bottom, Space.xxs)
          }
        }

        if ticket.kind.hasPlanningStep { StageResults(ticket: ticket) }

        artifacts

        DetailsSection("Linked", symbol: "link") {
          ForEach(pages.linked) { item in
            Button {
              if let page = item.page { app.path.append(page) } else if let url = item.url { openURL(url) }
            } label: {
              DrawerLink(symbol: item.symbol, title: item.title, detail: item.detail, mono: item.mono, mark: item.mark)
            }
            .disabled(item.page == nil && item.url == nil)
            .itemActions {
              if let page = item.page { Button("Open", systemImage: "arrow.right") { app.path.append(page) } }

              if let url = item.url {
                Button("Open in browser", systemImage: "safari") { openURL(url) }
                Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
              }
            }
          }

          Button("Link a ticket or page", systemImage: "plus") { linking = true }
            .foregroundStyle(Palette.accent)
            .drawerRow()
            .anchoredPopover(isPresented: $linking, arrowEdge: .leading) { ChatLinkPicker().environment(model) }
        }

        if let usage = model.snapshot?.usage {
          SessionSection(usage: usage, context: model.snapshot?.agent.context, misses: misses)
        }
      }
      .buttonStyle(.plain)
      .padding(.top, Space.xxs)
    }
    .contentMargins(.bottom, Space.xxxl, for: .scrollContent)
    .scrollEdgeFades()
    .scrollIndicators(.never)
  }

  private func branchFact(_ branch: String) -> some View {
    let status = git.status.value
    let remote = status?.remotes.contains("origin") == true ? "origin" : status?.remotes.first

    return Fact("Branch") {
      Text(branch).font(.mono(12)).foregroundStyle(Palette.text).truncationMode(.middle).textSelection(.enabled)
    }
    .itemActions {
      if let folder = ticket.workspace ?? ticket.checkout, let client = model.client, model.instance == nil {
        Button("Open in editor", systemImage: "square.and.pencil") {
          Task {
            do { try await ExternalEditor.open(client: client, folder: folder) } catch {
              editorFailure = ExternalEditor.message(error)
            }
          }
        }
      }

      if let remote, status?.upstream?.ahead != 0 {
        Button("Push to \(remote)", systemImage: "arrow.up") {
          Task { await git.ask(.push(branch, to: remote), model.client) }
        }
      }

      Button("Copy branch", systemImage: "doc.on.doc") { Clipboard.copy(branch) }

      if let workspace = ticket.workspace {
        Button("Copy worktree path", systemImage: "folder") { Clipboard.copy(workspace) }
      }
    }
  }

  private var pages: TicketPages { TicketPages(ticket: ticket, external: external, inApp: model.instance == nil) }

  @ViewBuilder private var details: some View {
    if ticket.isChat {
      Fact("Directory") {
        if let project = app.project(at: ticket.repository) {
          ProjectLabel(project: project, iconSize: 13, font: .mono(12))
        } else {
          Text("No project").font(.mono(12)).foregroundStyle(Palette.text)
        }
      }

      Fact("Edits") {
        Text(ticket.workspaceMode == "worktree" ? "In its own worktree" : "In the directory")
          .foregroundStyle(Palette.text)
      }

      Fact(ticket.chatTickets.count > 1 ? "Linked tickets" : "Linked ticket") {
        if ticket.chatTickets.isEmpty {
          Text("None yet").foregroundStyle(Palette.text)
        } else {
          HStack(spacing: Space.xs) {
            ForEach(ticket.chatTickets, id: \.key) { linked in
              Button(linked.key) { openTicket(linked.key, url: external?.linkedJira?[linked.key]?.available) }
                .font(.mono(12))
                .foregroundStyle(Palette.cyan)
            }
          }
        }
      }

      if ticket.chatTickets.count == 1, let summary = ticket.chatTickets.first?.summary, !summary.isEmpty {
        Text(summary).foregroundStyle(Palette.muted).lineLimit(2).frame(maxWidth: .infinity, alignment: .leading)
          .padding(.bottom, Space.xs)
      }
    } else {
      if !ticket.description.isEmpty {
        MarkdownText(text: ticket.description).textSelection(.enabled)
          .padding(.top, Space.xxs)
          .padding(.bottom, Space.md)
      }

      if let key = ticket.shownKey { ticketKey(key) }

      if let project = app.project(at: ticket.repository) {
        Fact("Project") { ProjectLabel(project: project, iconSize: 13, font: .mono(12)) }
      }
    }

    if let instance = model.instance { Fact("Host") { Text(instance.name).foregroundStyle(Palette.text) } }

    if let started = ISO8601.date(ticket.createdAt) {
      Fact("Started") {
        Text(
          Calendar.current.isDateInToday(started)
            ? started.formatted(date: .omitted, time: .shortened)
            : "\(started.formatted(.dateTime.month(.abbreviated).day())), \(started.formatted(date: .omitted, time: .shortened))"
        )
        .foregroundStyle(Palette.text)
      }
    }

    if let workspace = ticket.workspace { WorkspacePath(path: workspace) }

    if let branch = ticket.branch { branchFact(branch) }

    Fact("Runtime") {
      if ticket.isChat, ticket.workspace == nil, model.instance == nil {
        BoardPicker(
          title: "Runtime",
          selection: Binding(
            get: { WorkspaceRuntime(rawValue: ticket.workspaceRuntime ?? "") ?? .host },
            set: { model.setRuntime($0) }),
          choices: WorkspaceRuntime.allCases.map { ($0, WorkspaceRuntime.label($0.rawValue)) })
      } else {
        Text(WorkspaceRuntime.label(ticket.workspaceRuntime ?? WorkspaceRuntime.host.rawValue))
          .foregroundStyle(Palette.text)
      }
    }

    if ticket.runsInVm {
      Fact("VM") {
        if ticket.isChat, ticket.workspace == nil, model.instance == nil {
          VmPicker(selected: ticket.vm) { folder in
            model.setRuntime(.vm, vm: folder)
          }
        } else if let folder = ticket.vmFolder {
          Text(folder.split(separator: "/").last.map(String.init) ?? folder)
            .font(.mono(12))
            .foregroundStyle(Palette.text)
        }
      }
    }
  }

  private func ticketKey(_ key: String) -> some View {
    let url = external?.jira.available

    return Fact("Ticket") {
      HStack(spacing: Space.xs) {
        Button(key) { openTicket(key, url: url) }
          .font(.mono(12))
          .foregroundStyle(Palette.text)
          .disabled(url == nil)
          .help("Open the ticket")

        Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
          .labelStyle(.iconOnly)
          .foregroundStyle(Palette.muted)
          .buttonStyle(HoverRowStyle(radius: 6))
          .hint("Copy ticket key")

        if let url {
          Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
            .labelStyle(.iconOnly)
            .foregroundStyle(Palette.muted)
            .buttonStyle(HoverRowStyle(radius: 6))
            .hint("Copy ticket link")
        }
      }
    }
    .itemActions {
      if let url { Button("Open in Jira", systemImage: "safari") { openURL(url) } }

      Button("Copy key", systemImage: "doc.on.doc") { Clipboard.copy(key) }
    }
  }

  private func openTicket(_ key: String, url: URL?) {
    if model.instance == nil { app.path.append(.jiraIssue(key)) } else if let url { openURL(url) }
  }

  static func inline(_ markdown: String) -> AttributedString {
    (try? AttributedString(
      markdown: markdown, options: .init(interpretedSyntax: .inlineOnlyPreservingWhitespace)))
      ?? AttributedString(markdown)
  }

  private var next: String? {
    guard ticket.status == .running, let index = ticket.stageIndex, ticket.stages.indices.contains(index + 1)
    else { return nil }

    let coming = ticket.stages[index + 1].name

    return ticket.mode == .auto
      ? "\(coming) starts on its own when \(ticket.stageName) finishes."
      : "\(coming) waits for your approval when \(ticket.stageName) finishes."
  }

  @ViewBuilder private var artifacts: some View {
    let artifacts = model.snapshot?.artifacts ?? []
    let claude = model.snapshot?.claudeArtifacts ?? []

    if !artifacts.isEmpty || !claude.isEmpty {
      DetailsSection("Artifacts", symbol: "doc.richtext") {
        ForEach(artifacts) { item in
          Button {
            artifact = item
          } label: {
            DrawerLink(
              symbol: item.kind.symbol, title: item.title,
              detail: [item.kindLabel, item.updated?.ago].compactMap(\.self).joined(separator: " · "))
          }
          .itemActions {
            Button("Open", systemImage: "arrow.up.forward.app") { artifact = item }
            Button("Copy title", systemImage: "doc.on.doc") { Clipboard.copy(item.title) }
          }
        }

        ForEach(claude) { item in
          Button {
            if let url = item.destination { openURL(url) }
          } label: {
            DrawerLink(symbol: "chevron.left.forwardslash.chevron.right", title: item.title, detail: "claude.ai")
          }
          .disabled(item.destination == nil)
          .itemActions {
            if let url = item.destination {
              Button("Open in browser", systemImage: "safari") { openURL(url) }
              Button("Copy link", systemImage: "link") { Clipboard.copy(url) }
            }
          }
        }
      }
    }
  }
}

private struct StageResults: View {
  let ticket: Ticket

  var body: some View {
    DetailsSection("Stage results", symbol: "doc.badge.ellipsis", count: ticket.results.count, open: false) {
      if ticket.results.isEmpty {
        Text("No stage results yet.").foregroundStyle(Palette.muted).drawerRow()
      } else {
        VStack(alignment: .leading, spacing: 0) {
          ForEach(Array(ticket.results.enumerated()), id: \.offset) { index, result in
            StageResultRow(ticket: ticket, result: result, expanded: index == ticket.results.count - 1)
          }
        }
      }
    }
  }
}

private struct StageResultRow: View {
  let ticket: Ticket
  let result: StageResult
  @State private var expanded: Bool
  @State private var full = false

  init(ticket: Ticket, result: StageResult, expanded: Bool) {
    self.ticket = ticket
    self.result = result
    _expanded = State(initialValue: expanded)
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      Button {
        DeskMotion.panel { expanded.toggle() }
      } label: {
        HStack(spacing: Space.sm) {
          Image(systemName: symbol).font(.system(size: 11, weight: .semibold)).foregroundStyle(tint).frame(width: 14)
          Text(title).foregroundStyle(Palette.text)
          Spacer(minLength: 0)
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(expanded ? 90 : 0))
        }
        .contentShape(.rect)
      }
      .accessibilityValue(expanded ? "Expanded" : "Collapsed")

      if expanded {
        VStack(alignment: .leading, spacing: Space.xs) {
          Text(RunDetails.inline(result.summary)).lineLimit(full ? nil : 3).lineSpacing(2)
            .foregroundStyle(Palette.muted).textSelection(.enabled)

          ForEach(result.blockers ?? [], id: \.self) { Text($0).foregroundStyle(Palette.red) }

          HStack(spacing: Space.sm) {
            if let at = ISO8601.date(result.recordedAt) {
              Text(at.formatted(date: .abbreviated, time: .shortened)).foregroundStyle(Palette.dim)
            }

            Button(full ? "Less" : "Full result") { full.toggle() }.foregroundStyle(Palette.accent)
          }
          .font(.system(size: 12))
        }
        .padding(.leading, 14 + Space.sm)
      }
    }
    .padding(.vertical, Space.xs)
    .drawerRow()
  }

  private var title: String {
    [ticket.stageName(result.stage), result.returnedTo.map(ticket.stageName)].compactMap(\.self)
      .joined(separator: " → ")
  }

  private var symbol: String {
    switch result.outcome {
    case "completed": "checkmark"
    case "skipped": "minus"
    case "blocked": "exclamationmark.triangle"
    case "returned": "arrow.uturn.backward"
    default: "circle"
    }
  }

  private var tint: Color {
    switch result.outcome {
    case "completed": Palette.green
    case "blocked": Palette.red
    case "returned": Palette.yellow
    default: Palette.dim
    }
  }
}

private struct SessionSection: View {
  let usage: SessionUsage
  let context: AgentStatus.Context?
  let misses: CacheMisses?

  var body: some View {
    DetailsSection("Session", symbol: "cpu") {
      VStack(alignment: .leading, spacing: Space.md) {
        HStack(spacing: Space.md) {
          if let cost = usage.costLabel { stat("dollarsign.circle", "Cost", cost, note: "At API prices") }

          if usage.costLabel != nil, usage.cacheHitPercent != nil {
            Rectangle().fill(Palette.text.opacity(0.08)).frame(width: 1).padding(.vertical, Space.xxs)
          }

          if let hits = usage.cacheHitPercent {
            stat("bolt", "Cache hits", "\(Int(hits.rounded()))%", note: "Of what was sent")
          }
        }
        .padding(.vertical, Space.xs)

        if let context, let tokens = context.tokens { contextMeter(tokens, window: context.window) }

        VStack(spacing: 0) {
          tokens("arrow.down.to.line", "Input", usage.input)
          tokens("arrow.up.to.line", "Output", usage.output)

          if let reasoning = usage.reasoning { tokens("brain", "Thinking", reasoning) }

          tokens("cylinder", "Cache read", usage.cacheRead)
          tokens("externaldrive", "Cache write", usage.cacheWrite)

          if let misses, usage.cacheRead > 0 {
            row("bolt.slash", "Cache misses", misses.count == 0 ? "0" : "\(misses.count) · \(misses.costLabel)")
              .drawerRow()
              .help("Replies that sent most of the prompt again, and what they cost")
          }

          if usage.models.count > 1 {
            ForEach(usage.models) { model in
              HStack(spacing: Space.xs) {
                ProviderMark(provider: model.provider, size: 13)
                Text(model.modelId).foregroundStyle(Palette.text).lineLimit(1).truncationMode(.middle)
                Spacer(minLength: Space.xs)
                value([UsageLabels.tokens(model.tokens), model.costLabel].compactMap(\.self).joined(separator: " · "))
              }
              .drawerRow()
            }
          }
        }
      }
    }
  }

  private func stat(_ symbol: String, _ label: String, _ amount: String, note: String) -> some View {
    VStack(alignment: .leading, spacing: Space.xxs) {
      Label(label, systemImage: symbol).font(.system(size: 12)).foregroundStyle(Palette.muted)
      Text(amount).font(.mono(15)).foregroundStyle(Palette.text)
      Text(note).font(.system(size: 11)).foregroundStyle(Palette.dim)
    }
    .frame(maxWidth: .infinity, alignment: .leading)
  }

  private func contextMeter(_ tokens: Double, window: Double?) -> some View {
    let percent = context?.percent

    return VStack(alignment: .leading, spacing: Space.xs) {
      row(
        "gauge.with.dots.needle.33percent", "Context",
        [
          UsageLabels.tokens(tokens), window.map { "of \(UsageLabels.tokens($0))" },
          percent.map { "· \(Int($0.rounded()))%" },
        ]
        .compactMap(\.self).joined(separator: " "))

      if let percent {
        SegmentedBar(fraction: percent / 100, tint: RingChip.context(percent)).accessibilityLabel("Context used")
      }
    }
  }

  private func tokens(_ symbol: String, _ label: String, _ count: Double) -> some View {
    row(symbol, label, UsageLabels.tokens(count)).drawerRow()
  }

  private func row(_ symbol: String, _ label: String, _ amount: String) -> some View {
    HStack(spacing: Space.xs) {
      Image(systemName: symbol).font(.system(size: 12)).foregroundStyle(Palette.muted).frame(width: 16)
        .accessibilityHidden(true)
      Text(label).foregroundStyle(Palette.muted)
      Spacer(minLength: Space.xs)
      value(amount)
    }
  }

  private func value(_ text: String) -> some View {
    Text(text).font(.mono(12)).foregroundStyle(Palette.text).lineLimit(1)
  }
}

private struct PlanningCard: View {
  @Environment(AppModel.self) private var app
  let planning: LinkedPlanning

  var body: some View {
    DetailsSection("Todos and events", symbol: "calendar.badge.checkmark") {
      ForEach(planning.todos, id: \.id) { todo in
        Button {
          app.path.append(.todos)
        } label: {
          line("checklist", todo.title, todo.due.map { $0.formatted(Self.time) } ?? "No due date")
        }
      }

      ForEach(planning.events, id: \.id) { event in
        Button {
          app.path.append(.calendar)
        } label: {
          line("calendar", event.title, when(event))
        }
      }
    }
  }

  private static let time = Date.FormatStyle().month(.abbreviated).day().hour().minute()

  private func line(_ symbol: String, _ title: String, _ when: String?) -> some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
      Image(systemName: symbol).foregroundStyle(Palette.muted).frame(width: 16)

      VStack(alignment: .leading, spacing: 3) {
        Text(title).font(.system(size: 13.5)).foregroundStyle(Palette.text).lineLimit(2)

        if let when { Text(when).font(.system(size: 12)).foregroundStyle(Palette.dim) }
      }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.sm)
    .padding(.vertical, Space.sm)
    .rowHighlight()
    .padding(.horizontal, -Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.05)).frame(height: 1) }
    .contentShape(.rect)
  }

  private func when(_ event: PlanningEvent) -> String? {
    guard let starts = event.starts else { return nil }

    return event.allDay
      ? "\(starts.formatted(.dateTime.month(.abbreviated).day())) · All day" : starts.formatted(Self.time)
  }
}

private struct Fact<Value: View>: View {
  let label: String
  @ViewBuilder let value: Value

  init(_ label: String, @ViewBuilder value: () -> Value) {
    self.label = label
    self.value = value()
  }

  var body: some View {
    HStack(spacing: Space.sm) {
      Text(label).foregroundStyle(Palette.muted)
      Spacer(minLength: 0)
      value.lineLimit(1)
    }
    .drawerRow()
    .accessibilityElement(children: .combine)
  }
}

private struct DrawerLink: View {
  let symbol: String
  let title: String
  let detail: String?
  var mono = false
  var mark: BrandMark?

  var body: some View {
    HStack(spacing: Space.sm) {
      Group {
        if let mark {
          mark.image.resizable().scaledToFit().frame(width: 15, height: 15)
        } else {
          Image(systemName: symbol)
        }
      }
      .foregroundStyle(Palette.muted)
      .frame(width: 16)
      Text(title).font(mono ? .mono(12.5) : .system(size: 13.5)).foregroundStyle(Palette.text).lineLimit(1)

      if let detail { Text(detail).font(.system(size: 12)).foregroundStyle(Palette.dim).lineLimit(1) }

      Spacer(minLength: 0)
    }
    .padding(.horizontal, Space.sm)
    .frame(minHeight: 44)
    .rowHighlight()
    .padding(.horizontal, -Space.sm)
    .overlay(alignment: .top) { Rectangle().fill(Palette.text.opacity(0.05)).frame(height: 1) }
  }
}

private struct WorkspacePath: View {
  let path: String

  var body: some View {
    HStack(alignment: .firstTextBaseline, spacing: Space.xs) {
      Image(systemName: "folder").font(.system(size: 12)).foregroundStyle(Palette.muted)
      Text(path).font(.mono(11.5)).foregroundStyle(Palette.muted).fixedSize(horizontal: false, vertical: true)
        .textSelection(.enabled)
    }
    .padding(.vertical, Space.xs)
    .drawerRow()
    .itemActions { Button("Copy worktree path", systemImage: "folder") { Clipboard.copy(path) } }
  }
}
