import SwiftUI
import VisorKit

struct PullChecksView: View {
  let repository: String
  let checks: [GithubCheck]
  var expanded: Binding<Bool>?
  let changed: () async -> Void
  @State private var chosen: GithubCheck.ID?
  @State private var width: CGFloat = 0

  static let side: CGFloat = 279

  private var listWidth: CGFloat { width >= Self.side + DeskColumns.main ? Self.side : 180 }

  private var shown: GithubCheck? {
    checks.first { $0.id == chosen } ?? GithubCheck.byWorkflow(checks).first?.checks.first
  }

  var body: some View {
    let passed = checks.count { $0.state == .passed }

    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.sm) {
        Text("Checks").font(.system(size: 22, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        if !checks.isEmpty {
          Text("\(passed) of \(checks.count) passed").font(.mono(14)).foregroundStyle(Palette.muted)
        }

        Spacer(minLength: 0)
        if let expanded { ExpandButton(expanded: expanded) }
      }
      .padding(.horizontal, Space.lg)
      .frame(minHeight: 60)
      .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

      if checks.isEmpty {
        Text("No checks on the latest commit.").font(.system(size: 14)).foregroundStyle(Palette.dim)
          .padding(Space.lg)
      } else {
        HStack(spacing: 0) {
          list.frame(width: listWidth)
          Rectangle().fill(Palette.borderSubtle).frame(width: 1)

          if let shown {
            CheckDetail(repository: repository, check: shown, changed: changed)
              .id(shown.id)
              .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
              .focusSection()
          }
        }
      }
    }
    .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
    .onGeometryChange(for: CGFloat.self) {
      $0.size.width
    } action: {
      width = $0
    }
    .boardCard(flush: expanded?.wrappedValue ?? false)
  }

  private var list: some View {
    List(
      selection: Binding {
        shown?.id
      } set: {
        chosen = $0
      }
    ) {
      ForEach(GithubCheck.byWorkflow(checks), id: \.workflow) { group in
        Section {
          ForEach(group.checks) { check in
            HStack(spacing: Space.xs) {
              CheckGlyph(state: check.state, size: 15)
              Text(check.name).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
            }
            .frame(maxWidth: .infinity, minHeight: 34, alignment: .leading)
            .padding(.horizontal, Space.xs)
            .rowHighlight(chosen: check.id == shown?.id, radius: Space.rowRadius)
            .listRowInsets(EdgeInsets(top: 1, leading: 0, bottom: 1, trailing: 0))
            .listRowBackground(Color.clear)
            .tag(check.id)
          }
        } header: {
          Text(group.workflow).font(.system(size: 14, weight: .medium)).foregroundStyle(Palette.muted)
            .padding(.top, Space.xs)
            .padding(.bottom, Space.xxs)
        }
      }
    }
    .listStyle(.sidebar)
    .scrollContentBackground(.hidden)
    .scrollEdgeFades()
    .listSelectionHidden()
    .focusSection()
  }
}

private struct CheckDetail: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let check: GithubCheck
  let changed: () async -> Void
  @State private var run = Resource<GithubRunDetail>()
  @State private var rerun: Rerun?
  @State private var reads = 0

  private var job: GithubJob? { run.value?.jobs.first { $0.id == check.jobId } }

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 0) {
        heading
          .padding(.horizontal, JobSteps.side)
          .padding(.vertical, Space.md)
          .frame(maxWidth: .infinity, alignment: .leading)
          .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

        if check.runId == nil || check.jobId == nil {
          Text("This check isn't a GitHub Actions job, so its log lives with the service.")
            .font(.system(size: 14)).foregroundStyle(Palette.dim)
            .padding(JobSteps.side)
        } else if let job {
          JobSteps(repository: repository, job: job).id(reads).padding(.vertical, Space.xs)
        } else if run.loading {
          RunJobsGhost().padding(JobSteps.side)
        }
      }
    }
    .scrollIndicators(.automatic)
    .scrollEdgeFades()
    .overlay { ResourceStatus(resource: run, failure: "Can't read this check's run", ghosted: true) }
    .task { await load() }
    .confirmationDialog(
      rerun?.question ?? "Re-run?", isPresented: Binding(get: { rerun != nil }, set: { if !$0 { rerun = nil } }),
      titleVisibility: .visible, presenting: rerun
    ) { choice in
      Button(choice.title) { Task { await start(choice) } }
      Button("Cancel", role: .cancel) {}
    } message: { choice in
      Text(choice.warning(workflow: run.value?.run.workflow ?? check.workflow))
    }
  }

  private var heading: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        CheckGlyph(state: check.state, size: 18)

        VStack(alignment: .leading, spacing: 2) {
          Text(check.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text)
          Text(check.runId == nil ? "Reported by an outside service" : check.workflow ?? "")
            .font(.system(size: 13)).foregroundStyle(Palette.muted)
        }
      }

      WrappingRow(spacing: Space.xs, centered: true) {
        if let runId = check.runId {
          Button {
            reads += 1
            Task { await load() }
          } label: {
            Label("Refresh log", systemImage: "arrow.triangle.2.circlepath").quietAction()
          }
          .disabled(run.loading)

          Menu {
            if let job { Button(Rerun.job(job).title, systemImage: "arrow.clockwise") { rerun = .job(job) } }
            Button(Rerun.failed.title, systemImage: "arrow.counterclockwise") { rerun = .failed }
              .disabled(run.value?.failed != true)
            Button(Rerun.all.title, systemImage: "arrow.clockwise") { rerun = .all }
          } label: {
            HStack(spacing: Space.xs) {
              Image(systemName: "play")
              Text("Re-run")
              Image(systemName: "chevron.down").font(.system(size: 10, weight: .semibold))
            }
            .quietAction()
          }
          .menuStyle(.button)
          .menuIndicator(.hidden)
          .fixedSize()
          .disabled(run.value == nil || run.value?.run.state == .running)

          Button {
            app.path.append(.run(repository, runId))
          } label: {
            Label("Actions run", systemImage: "point.3.connected.trianglepath.dotted").quietAction()
          }
        }

        if let link = check.url.flatMap(URL.init(string:)) {
          GithubLinkButton(
            link: link, title: check.runId == nil ? "Details" : "GitHub", help: "Open this check on GitHub")
        }
      }
      .buttonStyle(.plain)
    }
  }

  private func load() async {
    guard let runId = check.runId else { return }

    await run.load(app.client) { _ in try await app.queries.fetch(GitHubService.run(repository, runId)) }
  }

  private func start(_ choice: Rerun) async {
    rerun = nil

    guard let runId = check.runId else { return }

    if await app.start(choice, repository: repository, run: runId) {
      await load()
      await changed()
    }
  }
}
