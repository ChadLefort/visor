import SwiftUI
import VisorKit

// oxlint-disable-next-line visor/comments -- GitHub Actions re-runs bill the repository's minutes
/// Re-runs ask first, since they spend the repository's Actions minutes.
struct RunView: View {
  @Environment(AppModel.self) private var app
  @Environment(\.windowVisibility) private var window
  let repository: String
  let id: Int
  @State private var rerun: Rerun?

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: DesktopPage.gap) {
        RunCrumbs(repository: repository, id: id)

        if let detail {
          RunHeading(run: detail.run) { await load() }
          RunJobs(repository: repository, jobs: detail.jobs) { rerun = .job($0) }
        } else if run.loading {
          RunDetailGhost(repository: repository, id: id)
        }
      }
      .detailColumn()
    }
    .scrollIndicators(.never)
    .scrollEdgeFades()
    .ringRefreshable { await load() }
    .pageTitle(detail?.run.heading ?? "Run \(id)", subtitle: "\(repository) · run \(String(id))")
    .overlay { ResourceStatus(resource: run, failure: "Can't read this run", ghosted: true) }
    .task(id: detail?.run.state) {
      await run.poll(every: RunPoll.running, while: detail?.run.state == .running, seen: window.seen)
    }
    .confirmationDialog(
      rerun?.question ?? "Re-run?", isPresented: Binding(get: { rerun != nil }, set: { if !$0 { rerun = nil } }),
      titleVisibility: .visible, presenting: rerun
    ) { choice in
      Button(choice.title) { Task { await start(choice) } }
      Button("Cancel", role: .cancel) {}
    } message: { choice in
      Text(choice.warning(workflow: detail?.run.workflow))
    }
  }

  private var run: Cached<GithubRunDetail> { app.queries[GitHubService.run(repository, id)] }
  private var detail: GithubRunDetail? { run.value }

  private func start(_ choice: Rerun) async {
    rerun = nil

    if await app.start(choice, repository: repository, run: id) { await load() }
  }

  private func load() async { await run.refresh() }
}

struct RunHeading: View {
  @Environment(\.openURL) private var openURL
  let run: GithubRun
  let refresh: () async -> Void

  var body: some View {
    DetailHeading(title: run.heading) {
      HStack(spacing: Space.xs) {
        CheckGlyph(state: run.state, size: 15)
        Text(run.state.runLabel)
      }
      .font(.system(size: 14, weight: .medium))
      .foregroundStyle(Palette.check(run.state))
      .padding(.horizontal, Space.sm)
      .frame(height: 30)
      .background(Palette.check(run.state).opacity(0.14), in: .capsule)

      Text(run.workflow)
      BranchChip(name: run.branch)
      Text(run.trigger)
      Text(run.created.ago)
    } actions: {
      RefreshButton { await refresh() }

      if let link = URL(string: run.url) {
        Button {
          openURL(link)
        } label: {
          Label {
            Text("GitHub")
          } icon: {
            Image("Brand-Github").renderingMode(.template)
          }
        }
        .buttonStyle(ToolbarButtonStyle())
        .help("Open the run on GitHub")
      }
    }
  }
}
