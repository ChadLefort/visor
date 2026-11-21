import SwiftUI
import VisorKit

/// An Actions run, as the web's run page: its state, each job with its steps, a job's log by step,
/// and re-runs, which ask first since they spend the repository's Actions minutes.
struct RunView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.openURL) private var openURL
  let repository: String
  let id: Int
  @State private var detail: GithubRunDetail?
  @State private var problem: String?
  @State private var rerun: Rerun?
  @State private var rerunning = false
  @State private var log: GithubJob?

  /// What a re-run starts again: the failed jobs, all of them, or one job.
  enum Rerun: Hashable {
    case failed, all
    case job(GithubJob)

    var title: String {
      switch self {
      case .failed: "Re-run failed jobs"
      case .all: "Re-run all jobs"
      case .job: "Re-run job"
      }
    }
  }

  var body: some View {
    List {
      if let detail {
        header(detail.run)

        if detail.jobs.isEmpty {
          Text("No jobs reported yet.").foregroundStyle(Palette.dim).listRowBackground(Palette.panel)
        }

        ForEach(detail.jobs) { job in jobSection(job, running: detail.run.state == .running) }
      }
    }
    .scrollContentBackground(.hidden)
    .background(Palette.bg)
    .navigationTitle(detail?.run.workflow ?? "Run")
    .navigationSubtitle("Run \(id)")
    .navigationBarTitleDisplayMode(.inline)
    .toolbar { toolbar }
    .overlay {
      if let problem, detail == nil {
        ContentUnavailableView(
          "Can't read this run", systemImage: "exclamationmark.triangle", description: Text(problem))
      } else if detail == nil {
        ProgressView()
      }
    }
    .refreshable { await load() }
    // A run in progress keeps changing, so it's read again every ten seconds until it finishes.
    .task(id: detail?.run.state) {
      if detail == nil { await load() }

      while detail?.run.state == .running, !Task.isCancelled {
        try? await Task.sleep(for: .seconds(10))
        await load()
      }
    }
    .confirmationDialog(
      confirmTitle, isPresented: Binding(get: { rerun != nil }, set: { if !$0 { rerun = nil } }),
      titleVisibility: .visible,
      presenting: rerun
    ) { choice in
      Button(choice.title) { Task { await start(choice) } }
      Button("Cancel", role: .cancel) {}
    } message: { choice in
      Text(confirmMessage(choice))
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

        Text(run.title.isEmpty ? run.workflow : run.title).font(.title3.weight(.semibold)).foregroundStyle(Palette.text)

        HStack(spacing: 6) {
          Text(run.workflow)
          Text("·")
          Text(run.event.replacingOccurrences(of: "_", with: " "))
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
        Menu {
          Button("Re-run this job", systemImage: "arrow.clockwise") { rerun = .job(job) }
          if let link = job.url.flatMap(URL.init(string:)) {
            Button("Open in GitHub", systemImage: "safari") { openURL(link) }
          }
        } label: {
          Image(systemName: "ellipsis.circle")
        }
        .disabled(running || rerunning)
        .accessibilityLabel("\(job.name) actions")
      }
    }
    .listRowBackground(Palette.panel)
  }

  @ToolbarContentBuilder
  private var toolbar: some ToolbarContent {
    ToolbarItem(placement: .topBarTrailing) {
      Menu {
        Button(Rerun.failed.title, systemImage: "arrow.counterclockwise") { rerun = .failed }
          .disabled(detail?.failed != true)
        Button(Rerun.all.title, systemImage: "arrow.clockwise") { rerun = .all }

        if let link = detail.flatMap({ URL(string: $0.run.url) }) {
          Divider()
          Button("Open in GitHub", systemImage: "safari") { openURL(link) }
        }
      } label: {
        Label("Re-run", systemImage: "play.circle")
      }
      .disabled(detail == nil || detail?.run.state == .running || rerunning)
      .accessibilityIdentifier("rerun")
    }
  }

  private var confirmTitle: String {
    if case .job(let job) = rerun { return "Re-run \(job.name)?" }

    return "\(rerun?.title ?? "Re-run")?"
  }

  private func confirmMessage(_ choice: Rerun) -> String {
    let what =
      switch choice {
      case .job: "GitHub runs this job again on the same commit, along with any jobs that depend on it."
      case .failed:
        "GitHub starts a new attempt of \(detail?.run.workflow ?? "the workflow") on the same commit, rerunning failed jobs and their dependents."
      case .all:
        "GitHub starts a new attempt of \(detail?.run.workflow ?? "the workflow") on the same commit, including all jobs."
      }

    return "\(what) This uses the repository's Actions minutes."
  }

  private func start(_ choice: Rerun) async {
    guard let client = app.client else { return }

    rerun = nil
    rerunning = true

    defer { rerunning = false }

    do {
      switch choice {
      case .job(let job): try await client.send("/api/github/jobs/\(repository)/\(job.id)/rerun")
      case .failed: try await client.send("/api/github/runs/\(repository)/\(id)/rerun", ["mode": "failed"])
      case .all: try await client.send("/api/github/runs/\(repository)/\(id)/rerun", ["mode": "all"])
      }

      await load()
    } catch {
      app.failure = "Couldn't re-run: \(error.localizedDescription)"
    }
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      detail = try await client.get("/api/github/runs/\(repository)/\(id)", as: GithubRunDetail.self)
      problem = nil
    } catch {
      problem = error.localizedDescription
    }
  }
}

/// A job's log, by step, each folded but the failed one, in the code face.
private struct JobLogSheet: View {
  @Environment(AppModel.self) private var app
  @Environment(\.dismiss) private var dismiss
  let repository: String
  let job: GithubJob
  @State private var log: GithubJobLog?
  @State private var problem: String?
  @State private var open: Set<String> = []

  var body: some View {
    NavigationStack {
      List {
        if log?.truncated == true {
          Text("Only the end of this log fit.").font(.caption).foregroundStyle(Palette.dim).listRowBackground(
            Palette.panel)
        }

        ForEach(log?.sections ?? []) { section in
          DisclosureGroup(isExpanded: expanded(section.step)) {
            ScrollView(.horizontal) {
              Text(section.lines.joined(separator: "\n"))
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
      .background(Palette.bg)
      .navigationTitle(job.name)
      .navigationBarTitleDisplayMode(.inline)
      .toolbar {
        ToolbarItem(placement: .topBarLeading) { Button("Close", systemImage: "xmark") { dismiss() } }
        if let log { ToolbarItem(placement: .topBarTrailing) { ShareLink(item: log.text) } }
      }
      .overlay {
        if let problem, log == nil {
          ContentUnavailableView(
            "Can't read the log", systemImage: "exclamationmark.triangle", description: Text(problem))
        } else if log == nil {
          ProgressView()
        }
      }
      .task { await load() }
    }
  }

  private func state(_ step: String) -> GithubCheckState { job.steps.first { $0.name == step }?.state ?? .neutral }

  private func expanded(_ step: String) -> Binding<Bool> {
    Binding(
      get: { open.contains(step) },
      set: { shown in if shown { open.insert(step) } else { open.remove(step) } })
  }

  private func load() async {
    guard let client = app.client else { return }

    do {
      let read = try await client.get("/api/github/jobs/\(repository)/\(job.id)/log", as: GithubJobLog.self)

      log = read
      // The failed steps open at once, as the web shows them; otherwise the last step.
      let failed = read.sections.map(\.step).filter { state($0) == .failed }

      open = Set(failed.isEmpty ? read.sections.suffix(1).map(\.step) : failed)
    } catch {
      problem = error.localizedDescription
    }
  }
}
