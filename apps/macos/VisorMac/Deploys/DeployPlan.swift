import SwiftUI
import VisorKit

struct PlanCard: View {
  @Environment(AppModel.self) private var app
  let desk: DeployDesk
  let options: DeployOptions
  let send: (DeployDesk.Planned) -> Void
  @State private var confirming: DeployDesk.Planned?

  private var finished: Bool { desk.sending != nil && !desk.running }

  var body: some View {
    BoardCard(symbol: "paperplane", title: "Plan", note: note) {
      if !finished {
        Button(desk.running ? "Starting workflows…" : "Deploy", systemImage: "paperplane") {
          confirming = desk.current(options)
        }
        .buttonStyle(BoardButtonStyle(prominent: true))
        .disabled(!desk.ready(options) || desk.running)
        .help(desk.ready(options) ? "Start these workflows" : "Choose where it goes, a tag and its apps first")
        .anchoredPopover(item: $confirming, arrowEdge: .bottom) { planned in
          DeployConfirm(repo: options.repo, planned: planned) {
            confirming = nil
            send(planned)
          } cancel: {
            confirming = nil
          }
        }
      }
    } content: {
      VStack(alignment: .leading, spacing: Space.md) {
        content
      }
      .padding(.horizontal, PageCard.side)
      .padding(.top, Space.sm)
      .padding(.bottom, Space.md)
      .frame(maxWidth: .infinity, alignment: .leading)
    }
  }

  private var note: String? {
    if desk.planning(options) { return "Planning…" }

    return desk.shownPlan.map { plural($0.dispatches.count, "workflow") }
  }

  @ViewBuilder
  private var content: some View {
    if let problem = desk.planProblem(options) {
      Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red)
    } else if let plan = desk.shownPlan, desk.sending != nil || desk.complete(options) {
      warnings(plan)
      environments(plan).opacity(desk.planning(options) ? 0.5 : 1)
    } else if !desk.complete(options) {
      Text(
        "Choose where it goes, a tag and its apps, and the workflows Visor would start show here, one column for each environment."
      )
      .deployNote()
    }

    if finished, let sending = desk.sending { summary(sending) }
  }

  @ViewBuilder
  private func warnings(_ plan: DeployPlan) -> some View {
    let sent = desk.sending != nil

    if plan.production {
      Label(sent ? "This went to production." : "This goes to production.", systemImage: "exclamationmark.circle")
        .foregroundStyle(sent ? Palette.muted : Palette.red)
    }

    if plan.migrations {
      Label(
        sent ? "Database migrations ran up first." : "Database migrations run up first.",
        systemImage: "cylinder.split.1x2"
      )
      .foregroundStyle(Palette.muted)
    }
  }

  private func environments(_ plan: DeployPlan) -> some View {
    let groups = Self.byEnvironment(plan.dispatches)

    return HStack(alignment: .top, spacing: Space.md) {
      ForEach(groups, id: \.env) { group in
        VStack(alignment: .leading, spacing: Space.xs) {
          HStack(spacing: Space.xs) {
            EnvBadge(env: group.env, production: options.isProduction(group.env))
            Text("\(group.items.count)").font(.system(size: 12).monospacedDigit()).foregroundStyle(Palette.dim)
          }

          VStack(alignment: .leading, spacing: Space.xs) {
            ForEach(group.items, id: \.index) { item in
              DispatchLine(
                dispatch: item.dispatch, result: desk.sending?.results.first { $0.index == item.index },
                waiting: desk.running, options: options)
            }
          }
        }
        .frame(maxWidth: .infinity, alignment: .leading)
      }
    }
  }

  private func summary(_ sending: DeployDesk.Sending) -> some View {
    VStack(alignment: .leading, spacing: Space.xs) {
      if let error = sending.error { Text(error).foregroundStyle(Palette.red) }

      if let done = sending.done {
        Text(
          "\(plural(done.dispatched, "workflow")) started\(done.failed > 0 ? ", \(done.failed) failed" : "").\(done.stopped ? " The rest didn’t start." : "")"
        )
        .foregroundStyle(Palette.text)
      }

      Button("Plan another deploy", systemImage: "plus") { desk.planAnother(app.queries) }
        .buttonStyle(.plain)
        .foregroundStyle(Palette.accent)
    }
    .font(.system(size: 13))
    .padding(.top, Space.xs)
    .accessibilityElement(children: .contain)
  }

  private static func byEnvironment(
    _ dispatches: [DeployDispatch]
  ) -> [(
    env: String, items: [(index: Int, dispatch: DeployDispatch)]
  )] {
    var order: [String] = []
    var groups: [String: [(index: Int, dispatch: DeployDispatch)]] = [:]

    for (index, dispatch) in dispatches.enumerated() {
      if groups[dispatch.env] == nil { order.append(dispatch.env) }

      groups[dispatch.env, default: []].append((index, dispatch))
    }

    return order.map { ($0, groups[$0] ?? []) }
  }
}

private struct DispatchLine: View {
  let dispatch: DeployDispatch
  let result: DeployResult?
  let waiting: Bool
  let options: DeployOptions

  var body: some View {
    let repository = deployRunRepository(result?.url, fallback: options.repo)

    VStack(alignment: .leading, spacing: Space.xxs) {
      HStack(spacing: Space.xs) {
        if let runId = result?.runId {
          RunMark(repository: repository, runId: runId)
        } else if let result {
          ResultMark(status: result.status)
        } else if waiting {
          LoadingRing(size: .mini)
        }

        AppsLabel(apps: dispatch.apps, options: options)
        Spacer(minLength: 0)
      }

      Text("\(dispatch.workflow) @ \(dispatch.tag)").font(.mono(11)).foregroundStyle(Palette.dim)
        .lineLimit(1).truncationMode(.middle)
        .help(dispatch.command)

      if let runId = result?.runId {
        NavigationLink(value: Route.run(repository, runId)) {
          Text("Run \(String(runId))").font(.system(size: 12)).foregroundStyle(Palette.accent)
        }
        .buttonStyle(.plain)
      }

      if let error = result?.error {
        Text(error).font(.system(size: 12)).foregroundStyle(Palette.red).fixedSize(horizontal: false, vertical: true)
      }
    }
    .padding(Space.sm)
    .frame(maxWidth: .infinity, alignment: .leading)
    .background(Palette.panelDark, in: .rect(cornerRadius: Space.rowRadius))
  }
}

private struct ResultMark: View {
  let status: DeployResult.Status

  var body: some View {
    switch status {
    case .dispatched: CheckGlyph(state: .passed, size: 12).accessibilityLabel("Started")
    case .failed: CheckGlyph(state: .failed, size: 12).accessibilityLabel("Failed")
    case .dryRun: CheckGlyph(state: .neutral, size: 12).accessibilityLabel("Previewed")
    }
  }
}

private struct RunMark: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let repository: String
  let runId: Int
  @State private var run = Resource<GithubRunDetail>()

  var body: some View {
    CheckGlyph(state: run.value?.run.state ?? .none, size: 12)
      .task(id: run.value?.run.state) {
        await run.poll(
          app.client, every: RunPoll.running, while: run.value?.run.state == .running, seen: window.seen
        ) { _ in
          try await app.queries.fetch(GitHubService.run(repository, runId))
        }
      }
  }
}

extension View {
  func deployNote() -> some View {
    font(.system(size: 14)).foregroundStyle(Palette.muted).lineSpacing(5).padding(.vertical, 2.5)
      .fixedSize(horizontal: false, vertical: true)
  }
}

struct EnvBadge: View {
  let env: String
  let production: Bool

  var body: some View {
    Text(env).font(.system(size: 12, weight: .medium))
      .foregroundStyle(production ? Palette.red : Palette.text)
      .padding(.horizontal, Space.xs)
      .padding(.vertical, 2)
      .background((production ? Palette.red : Palette.text).opacity(production ? 0.14 : 0.08), in: .capsule)
      .accessibilityValue(production ? "Production" : "")
  }
}

struct AppsLabel: View {
  let apps: [String]
  let options: DeployOptions

  var body: some View {
    HStack(spacing: Space.xxs + 2) {
      if let kind = apps.first.flatMap({ options.kinds[$0] }) {
        Image(systemName: DeployMark.symbol(kind)).font(.system(size: 11)).foregroundStyle(Palette.muted)
          .accessibilityLabel(DeployMark.label(kind))
      }

      Text(apps.joined(separator: ", ")).font(.system(size: 13)).foregroundStyle(Palette.text).lineLimit(1)
    }
  }
}

struct RecentDeploys: View {
  @Environment(AppModel.self) private var app
  let desk: DeployDesk
  let options: DeployOptions

  var body: some View {
    BoardCard(symbol: nil, title: "Recent deploys") {
      if let runs = desk.runs(app.queries).value {
        if runs.isEmpty {
          Text("No deploys from Visor yet.").deployNote().cardBlock()
        } else {
          ForEach(runs.prefix(15)) { RecentDeploy(run: $0, options: options).boardCardRow(minHeight: 52) }
        }
      } else if let problem = desk.runs(app.queries).problem {
        Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red).boardCardRow()
      } else {
        BoardCardGhostRows(label: "Loading recent deploys", count: 4, wave: 3)
      }
    }
  }
}

private struct RecentDeploy: View {
  @Environment(AppModel.self) private var app
  let run: DeployRun
  let options: DeployOptions
  @State private var detail = Resource<GithubRunDetail>()
  @State private var open = false

  private var repository: String { deployRunRepository(run.url, fallback: options.repo) }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      Button {
        DeskMotion.panel { open.toggle() }
      } label: {
        HStack(spacing: Space.sm) {
          CheckGlyph(state: detail.value?.run.state ?? .none, size: 13)
          EnvBadge(env: run.env, production: options.isProduction(run.env))
          AppsLabel(apps: run.apps, options: options)
          Text("\(run.workflow) @ \(run.tag)").font(.mono(12)).foregroundStyle(Palette.dim).lineLimit(1)
          Spacer(minLength: Space.xs)
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
        }
      }
      .buttonStyle(ListRowStyle())
      .accessibilityValue(open ? "Expanded" : "Collapsed")
      .itemActions {
        Button(open ? "Collapse" : "Expand", systemImage: open ? "chevron.up" : "chevron.down") {
          DeskMotion.panel { open.toggle() }
        }
        Button("Open run \(String(run.runId))", systemImage: "play.circle") {
          app.path.append(.run(repository, run.runId))
        }
        Button("Copy tag", systemImage: "tag") { Clipboard.copy(run.tag) }
      }

      if open {
        VStack(alignment: .leading, spacing: Space.sm) {
          if let detail = detail.value {
            RunJobs(repository: repository, jobs: detail.jobs)
          } else if let problem = detail.problem {
            Text(problem).font(.system(size: 13)).foregroundStyle(Palette.red)
          } else {
            Text("Reading the run…").font(.system(size: 13)).foregroundStyle(Palette.dim)
          }

          NavigationLink(value: Route.run(repository, run.runId)) {
            Label("Open run \(String(run.runId))", systemImage: "arrow.right").font(.system(size: 13))
              .foregroundStyle(Palette.accent)
          }
          .buttonStyle(.plain)
        }
        .padding(.horizontal, Space.rowX)
        .padding(.bottom, Space.md)
      }
    }
    .task {
      await detail.load(app.client) { _ in try await app.queries.fetch(GitHubService.run(repository, run.runId)) }
    }
  }
}

private struct DeployConfirm: View {
  let repo: String
  let planned: DeployDesk.Planned
  let confirm: () -> Void
  let cancel: () -> Void
  @State private var sure = false

  private var selection: DeploySelection { planned.selection }
  private var plan: DeployPlan { planned.plan }

  private var tags: String {
    var seen = Set<String>()

    return selection.groups.map(\.tag).filter { seen.insert($0).inserted }.formatted(.list(type: .and))
  }

  var body: some View {
    PopoverPanel(width: PopoverWidth.rich) {
      VStack(alignment: .leading, spacing: Space.md) {
        Text("Deploy \(tags) to \(selection.envs.formatted(.list(type: .and)))?")
          .font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)

        Text(
          "GitHub starts \(plural(plan.dispatches.count, "deploy workflow")) in \(Text(repo).font(.mono(12))), one after another. They keep running even if you close Visor."
        )
        .foregroundStyle(Palette.muted)
        .fixedSize(horizontal: false, vertical: true)

        if plan.migrations { Text("Database migrations run up first.").foregroundStyle(Palette.muted) }

        if plan.production {
          Toggle("I’m deploying to production", isOn: $sure)
            .toggleStyle(BoardSwitchStyle())
            .foregroundStyle(Palette.text)
        }

        HStack(spacing: Space.xs) {
          Spacer()
          Button("Cancel", action: cancel)
            .buttonStyle(BoardButtonStyle())
            .keyboardShortcut(.cancelAction)
          Button(
            "Start \(plural(plan.dispatches.count, "workflow"))", role: plan.production ? .destructive : nil,
            action: confirm
          )
          .buttonStyle(BoardButtonStyle(prominent: !plan.production))
          .disabled(plan.production && !sure)
          .keyboardShortcut(.defaultAction)
        }
        .padding(.top, Space.xs)
      }
      .font(.system(size: 13))
      .padding(Space.sm)
    }
  }
}

private func plural(_ count: Int, _ word: String) -> String { "\(count) \(word)\(count == 1 ? "" : "s")" }
