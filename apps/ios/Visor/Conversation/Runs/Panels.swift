import SwiftUI
import VisorKit

struct ProgressPanel: View {
  let snapshot: ConversationSnapshot
  let close: () -> Void
  let addRun: () -> Void
  @State private var agent: StageAgent?
  @State private var combining: [Run] = []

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
                Image(systemName: "checkmark").foregroundStyle(Palette.teal)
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

          HStack(spacing: 8) {
            if let combinable = snapshot.split?.combinableRuns, !combinable.isEmpty {
              Button("Combine into one stack", systemImage: "square.stack.3d.up") { combining = combinable }
            }
            Button("Add a run", systemImage: "plus", action: addRun)
          }
          .font(.footnote.weight(.semibold))
          .buttonStyle(.glass)
        }

        if let run = snapshot.council?.runs.last {
          CouncilSection(run: run, agents: snapshot.agents ?? []) { agent = $0 }
        }
      }
      .padding(18)
    }
    .frame(maxHeight: 460)
    .fixedSize(horizontal: false, vertical: true)
    .glassEffect(Palette.glass, in: .rect(cornerRadius: 24))
    .sheet(item: $agent) { SubagentSheet(agent: $0) }
    .sheet(isPresented: Binding(get: { !combining.isEmpty }, set: { if !$0 { combining = [] } })) {
      CombineSheet(runs: combining)
    }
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
        Image(systemName: agent.blocked ? "exclamationmark.circle" : "checkmark")
          .foregroundStyle(agent.blocked ? Palette.red : Palette.accent)
      }
    }
    .contentShape(.rect)
  }
}

struct RunRow: View {
  @Environment(AppModel.self) private var app
  let run: Run
  @State private var carrying = false
  @State private var moving = false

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

      Text(run.stateLabel).font(.footnote.weight(.medium)).foregroundStyle(stateColor)

      if run.carryOn != nil {
        Button("Carry on") { carrying = true }.font(.footnote.weight(.semibold)).buttonStyle(.glass)
      }

      Menu {
        if run.instance == nil {
          Button("Open", systemImage: "arrow.up.right.square") { app.path.append(.conversation(run.key)) }
        }

        if run.active, app.group.link?.linked == true {
          Button("Move to another instance", systemImage: "arrow.left.arrow.right") { moving = true }
        }

        if run.active {
          Button("Stop", systemImage: "stop.fill", role: .destructive) { app.stop(run.key) }
        }
      } label: {
        Image(systemName: "ellipsis").frame(width: 32, height: 32)
      }
      .sheet(isPresented: $moving) { MoveRunSheet(run: run) }
      .buttonStyle(.glass)
      .buttonBorderShape(.circle)
    }
    .sheet(isPresented: $carrying) { CarryOnSheet(run: run) }
  }

  private var stateColor: Color {
    switch run.state {
    case .working: Palette.accent
    case .waiting: Palette.yellow
    case .failed, .stopped: Palette.red
    case .handedBack, .moved, .other: Palette.muted
    }
  }
}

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
      .pinnedBar(.bottom, inset: false) {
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
  }
}

struct TicketDetailsView: View {
  @Environment(AppModel.self) private var app
  @Environment(ConversationModel.self) private var model
  @Environment(\.openURL) private var openURL
  let ticket: Ticket
  @State private var external: TicketLinks?
  @State private var linking = false
  @State private var artifact: ArtifactSummary?

  var body: some View {
    List {
      Section {
        VStack(alignment: .leading, spacing: 6) {
          Text(ticket.summary).font(.title.weight(.bold)).foregroundStyle(Palette.text)
          Text(subtitle).font(.mono(14)).foregroundStyle(Palette.muted)

          if external != nil || !sites.isEmpty {
            HStack(spacing: 8) {
              if let url = external?.jira.available {
                open("Jira", BrandMark.jira.image, url, page: ticket.shownKey.map(Route.jiraIssue), tint: Palette.blue)
              }
              if let url = external?.github.available {
                open("GitHub", BrandMark.github.image, url, page: pullPage(url.absoluteString), tint: Palette.purple)
              }
              ForEach(sites) { site in
                if let address = site.address {
                  open(
                    site.name, Image(systemName: "globe"), address, page: .site(site, .phone), tint: Palette.teal)
                }
              }
              if let url = external?.repository.available, url != external?.github.available {
                open("Repository", Image(systemName: "folder"), url, tint: Palette.muted)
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

      let artifacts = model.snapshot?.artifacts ?? []
      let claudeArtifacts = model.snapshot?.claudeArtifacts ?? []

      if !artifacts.isEmpty || !claudeArtifacts.isEmpty {
        Section("Artifacts") {
          ForEach(artifacts) { item in
            Button {
              artifact = item
            } label: {
              linkRow(
                item.kind.symbol, item.title,
                [item.kindLabel, item.updated?.ago].compactMap { $0 }.joined(separator: " · "))
            }
          }

          ForEach(claudeArtifacts) { item in
            Button {
              if let url = item.destination { openURL(url) }
            } label: {
              linkRow("chevron.left.forwardslash.chevron.right", item.title, "claude.ai").externalMark()
            }
            .disabled(item.destination == nil)
          }
        }
        .listRowBackground(Palette.panel)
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
        detail("Runtime", ticket.workspaceRuntime.map { $0 == WorkspaceRuntime.host.rawValue ? "Host" : "Container" })

      }

      Section("Linked") {
        ForEach(ticket.chatTickets, id: \.key) { linked in
          let row = linkRow(
            LinkKind.ticket.symbol, linked.key, linked.summary, mono: true, mark: LinkKind.ticket.mark)

          if inApp {
            NavigationLink(value: Route.jiraIssue(linked.key)) { row }
          } else {
            Button {
              if let url = jiraURL(linked.key) { openURL(url) }
            } label: {
              row.externalMark()
            }
            .disabled(jiraURL(linked.key) == nil)
          }
        }

        ForEach(ticket.pulls, id: \.url) { pull in
          let repository = PullRequestURL.parts(pull.url).map { "\($0.owner)/\($0.name)" }
          let row = linkRow(
            LinkKind.pull.symbol, pull.number.issueReference, repository, mono: true,
            mark: repository == nil ? nil : LinkKind.pull.mark)

          if let page = pullPage(pull.url) {
            NavigationLink(value: page) { row }
          } else {
            Button {
              if let url = URL(string: pull.url) { openURL(url) }
            } label: {
              row.externalMark()
            }
          }
        }

        ForEach(ticket.links ?? [], id: \.target) { link in
          Button {
            if let url = link.url { openURL(url) }
          } label: {
            linkRow(
              link.url != nil ? LinkKind.url.symbol : "shippingbox", link.title ?? link.target,
              link.title == nil ? nil : link.target
            )
            .externalMark()
          }
          .disabled(link.url == nil)
        }

        LinkButton { linking = true }
      }
      .listRowBackground(Palette.panel)

      if let usage = model.snapshot?.usage { SessionUsageSection(usage: usage) }
    }
    .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
    .sheet(item: $artifact) { ArtifactViewer(id: $0.id).environment(model) }
    .task {
      external = try? await model.client?.links(of: ticket.key)
    }
    .task { if inApp { await app.sites.load(app.client) } }
    .listScreen()
    .navigationBarTitleDisplayMode(.inline)
  }

  private var subtitle: String {
    [
      ticket.shownKey, ticket.isChat ? nil : ticket.mode.rawValue.capitalized,
      ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent },
    ]
    .compactMap { $0 }.joined(separator: " · ")
  }

  // Jira and GitHub pages open on this phone's Visor, so another instance's chat links out instead.
  private var inApp: Bool { model.instance == nil }

  private var sites: [Site] { inApp ? app.sites.running(for: ticket.key) : [] }

  private func pullPage(_ url: String) -> Route? {
    guard inApp, let parts = PullRequestURL.parts(url) else { return nil }

    return .pull("\(parts.owner)/\(parts.name)", parts.number)
  }

  private func jiraURL(_ key: String) -> URL? { external?.linkedJira?[key]?.available }

  private func open(_ title: String, _ icon: Image, _ url: URL, page: Route? = nil, tint: Color) -> some View {
    Button {
      if inApp, let page { app.path.append(page) } else { openURL(url) }
    } label: {
      HStack(spacing: 6) {
        icon
        Text(title)
      }
      .font(.subheadline.weight(.semibold))
      .foregroundStyle(tint)
    }
    .buttonStyle(.glass)
    .tint(tint)
  }

  private func linkRow(
    _ symbol: String, _ title: String, _ detail: String?, mono: Bool = false, mark: BrandMark? = nil
  ) -> some View {
    HStack(spacing: 12) {
      RowIcon(symbol: symbol, mark: mark)

      VStack(alignment: .leading, spacing: 1) {
        Text(title).font(mono ? .mono(14) : .body).foregroundStyle(Palette.text).lineLimit(1)
        if let detail { Text(detail).font(.caption).foregroundStyle(Palette.dim).lineLimit(1) }
      }

      Spacer()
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
  @State private var showsReason = false

  var body: some View {
    let result = ticket.results.last { $0.stage == stage.id }
    let current = stage.id == ticket.stage

    HStack(spacing: 12) {
      Group {
        if result?.completed == true && !current {
          Image(systemName: "checkmark").foregroundStyle(Palette.accent)
        } else if current && ticket.status == .approval {
          Image(systemName: "pause.circle").foregroundStyle(Palette.yellow)
        } else if current && ticket.status == .running {
          ProgressView().controlSize(.small).tint(Palette.accent)
        } else if result?.skipped == true {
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
      } else if let result, result.skipped, !current {
        Button("Skipped") { showsReason = true }
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.dim)
          .accessibilityHint("Shows why \(stage.name) was skipped")
          .popover(isPresented: $showsReason) {
            Text(result.summary).font(.subheadline).padding(16).presentationCompactAdaptation(.popover)
          }
      } else if let result, result.completed, let at = ISO8601.date(result.recordedAt) {
        Text(at.formatted(date: .omitted, time: .shortened)).font(.mono(13)).foregroundStyle(Palette.dim)
      }
    }
  }
}

struct SideChatSheet: View {
  @Environment(ConversationModel.self) private var parentModel
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let question: String
  let parent: Ticket?
  @State private var key: String?
  @State private var failed: String?

  var body: some View {
    NavigationStack {
      Group {
        if let key {
          ConversationView(key: key, instance: parentModel.instance)
        } else if let failed {
          ContentUnavailableView(
            "Couldn't start the side chat", systemImage: "exclamationmark.triangle", description: Text(failed))
        } else {
          MascotLoading(caption: "Starting the side chat")
        }
      }
      .screenBackground()
    }
    .presentationDetents([.medium, .large])
    // The mascot opens over the app's screens, under any sheet, and its composer here can open it.
    .onChange(of: app.mascot != nil) { _, open in if open { dismiss() } }
    .task {
      guard key == nil else { return }

      // It starts on the Visor its conversation is on, which reads that conversation as its background.
      do {
        guard let client = parentModel.client else { throw NotSignedIn() }

        key = try await client.startChat(NewChat(content: question, folder: parent?.repository, sideOf: parent?.key))
          .key
      } catch {
        failed = error.localizedDescription
      }
    }
  }
}

extension View {
  fileprivate func externalMark() -> some View {
    HStack {
      self
      Image(systemName: "arrow.up.right").font(.caption.weight(.semibold)).foregroundStyle(Palette.dim)
    }
  }
}
