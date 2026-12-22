import SwiftUI
import VisorKit

struct RunJobs: View {
  let repository: String
  let jobs: [GithubJob]
  var rerun: ((GithubJob) -> Void)?

  var body: some View {
    if jobs.isEmpty {
      Text("No jobs reported yet.").font(.system(size: 13)).foregroundStyle(Palette.dim)
    } else {
      VStack(alignment: .leading, spacing: Space.md) {
        ForEach(jobs) { JobCard(repository: repository, job: $0, rerun: rerun) }
      }
    }
  }
}

struct RunJobsGhost: View {
  var body: some View {
    VStack(alignment: .leading, spacing: Space.md) {
      ForEach(0..<2, id: \.self) { job in
        VStack(alignment: .leading, spacing: 0) {
          Text(GhostSamples.line(job + 2)).font(.system(size: 15, weight: .semibold)).lineLimit(1)
            .ghost(job * 4 + 1, label: job == 0 ? "Loading the run" : nil)
            .padding(.horizontal, JobCard.side)
            .frame(maxWidth: .infinity, minHeight: JobCard.heading, alignment: .leading)
            .background(Palette.panelDark)

          ForEach(0..<3, id: \.self) { step in
            HStack(spacing: Space.sm) {
              Circle().frame(width: 14, height: 14)
              Text(GhostSamples.line(job + step + 4)).font(.system(size: 14)).lineLimit(1)
            }
            .foregroundStyle(Palette.border)
            .ghost(job * 4 + step + 2)
            .padding(.horizontal, JobCard.side)
            .frame(maxWidth: .infinity, minHeight: JobCard.step, alignment: .leading)
          }
        }
        .padding(.bottom, Space.xs)
        .boardCard()
      }
    }
  }
}

private struct JobCard: View {
  @Environment(\.openURL) private var openURL
  let repository: String
  let job: GithubJob
  let rerun: ((GithubJob) -> Void)?

  static let heading: CGFloat = 64
  static let step = JobSteps.row
  static let side = JobSteps.side

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      heading
        .padding(.horizontal, Self.side)
        .frame(minHeight: Self.heading)
        .background(Palette.panelDark)
        .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }

      JobSteps(repository: repository, job: job).padding(.vertical, Space.xs)
    }
    .boardCard()
    .overlay {
      if job.state == .failed {
        RoundedRectangle(cornerRadius: Space.cardRadius, style: .continuous).strokeBorder(Palette.red.opacity(0.45))
      }
    }
    .itemActions { actions }
  }

  private var heading: some View {
    HStack(spacing: Space.xs) {
      CheckGlyph(state: job.state, size: 18)
      Text(job.name).font(.system(size: 16, weight: .semibold)).foregroundStyle(Palette.text).lineLimit(1)
      Text(job.state.runLabel).font(.system(size: 14)).foregroundStyle(Palette.muted)
      Spacer(minLength: Space.xs)

      if let link = job.url.flatMap(URL.init(string:)) { GithubLinkButton(link: link, help: "Open the job on GitHub") }
    }
  }

  @ViewBuilder
  private var actions: some View {
    if let rerun {
      Button("Re-run this job", systemImage: "arrow.clockwise") { rerun(job) }.disabled(job.state == .running)
    }

    if let link = job.url.flatMap(URL.init(string:)) {
      Button("Open in GitHub", systemImage: "arrow.up.right.square") { openURL(link) }
      Button("Copy link", systemImage: "link") { Clipboard.copy(link) }
    }
  }
}

struct GithubLinkButton: View {
  @Environment(\.openURL) private var openURL
  let link: URL
  var title = "GitHub"
  let help: String

  var body: some View {
    Button {
      openURL(link)
    } label: {
      HStack(spacing: Space.xs) {
        Image("Brand-Github").resizable().renderingMode(.template).frame(width: 14, height: 14)
        Text(title)
        Image(systemName: "arrow.up.right.square").font(.system(size: 12))
      }
      .quietAction()
    }
    .buttonStyle(.plain)
    .help(help)
  }
}

extension View {
  func quietAction() -> some View {
    foregroundStyle(Palette.muted).quietControl()
  }
}

struct JobSteps: View {
  @Environment(AppModel.self) private var app
  let repository: String
  let job: GithubJob
  @State private var log = Resource<GithubJobLog>()
  @State private var opened: Set<Int>?
  @State private var asked = false

  static let row: CGFloat = 40
  static let side = Space.lg

  private var finished: Bool { job.state != .running }

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      if let problem = log.problem {
        note(problem).foregroundStyle(Palette.red)
      } else if log.value?.truncated == true {
        note("Showing the end of a long log. Open GitHub for the full log.")
      }

      if job.steps.isEmpty { note("This job has no steps yet.") }

      ForEach(Array(job.steps.enumerated()), id: \.offset) { index, item in step(item, at: index) }
    }
    .task(id: job.state) {
      if job.state == .failed || (finished && opened?.isEmpty == false) { await load() }
    }
  }

  private func note(_ text: String) -> some View {
    Text(text).font(.system(size: 13)).foregroundStyle(Palette.dim)
      .padding(.horizontal, Self.side)
      .padding(.vertical, Space.xs)
  }

  private func isOpen(_ index: Int) -> Bool {
    opened?.contains(index) ?? (job.steps[index].state == .failed)
  }

  @ViewBuilder
  private func step(_ step: GithubJob.Step, at index: Int) -> some View {
    let shown = isOpen(index)
    let lines = log.value?.sections.first { $0.step == step.name }?.lines

    Button {
      DeskMotion.panel {
        var next = Set(job.steps.indices.filter(isOpen))

        if shown { next.remove(index) } else { next.insert(index) }

        opened = next
      }

      if finished, !asked { Task { await load() } }
    } label: {
      HStack(spacing: Space.sm) {
        Image(systemName: "chevron.right").font(.system(size: 11, weight: .semibold)).foregroundStyle(Palette.muted)
          .rotationEffect(.degrees(shown ? 90 : 0))
          .frame(width: 14)
        CheckGlyph(state: step.state, size: 15)
        Text(step.name).font(.system(size: 14, weight: .semibold))
          .foregroundStyle(step.state == .failed ? Palette.red : step.state == .neutral ? Palette.muted : Palette.text)
          .lineLimit(1)
        Spacer(minLength: Space.xs)

        if let lines {
          Text(lines.count == 1 ? "1 line" : "\(lines.count) lines").font(.mono(12)).foregroundStyle(Palette.dim)
        }
      }
      .padding(.horizontal, Self.side)
      .frame(maxWidth: .infinity, minHeight: Self.row, alignment: .leading)
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .rowHighlight(chosen: false, radius: 0)
    .accessibilityValue(shown ? "Expanded" : "Collapsed")

    if shown { log(of: lines) }
  }

  @ViewBuilder
  private func log(of lines: [String]?) -> some View {
    Group {
      if let lines {
        StepLogLines(lines: GithubJobLog.lines(lines))
      } else if !finished {
        Text("The log is ready when the job finishes.").padding(.leading, Self.side + 26).padding(.vertical, Space.sm)
      } else if log.loading {
        VStack(alignment: .leading, spacing: 6) {
          ForEach(0..<4, id: \.self) { Text(GhostSamples.line($0)).font(.mono(13)) }
        }
        .lineLimit(1)
        .ghost(label: "Reading the log")
        .padding(.leading, Self.side + 26)
        .padding(.vertical, Space.sm)
      } else if log.value != nil {
        Text("No log output for this step.").padding(.leading, Self.side + 26).padding(.vertical, Space.sm)
      }
    }
    .font(.system(size: 13))
    .foregroundStyle(Palette.dim)
    .frame(maxWidth: .infinity, alignment: .leading)
    .overlay(alignment: .top) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
    .overlay(alignment: .bottom) { Rectangle().fill(Palette.borderSubtle).frame(height: 1) }
  }

  private func load() async {
    asked = true
    await log.load(app.client) { _ in try await app.queries.fetch(GitHubService.jobLog(repository, job.id)) }
  }
}

private struct StepLogLines: View {
  let lines: [GithubJobLog.Line]

  var body: some View {
    let digits = CGFloat(String(lines.count).count)

    VStack(alignment: .leading, spacing: 0) {
      ForEach(Array(lines.enumerated()), id: \.offset) { index, line in
        HStack(alignment: .firstTextBaseline, spacing: 0) {
          Text("\(index + 1)").foregroundStyle(Palette.dim)
            .frame(width: max(28, 9 * digits), alignment: .trailing)
            .padding(.trailing, Space.md)

          HStack(alignment: .firstTextBaseline, spacing: Space.sm) {
            Text(line.text).foregroundStyle(line.error ? Palette.red : Palette.text)
              .frame(maxWidth: .infinity, alignment: .leading)
              .textSelection(.enabled)

            if let time = line.time { Text(time).foregroundStyle(Palette.dim.opacity(0.6)) }
          }
          .padding(.leading, Space.xs)
          .padding(.trailing, Space.lg)
          .padding(.vertical, 2.5)
          .background(line.error ? Palette.red.opacity(0.1) : .clear)
        }
        .padding(.leading, Space.lg)
      }
    }
    .font(.mono(14))
    .padding(.vertical, Space.sm)
  }
}
