import SwiftUI
import VisorKit

/// The checklist, the subagents and the runs, dropping from under the title.
struct ProgressPanel: View {
  @Environment(ConversationModel.self) private var model
  let snapshot: ConversationSnapshot
  let close: () -> Void
  @State private var agent: StageAgent?

  var body: some View {
    let todos = snapshot.todos ?? []
    let agents = (snapshot.agents ?? []).filter { $0.council == nil }
    let runs = snapshot.split?.runs ?? []

    ScrollView {
      VStack(alignment: .leading, spacing: 14) {
        HStack {
          Label("Checklist", systemImage: "checklist").font(.subheadline.weight(.semibold)).foregroundStyle(
            Palette.muted)
          Text("\(todos.filter(\.done).count)/\(todos.count)").font(.caption.weight(.semibold)).padding(.horizontal, 7)
            .padding(.vertical, 2)
            .background(Palette.panelLight, in: .capsule)
          Spacer()
          Button("Close", systemImage: "chevron.up", action: close).labelStyle(.iconOnly).foregroundStyle(Palette.muted)
        }

        if todos.isEmpty {
          Text("No checklist yet. Add one with /todo.").font(.subheadline).foregroundStyle(Palette.dim)
        }

        ForEach(todos) { todo in
          HStack(alignment: .top, spacing: 12) {
            Group {
              if todo.done {
                Image(systemName: "checkmark").foregroundStyle(Palette.green)
              } else if todo.working {
                ProgressView().controlSize(.small).tint(Palette.accent)
              } else {
                Image(systemName: "square").foregroundStyle(Palette.dim)
              }
            }
            .frame(width: 22)

            Text(todo.subject)
              .strikethrough(todo.done)
              .foregroundStyle(todo.done ? Palette.dim : Palette.text)
          }
        }

        if !agents.isEmpty {
          Divider().overlay(Palette.borderSubtle)
          Label("Agents  \(agents.count)", systemImage: "person.2").font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.muted)

          ForEach(agents) { item in
            Button {
              agent = item
            } label: {
              AgentRow(agent: item)
            }.buttonStyle(.plain)
          }
        }

        if !runs.isEmpty {
          Divider().overlay(Palette.borderSubtle)
          Label("Runs  \(runs.count)", systemImage: "arrow.triangle.branch").font(.subheadline.weight(.semibold))
            .foregroundStyle(Palette.muted)

          ForEach(runs) { run in RunRow(run: run) }
        }
      }
      .padding(18)
    }
    .frame(maxHeight: 460)
    .fixedSize(horizontal: false, vertical: true)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 24))
    .sheet(item: $agent) { SubagentSheet(agent: $0) }
  }
}

struct AgentRow: View {
  let agent: StageAgent

  var body: some View {
    HStack(spacing: 12) {
      Image(
        systemName: agent.role == "reviewer" ? "magnifyingglass" : agent.role == "implementer" ? "hammer" : "safari"
      )
      .foregroundStyle(Palette.yellow)
      .frame(width: 34, height: 34)
      .background(Palette.panelLight, in: .circle)

      VStack(alignment: .leading, spacing: 2) {
        Text(agent.name).font(.body.weight(.semibold)).foregroundStyle(Palette.text)
        Text(
          [
            agent.background == true ? "Background" : nil,
            agent.running ? agent.assignment : agent.summary ?? "Reported",
          ].compactMap { $0 }.joined(separator: " · ")
        )
        .font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Spacer(minLength: 0)

      if agent.running {
        ProgressView().controlSize(.small).tint(Palette.accent)
      } else {
        Image(systemName: agent.status == "blocked" ? "exclamationmark.circle" : "checkmark")
          .foregroundStyle(agent.status == "blocked" ? Palette.red : Palette.green)
      }
    }
    .contentShape(.rect)
  }
}

/// A run this conversation's split started: read-only here, with Open and Stop.
struct RunRow: View {
  @Environment(AppModel.self) private var app
  let run: Run

  var body: some View {
    HStack(spacing: 10) {
      VStack(alignment: .leading, spacing: 2) {
        Text(run.title).font(.body).foregroundStyle(Palette.text).lineLimit(1)
        Text(
          [run.stage, run.stopsAfter.map { "stops after \($0.capitalized)" }, run.instance.map { "on \($0.name)" }]
            .compactMap { $0 }.joined(separator: " · ")
        )
        .font(.footnote).foregroundStyle(Palette.muted).lineLimit(1)
      }

      Spacer(minLength: 0)

      Text(stateText).font(.footnote.weight(.medium)).foregroundStyle(stateColor)

      Menu {
        if run.instance == nil {
          Button("Open", systemImage: "arrow.up.right.square") { app.path.append(.conversation(run.key)) }
        }

        if run.state == "working" || run.state == "waiting" {
          Button("Stop", systemImage: "stop.fill", role: .destructive) { app.stop(run.key) }
        }
      } label: {
        Image(systemName: "ellipsis").frame(width: 32, height: 32)
      }
      .buttonStyle(.glass)
      .buttonBorderShape(.circle)
    }
  }

  private var stateText: String {
    switch run.state {
    case "working": "Working"
    case "waiting": run.waiting.map { $0 == "question" ? "Asks a question" : $0.capitalized } ?? "Waiting"
    case "handed-back": "Handed back"
    default: run.state.capitalized
    }
  }

  private var stateColor: Color {
    switch run.state {
    case "working": Palette.accent
    case "waiting": Palette.yellow
    case "failed", "stopped": Palette.red
    default: Palette.muted
    }
  }
}

/// A subagent at work: what Visor asked of it and where it is.
struct SubagentSheet: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.dismiss) private var dismiss
  let agent: StageAgent
  @State private var reply = ""

  var body: some View {
    NavigationStack {
      ScrollView {
        VStack(alignment: .leading, spacing: 16) {
          VStack(alignment: .leading, spacing: 6) {
            Text("Assignment from Visor").font(.footnote.weight(.semibold)).foregroundStyle(Palette.muted)
            MarkdownText(text: agent.assignment)
          }
          .padding(14)
          .frame(maxWidth: .infinity, alignment: .leading)
          .background(Palette.panelDark, in: .rect(cornerRadius: 14))

          if let summary = agent.summary {
            AssistantMessage(text: summary)
          } else if agent.running {
            Label("Working", systemImage: "circle.fill").labelStyle(WorkingLabel()).foregroundStyle(Palette.muted)
          }

          Text("\(agent.name) reports to the conversation, not to you.")
            .font(.footnote).foregroundStyle(Palette.dim).frame(maxWidth: .infinity)
        }
        .padding(20)
      }
      .safeAreaInset(edge: .bottom) {
        if agent.running {
          HStack {
            TextField("Message \(agent.name)", text: $reply)
              .padding(.horizontal, 16).padding(.vertical, 12)
              .glassEffect(Palette.glass.interactive(), in: .capsule)
            Button("Send", systemImage: "arrow.up") {
              model.messageAgent(agent.id, reply)
              reply = ""
            }
            .labelStyle(.iconOnly)
            .buttonStyle(.glassProminent)
            .foregroundStyle(Palette.onAccent)
            .buttonBorderShape(.circle)
            .disabled(reply.trimmingCharacters(in: .whitespaces).isEmpty)
          }
          .padding(.horizontal, 16)
        }
      }
      .navigationTitle(agent.name)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        ToolbarItem(placement: .principal) {
          VStack(spacing: 1) {
            Text(agent.name).font(.headline)
            Text(
              [agent.background == true ? "Background" : "Foreground", agent.model, agent.thinking].compactMap { $0 }
                .joined(separator: " · ")
            )
            .font(.caption2).foregroundStyle(Palette.muted)
          }
        }
      }
    }
    .presentationDetents([.large])
    .presentationBackground(Palette.panel)
  }
}

/// The ticket: its stages with Approve, what it's about, and where it works, as a page of its own.
struct TicketDetailsView: View {
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  @State private var external: TicketLinks?

  var body: some View {
    List {
      Section {
        VStack(alignment: .leading, spacing: 6) {
          Text(ticket.summary).font(.title.weight(.bold)).foregroundStyle(Palette.text)
          Text(subtitle).font(.mono(14)).foregroundStyle(Palette.muted)

          // Where the work lives outside Visor, one tap away.
          if let external {
            HStack(spacing: 8) {
              if let url = external.jira.available { open("Jira", "square.stack.3d.up", url, tint: Palette.blue) }
              if let url = external.github.available {
                open("GitHub", "arrow.triangle.pull", url, tint: Palette.purple)
              }
              if let url = external.repository.available, url != external.github.available {
                open("Repository", "folder", url, tint: Palette.muted)
              }
            }
            .padding(.top, 8)
          }
        }
        .listRowBackground(Color.clear)
        .listRowInsets(EdgeInsets(top: 0, leading: 4, bottom: 4, trailing: 4))
      }

      if !ticket.stages.isEmpty {
        Section {
          ForEach(Array(ticket.stages.enumerated()), id: \.element.id) { index, stage in
            StageRow(index: index, stage: stage, ticket: ticket) { model.approve() }
              .listRowBackground(stage.id == ticket.stage ? Palette.panelLight : Palette.panel)
          }
        } footer: {
          Picker("Mode", selection: Binding(get: { ticket.mode }, set: { model.setMode($0) })) {
            Text("Manual").tag(WorkflowMode.manual)
            Text("Auto").tag(WorkflowMode.auto)
          }
          .pickerStyle(.segmented)
          .padding(.top, 10)
        }
      }

      Section("Ticket details") {
        if !ticket.description.isEmpty {
          MarkdownText(text: ADF.description(ticket.description)).listRowBackground(Palette.panel)
        }

        if let key = ticket.shownKey {
          LabeledContent("Ticket") {
            HStack(spacing: 14) {
              Text(key).font(.mono(14)).foregroundStyle(Palette.text)
              Button("Copy", systemImage: "doc.on.doc") { UIPasteboard.general.string = key }
                .labelStyle(.iconOnly).foregroundStyle(Palette.accent)
            }
          }
          .listRowBackground(Palette.panel)
        }

        detail("Project", ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent })
        detail("Branch", ticket.branch, mono: true, color: Palette.cyan)
        detail("Runtime", ticket.workspaceRuntime.map { $0 == "host" ? "Host" : "Container" })

      }

      if !linkedTickets.isEmpty || !pulls.isEmpty || !(ticket.links ?? []).isEmpty {
        Section("Linked") {
          ForEach(linkedTickets, id: \.key) { linked in
            Button {
              if let url = jiraURL(linked.key) { openURL(url) }
            } label: {
              linkRow("square.stack.3d.up", Palette.blue, linked.key, linked.summary, mono: true)
            }
            .disabled(jiraURL(linked.key) == nil)
          }

          ForEach(pulls, id: \.url) { pull in
            Button {
              if let url = URL(string: pull.url) { openURL(url) }
            } label: {
              linkRow("arrow.triangle.pull", Palette.purple, "#\(pull.number)", Self.repo(pull.url), mono: true)
            }
          }

          ForEach(ticket.links ?? [], id: \.target) { link in
            Button {
              if link.kind == "url", let url = URL(string: link.target) { openURL(url) }
            } label: {
              linkRow(
                link.kind == "url" ? "link" : "shippingbox", Palette.cyan, link.title ?? link.target,
                link.title == nil ? nil : link.target)
            }
            .disabled(link.kind != "url")
          }
        }
        .listRowBackground(Palette.panel)
      }
    }
    .task { external = try? await model.client?.get(AppModel.path(ticket.key, "links"), as: TicketLinks.self) }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationBarTitleDisplayMode(.inline)
    .toolbar(.hidden, for: .tabBar)
  }

  private var subtitle: String {
    [
      ticket.shownKey, ticket.isChat ? nil : ticket.mode.rawValue.capitalized,
      ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent },
    ]
    .compactMap { $0 }.joined(separator: " · ")
  }

  private var linkedTickets: [LinkedTicket] {
    var seen = Set<String>()

    return ([ticket.linkedTicket].compactMap { $0 } + (ticket.linkedTickets ?? [])).filter {
      seen.insert($0.key).inserted
    }
  }

  private var pulls: [PullRequest] { ticket.pullRequests ?? [ticket.pullRequest].compactMap { $0 } }

  // A linked ticket's page on the same Jira site as this ticket's.
  private func jiraURL(_ key: String) -> URL? {
    guard let site = external?.jira.available, let range = site.absoluteString.range(of: "/browse/") else { return nil }

    return URL(string: site.absoluteString[..<range.upperBound] + key)
  }

  static func repo(_ url: String) -> String? {
    let parts = URL(string: url)?.pathComponents ?? []

    return parts.count >= 3 ? "\(parts[1])/\(parts[2])" : nil
  }

  private func open(_ title: String, _ symbol: String, _ url: URL, tint: Color) -> some View {
    Button {
      openURL(url)
    } label: {
      Label(title, systemImage: symbol).font(.subheadline.weight(.semibold))
    }
    .buttonStyle(.glass)
    .tint(tint)
  }

  private func linkRow(
    _ symbol: String, _ tint: Color, _ title: String, _ detail: String?, mono: Bool = false
  ) -> some View {
    HStack(spacing: 12) {
      TintedIcon(symbol: symbol, tint: tint)

      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(mono ? .mono(14) : .body).foregroundStyle(Palette.text).lineLimit(1)
        if let detail { Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(1) }
      }

      Spacer()
      Image(systemName: "arrow.up.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
    }
  }

  @ViewBuilder
  private func detail(_ label: String, _ value: String?, mono: Bool = false, color: Color = Palette.text) -> some View {
    if let value {
      LabeledContent(label) {
        Text(value).font(mono ? .mono(14) : .body).foregroundStyle(color).textSelection(.enabled)
      }
      .listRowBackground(Palette.panel)
    }
  }
}

struct StageRow: View {
  let index: Int
  let stage: TicketStage
  let ticket: Ticket
  let approve: () -> Void

  var body: some View {
    let result = ticket.results.last { $0.stage == stage.id }
    let current = stage.id == ticket.stage

    HStack(spacing: 12) {
      Group {
        if result?.outcome == "completed" && !current {
          Image(systemName: "checkmark").foregroundStyle(Palette.accent)
        } else if current && ticket.status == .approval {
          Image(systemName: "pause.circle").foregroundStyle(Palette.yellow)
        } else if current && ticket.status == .running {
          ProgressView().controlSize(.small).tint(Palette.accent)
        } else if result?.outcome == "skipped" {
          Image(systemName: "forward").foregroundStyle(Palette.dim)
        } else {
          Text("\(index + 1)").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
        }
      }
      .frame(width: 26, height: 26)
      .background(Palette.panelDark, in: .circle)

      Text(stage.name)
        .font(current ? .body.weight(.semibold) : .body)
        .foregroundStyle(result != nil || current ? Palette.text : Palette.dim)

      Spacer()

      if current && ticket.status == .approval {
        Button("Approve", action: approve).fontWeight(.semibold).buttonStyle(.glassProminent)
      } else if let result, result.outcome == "completed", let at = ISO8601.date(result.recordedAt) {
        Text(at.formatted(date: .omitted, time: .shortened)).font(.mono(13)).foregroundStyle(Palette.dim)
      }
    }
  }
}

/// `/btw`: a side question in its own chat, with this conversation as background.
struct SideChatSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var parentModel
  let question: String
  let parent: Ticket?
  @State private var key: String?
  @State private var failed: String?

  var body: some View {
    NavigationStack {
      Group {
        if let key {
          ConversationView(key: key)
        } else if let failed {
          ContentUnavailableView(
            "Couldn't start the side chat", systemImage: "exclamationmark.triangle", description: Text(failed))
        } else {
          ProgressView()
        }
      }
      .background(Palette.bg)
    }
    .presentationDetents([.medium, .large])
    .task {
      guard key == nil else { return }

      do {
        key = try await app.newChat(
          NewChat(
            content: question, folder: parent?.repository,
            context: parent.map { SideChatContext.make($0, messages: parentModel.snapshot?.messages ?? []) }))
      } catch {
        failed = error.localizedDescription
      }
    }
  }
}

/// The background a side chat starts with, as the web app's `/btw` writes it.
enum SideChatContext {
  static func make(_ ticket: Ticket, messages: [Message]) -> String {
    let recent =
      messages
      .filter {
        ($0.role == .user || $0.role == .assistant) && $0.source != "workflow"
          && !$0.text.trimmingCharacters(in: .whitespaces).isEmpty
      }
      .suffix(12)
      .map { message -> String in
        let said = message.text.trimmingCharacters(in: .whitespacesAndNewlines)

        return "\(message.role == .user ? "Owner" : "Visor"): \(said.count > 2000 ? said.prefix(2000) + "…" : said)"
      }

    var lines: [String] = []
    var length = 0

    for line in recent.reversed() {
      if length + line.count > 12_000 { break }

      lines.insert(line, at: 0)
      length += line.count
    }

    let path = ticket.isChat ? "/chat/\(ticket.key)" : "/development/\(ticket.key)"

    return [
      "The owner asked this in passing from the conversation \"\(ticket.summary)\" (\(ticket.key), \(path)). That conversation keeps going on its own and doesn't see this chat, so answer here.",
      (ticket.workspace ?? ticket.repository).map { "It works in \($0)." } ?? "",
      lines.isEmpty ? "" : "Its latest messages, oldest first:\n\n" + lines.joined(separator: "\n\n"),
    ].filter { !$0.isEmpty }.joined(separator: "\n\n")
  }
}
