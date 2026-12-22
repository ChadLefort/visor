import SwiftUI
import VisorKit

struct ProgressPanel: View {
  let snapshot: ConversationSnapshot
  let close: () -> Void
  let addRun: () -> Void

  var body: some View {
    #if os(macOS)
      MacProgressPanel(snapshot: snapshot, close: close, addRun: addRun)
    #else
      let todos = snapshot.todos ?? []

      ScrollView {
        VStack(alignment: .leading, spacing: 14) {
          HStack {
            Label("Checklist", systemImage: "checklist").font(.subheadline.weight(.semibold)).foregroundStyle(
              Palette.muted)
            Text("\(todos.filter(\.done).count)/\(todos.count)").font(.caption.weight(.semibold)).padding(
              .horizontal, 7
            )
            .padding(.vertical, 2)
            .background(Palette.panelLight, in: .capsule)
            Spacer()
            Button("Close", systemImage: "chevron.up", action: close).labelStyle(.iconOnly).foregroundStyle(
              Palette.muted)
          }

          ProgressSections(snapshot: snapshot, addRun: addRun)
        }
        .padding(18)
      }
      .frame(maxHeight: 460)
      .fixedSize(horizontal: false, vertical: true)
      .controlGlass(in: .rect(cornerRadius: 24), interactive: false)
    #endif
  }
}

extension View {
  func rowMenu(_ label: String) -> some View {
    #if os(macOS)
      menuStyle(.button).buttonStyle(QuietButtonStyle()).menuIndicator(.hidden).fixedSize()
        .accessibilityLabel(label).hint(label)
    #else
      glassButton().buttonBorderShape(.circle).hint(label)
    #endif
  }

  func combinesRuns(_ runs: Binding<[Run]>) -> some View {
    sheet(isPresented: Binding(get: { !runs.wrappedValue.isEmpty }, set: { if !$0 { runs.wrappedValue = [] } })) {
      CombineSheet(runs: runs.wrappedValue)
    }
  }
}

struct TodoAgent: View {
  let agent: StageAgent

  var body: some View {
    HStack(spacing: 6) {
      SubagentIcon(icon: agent.icon, role: agent.role, color: agent.color, size: 13)
      Text(agent.name).font(.footnote.weight(.semibold)).lineLimit(1)
    }
    .foregroundStyle(Palette.named(agent.tone))
  }
}

struct AgentRow: View {
  let agent: StageAgent

  var body: some View {
    HStack(spacing: 12) {
      SubagentBadge(agent: agent)

      VStack(alignment: .leading, spacing: 2) {
        Text(agent.name)
          .font(.body.weight(.semibold))
          .foregroundStyle(Palette.named(agent.tone))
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
        LoadingRing(size: .small, tint: Palette.named(agent.tone))
      } else {
        Image(systemName: agent.blocked ? "exclamationmark.circle" : "checkmark")
          .foregroundStyle(agent.blocked ? Palette.red : Palette.accent)
      }
    }
    .contentShape(.rect)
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
  #if !os(macOS)
    @State private var pickingVm = false
    @State private var inspectingVm = false
  #endif

  var body: some View {
    List {
      Section {
        VStack(alignment: .leading, spacing: 6) {
          Text(ticket.summary).font(.title.weight(.bold)).foregroundStyle(Palette.text)
          Text(subtitle).font(.mono(14)).foregroundStyle(Palette.muted)

          TicketPlaces(pages: pages)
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
          .segmentedTabs(ticket.mode)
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
              LinkRowLabel(
                item.kind.symbol, item.title,
                [item.kindLabel, item.updated?.ago].compactMap { $0 }.joined(separator: " · "))
            }
          }

          ForEach(claudeArtifacts) { item in
            Button {
              if let url = item.destination { openURL(url) }
            } label: {
              LinkRowLabel("chevron.left.forwardslash.chevron.right", item.title, "claude.ai").externalMark()
            }
            .disabled(item.destination == nil)
          }
        }
        .listRowBackground(Palette.panel)
      }

      Section("Ticket details") {
        if !ticket.description.isEmpty {
          MarkdownText(text: ticket.description).listRowBackground(Palette.panel)
        }

        if let key = ticket.shownKey {
          LabeledContent("Ticket") {
            HStack(spacing: 14) {
              Text(key).font(.mono(14)).foregroundStyle(Palette.text)
              Button("Copy", systemImage: "doc.on.doc") { Clipboard.copy(key) }
                .labelStyle(.iconOnly).foregroundStyle(Palette.accent)
            }
          }
          .listRowBackground(Palette.panel)
        }

        detail("Project", ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent })
        detail("Branch", ticket.branch, mono: true, color: Palette.cyan)
        runtimeRows

      }

      Section("Linked") {
        ForEach(pages.linked) { item in
          if let page = item.page {
            NavigationLink(value: page) { LinkRowLabel(item) }
          } else {
            Button {
              if let url = item.url { openURL(url) }
            } label: {
              LinkRowLabel(item).externalMark()
            }
            .disabled(item.url == nil)
          }
        }

        LinkButton { linking = true }
      }
      .listRowBackground(Palette.panel)

      if let usage = model.snapshot?.usage { SessionUsageSection(usage: usage) }
    }
    .sheet(isPresented: $linking) { ChatLinkPicker().environment(model) }
    .sheet(item: $artifact) { ArtifactViewer(id: $0.id).environment(model) }
    #if !os(macOS)
      .sheet(isPresented: $pickingVm) {
        PhoneVmPickerSheet(selected: ticket.vm) { folder in
          model.setRuntime(.vm, vm: folder)
        }
      }
      .sheet(isPresented: $inspectingVm) {
        if let vmFolder = ticket.vmFolder {
          PhoneVmSheet(folder: vmFolder)
        }
      }
    #endif
    .task {
      if let client = model.client {
        external = try? await app.queries(for: client).fetch(ChatsService.links(of: ticket.key))
      }
    }
    .task { if inApp { await app.sites.load(app.queries) } }
    .listScreen()
    .inlineBarTitle()
  }

  private var subtitle: String {
    [
      ticket.shownKey, ticket.isChat ? nil : ticket.mode.rawValue.capitalized,
      ticket.repository.map { URL(fileURLWithPath: $0).lastPathComponent },
    ]
    .compactMap { $0 }.joined(separator: " · ")
  }

  private var inApp: Bool { model.instance == nil }

  private var pages: TicketPages { TicketPages(ticket: ticket, external: external, inApp: inApp) }

  @ViewBuilder
  private var runtimeRows: some View {
    #if os(macOS)
      detail("Runtime", ticket.workspaceRuntime.map(WorkspaceRuntime.label))
    #else
      let editable = ticket.isChat && ticket.workspace == nil && model.instance == nil

      if editable {
        Picker(
          "Runtime",
          selection: Binding(
            get: { WorkspaceRuntime(rawValue: ticket.workspaceRuntime ?? "") ?? .host },
            set: { model.setRuntime($0) }
          )
        ) {
          ForEach(WorkspaceRuntime.allCases, id: \.self) { choice in
            Text(WorkspaceRuntime.label(choice.rawValue)).tag(choice)
          }
        }
        .listRowBackground(Palette.panel)
      } else {
        detail("Runtime", ticket.workspaceRuntime.map(WorkspaceRuntime.label))
      }

      if ticket.runsInVm {
        if editable {
          Button {
            pickingVm = true
          } label: {
            LabeledContent {
              HStack(spacing: 6) {
                Text(vmLabel).font(ticket.vm == nil ? .body : .mono(14)).foregroundStyle(Palette.muted)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
              }
            } label: {
              Text("VM").foregroundStyle(Palette.text)
            }
          }
          .listRowBackground(Palette.panel)
        }

        if let folder = ticket.vmFolder, !editable || ticket.vm != nil {
          Button {
            inspectingVm = true
          } label: {
            LabeledContent {
              HStack(spacing: 6) {
                Text(folder.split(separator: "/").last.map(String.init) ?? folder)
                  .font(.mono(14))
                  .foregroundStyle(Palette.accent)
                Image(systemName: "chevron.right").font(.footnote.weight(.semibold)).foregroundStyle(Palette.dim)
              }
            } label: {
              Text(editable ? "VM controls" : "VM").foregroundStyle(Palette.text)
            }
          }
          .listRowBackground(Palette.panel)
        }
      }
    #endif
  }

  #if !os(macOS)
    private var vmLabel: String {
      guard let selected = ticket.vm else { return "Its own VM" }

      return app.queries[VmsService.list].value?.first { $0.folder == selected }?.folderName
        ?? selected.split(separator: "/").last.map(String.init)
        ?? selected
    }
  #endif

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
          LoadingRing(size: .small)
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
        Button("Approve", action: approve).fontWeight(.semibold).glassButton(prominent: true)
      } else if let result, result.skipped, !current {
        Button("Skipped") { showsReason = true }
          .font(.footnote.weight(.medium))
          .foregroundStyle(Palette.dim)
          .accessibilityHint("Shows why \(stage.name) was skipped")
          #if os(macOS)
            .anchoredPopover(isPresented: $showsReason) {
              Text(result.summary).font(.subheadline).padding(16).presentationCompactAdaptation(.popover)
            }
          #else
            .popover(isPresented: $showsReason) {
              Text(result.summary).font(.subheadline).padding(16).presentationCompactAdaptation(.popover)
            }
          #endif
      } else if let result, result.completed, let at = ISO8601.date(result.recordedAt) {
        Text(at.formatted(date: .omitted, time: .shortened)).font(.mono(13)).foregroundStyle(Palette.dim)
      }
    }
  }
}
