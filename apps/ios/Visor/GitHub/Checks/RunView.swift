import SwiftUI
import VisorKit

/// Re-runs ask first since they spend the repository's Actions minutes.
struct RunView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let id: Int
  @State private var run = Resource<GithubRunDetail>()
  @State private var rerun: Rerun?
  @State private var rerunning = false
  @State private var log: GithubJob?

  var body: some View {
    List {
      if let detail {
        header(detail.run)

        if detail.jobs.isEmpty {
          Text("No jobs reported yet.").foregroundStyle(Palette.dim).listRowBackground(Palette.panel)
        }

        ForEach(detail.jobs) { job in jobSection(job, running: detail.run.state == .running) }
      } else if run.loading {
        GhostSections(
          label: "Loading the run",
          sections: [
            GhostSection([.text]),
            GhostSection("Checks", [.step, .step, .step, .step, .step]),
            GhostSection("Tests", [.step, .step, .step, .step]),
          ])
      }
    }
    .listScreen()
    .pageTitle("Run", more: detail?.run.workflow, subtitle: "Run \(id)")
    .inlineBarTitle()
    .toolbar { toolbar }
    .overlay { ResourceStatus(resource: run, failure: "Can't read this run", ghosted: true) }
    .ringRefreshable { await load() }
    .task(id: detail?.run.state) {
      await run.poll(app.client, every: RunPoll.running, while: detail?.run.state == .running) { _ in
        try await app.queries.fetch(GitHubService.run(repository, id))
      }
    }
    .sheet(item: $log) { job in JobLogSheet(repository: repository, job: job) }
  }

  private func header(_ run: GithubRun) -> some View {
    Section {
      VStack(alignment: .leading, spacing: 10) {
        HStack(spacing: 8) {
          HStack(spacing: 6) {
            CheckMark(state: run.state, size: 13)
            Text(run.state.runLabel)
          }
          .font(.subheadline.weight(.medium))
          .foregroundStyle(Palette.check(run.state))
          .padding(.horizontal, 10)
          .padding(.vertical, 5)
          .background(Palette.check(run.state).opacity(0.14), in: .capsule)

          Spacer()
          Text(run.created.ago).font(.caption).foregroundStyle(Palette.dim)
        }

        Text(run.heading).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        HStack(spacing: 6) {
          Text(run.workflow)
          Text("·")
          Text(run.trigger)
        }
        .font(.subheadline)
        .foregroundStyle(Palette.muted)

        Text(run.branch).font(.mono(12)).foregroundStyle(Palette.muted).lineLimit(1)
      }
      .padding(.vertical, 4)
    }
    .listRowBackground(Palette.panel)
  }

  private func jobSection(_ job: GithubJob, running: Bool) -> some View {
    Section {
      ForEach(Array(job.steps.enumerated()), id: \.offset) { _, step in
        HStack(spacing: 10) {
          CheckMark(state: step.state, size: 13)
          Text(step.name).foregroundStyle(step.state == .neutral ? Palette.dim : Palette.text)
        }
      }

      Button {
        log = job
      } label: {
        Label(
          job.state == .running ? "The log is ready when the job finishes" : "Show the log",
          systemImage: "text.alignleft")
      }
      .disabled(job.state == .running)
    } header: {
      HStack(spacing: 8) {
        CheckMark(state: job.state)
        Text(job.name).textCase(nil).font(.subheadline.weight(.semibold)).foregroundStyle(Palette.text)
        Text(job.state.runLabel).textCase(nil)
        Spacer()
        confirmingRerun(
          Menu {
            Button("Re-run this job", systemImage: "arrow.clockwise") { rerun = .job(job) }
            if let link = job.url.flatMap(URL.init(string:)) {
              Button {
                openURL(link)
              } label: {
                Label("Open in GitHub", mark: .github)
              }
            }
          } label: {
            Image(systemName: "ellipsis.circle")
          }
          .disabled(running || rerunning)
          .accessibilityLabel("\(job.name) actions"),
          of: job)
      }
    }
    .listRowBackground(Palette.panel)
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .barTrailing) {
      confirmingRerun(
        Menu {
          Button(Rerun.failed.title, systemImage: "arrow.counterclockwise") { rerun = .failed }
            .disabled(detail?.failed != true)
          Button(Rerun.all.title, systemImage: "arrow.clockwise") { rerun = .all }

          if let link = detail.flatMap({ URL(string: $0.run.url) }) {
            Divider()
            Button {
              openURL(link)
            } label: {
              Label("Open in GitHub", mark: .github)
            }
          }
        } label: {
          Label("Re-run", systemImage: "play.circle")
        }
        .disabled(detail == nil || detail?.run.state == .running || rerunning)
        .accessibilityIdentifier("rerun"),
        of: nil)
    }
  }

  private func confirmingRerun(_ control: some View, of job: GithubJob?) -> some View {
    control.confirmationDialog(
      rerun?.question ?? "Re-run?",
      isPresented: Binding(get: { rerun != nil && rerun?.onlyJob?.id == job?.id }, set: { if !$0 { rerun = nil } }),
      titleVisibility: .visible,
      presenting: rerun
    ) { choice in
      Button(choice.title) { Task { await start(choice) } }
      Button("Cancel", role: .cancel) {}
    } message: { choice in
      Text(choice.warning(workflow: detail?.run.workflow))
    }
  }

  private var detail: GithubRunDetail? { run.value }

  private func start(_ choice: Rerun) async {
    rerun = nil
    rerunning = true

    defer { rerunning = false }

    if await app.start(choice, repository: repository, run: id) { await load() }
  }

  private func load() async {
    await run.load(app.client) { _ in try await app.queries.fetch(GitHubService.run(repository, id)) }
  }
}

private struct JobLogSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let job: GithubJob
  @State private var reading = Resource<GithubJobLog>()
  @State private var open: Set<Int> = []

  var body: some View {
    NavigationStack {
      List {
        if log?.truncated == true {
          Text("Only the end of this log fit.").font(.caption).foregroundStyle(Palette.dim).listRowBackground(
            Palette.panel)
        }

        if reading.loading { GhostRows(label: "Loading the log", count: 6) }

        ForEach(Array((log?.sections ?? []).enumerated()), id: \.offset) { index, section in
          DisclosureGroup(isExpanded: expanded(index)) {
            ScrollView(.horizontal) {
              Text(GithubJobLog.shown(section.lines))
                .font(.mono(12))
                .foregroundStyle(Palette.text)
                .textSelection(.enabled)
                .fixedSize()
                .padding(.vertical, 4)
            }
          } label: {
            HStack(spacing: 8) {
              CheckMark(state: state(section.step), size: 13)
              Text(section.step.isEmpty ? job.name : section.step).foregroundStyle(Palette.text)
            }
          }
        }
        .listRowBackground(Palette.panel)
      }
      .scrollContentBackground(.hidden)
      .navigationTitle(job.name)
      .inlineBarTitle()
      .toolbar {
        ToolbarItem(placement: .barClose) { Button("Close", systemImage: "xmark") { dismiss() } }
        if let log { ToolbarItem(placement: .barTrailing) { ShareLink(item: log.text) } }
      }
      .overlay { ResourceStatus(resource: reading, failure: "Can't read the log", ghosted: true) }
      .task { await load() }
    }
  }

  private var log: GithubJobLog? { reading.value }

  private func state(_ step: String) -> GithubCheckState { job.steps.first { $0.name == step }?.state ?? .neutral }

  private func expanded(_ index: Int) -> Binding<Bool> {
    Binding(
      get: { open.contains(index) },
      set: { shown in if shown { open.insert(index) } else { open.remove(index) } })
  }

  private func load() async {
    await reading.load(app.client) { _ in try await app.queries.fetch(GitHubService.jobLog(repository, job.id)) }

    guard let log else { return }

    let failed = log.sections.indices.filter { state(log.sections[$0].step) == .failed }

    open = Set(failed.isEmpty ? log.sections.indices.suffix(1) : failed)
  }
}
