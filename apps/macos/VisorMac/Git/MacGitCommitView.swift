import SwiftUI
import VisorKit

struct MacGitCommitView: View {
  let git: GitModel
  let client: VisorClient
  let commit: GitCommitRef
  @State private var model: MacGitCommitModel
  @Environment(ConversationModel.self) private var conversation: ConversationModel?
  @Environment(\.gitPageDrawer) private var drawer
  @AppStorage("review.layout") private var layout = DiffLayout.unified

  init(git: GitModel, client: VisorClient, commit: GitCommitRef) {
    self.git = git
    self.client = client
    self.commit = commit
    _model = State(initialValue: MacGitCommitModel(target: git.target, commitID: commit.id))
  }

  private var patch: PatchReview { model.patch }

  var body: some View {
    VStack(spacing: 0) {
      ViewThatFits(in: .horizontal) {
        bar(choosesLayout: true)
        bar(choosesLayout: false)
      }
      .frame(minWidth: 0, maxWidth: .infinity)

      diffScroller
        .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
        .clipped()
        .focusSection()
    }
    .screenBackground()
    .gitPageDrawer(drawer)
    .pageTitle(commit.short, subtitle: headerSubtitle)
    .browses(patch, folder: conversation?.folder)
    .task(id: commit.id) {
      await model.load(client, commitID: commit.id)
    }
  }

  private var headerSubtitle: String {
    guard !patch.files.isEmpty else { return commit.subject }

    let added = patch.files.map(\.added).reduce(0, +)
    let removed = patch.files.map(\.removed).reduce(0, +)

    return "\(patch.files.count) \(patch.files.count == 1 ? "file" : "files") · +\(added) −\(removed)"
  }

  private func bar(choosesLayout: Bool) -> some View {
    GitPageBar(git: git) {
      if choosesLayout {
        DeskSegments(
          label: "Diff layout",
          selection: $layout,
          choices: [DiffLayout.unified, .split].map { ($0, $0.label) }
        )
        .help("Show changes unified or side by side")
      }

      FindFilesButton(files: patch.files, current: patch.place.file) { patch.jumpToFile($0) }
    } actions: {
      Button("Refresh", systemImage: "arrow.clockwise") { Task { await model.load(client, commitID: commit.id) } }
        .buttonStyle(PageIconButtonStyle())
        .hint("Refresh")
    }
  }

  private var diffScroller: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if let loaded = model.commit.value {
            MacGitCommitHeader(commit: loaded) {
              Task { await git.askVisor(.explain, commit: loaded.id, client) }
            }
            Rectangle().fill(Palette.borderSubtle).frame(height: 1)
          }

          if model.commit.loading || model.loadingPatches {
            DiffGhost(label: "Reading the commit")
          }

          PatchSections(patch: patch, client: client) { file in
            DiffFileLines(text: patch.text(of: file, layout: layout), colors: patch.colors[file.path]) { _ in
              EmptyView()
            }
          }

          if !model.binaryFiles.isEmpty {
            VStack(alignment: .leading, spacing: Space.xxs) {
              Text("\(model.binaryFiles.count) binary \(model.binaryFiles.count == 1 ? "file" : "files")")
                .font(.desk(.body, weight: .medium))
                .foregroundStyle(Palette.muted)
              ForEach(model.binaryFiles, id: \.self) { path in
                Text(path).font(.mono(.caption)).foregroundStyle(Palette.dim)
              }
            }
            .padding(Space.lg)
          }
        }
        .padding(.bottom, Space.pageBottom)
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: patch.files.isEmpty ? 0 : DiffFileHeader<EmptyView>.height)
      .scrollsDiff(to: patch.place, of: patch.files, with: proxy)
    }
    .overlay { statusOverlay }
  }

  @ViewBuilder private var statusOverlay: some View {
    if let patchFailure = model.patchFailure {
      ContentUnavailableView(
        "Can't show the commit", systemImage: "exclamationmark.triangle", description: Text(patchFailure))
    } else if !model.commit.loading, !model.loadingPatches, model.commit.value != nil,
      patch.files.isEmpty, model.binaryFiles.isEmpty
    {
      ContentUnavailableView(
        "No file changes", systemImage: "doc", description: Text("This commit changes no files."))
    } else if model.commit.value == nil {
      ResourceStatus(resource: model.commit, failure: "Can't read the commit", ghosted: true)
    }
  }
}

private struct MacGitCommitHeader: View {
  let commit: GitCommit
  let onAsk: () -> Void
  @State private var expanded = true

  private var added: Int { commit.files.compactMap(\.added).reduce(0, +) }
  private var removed: Int { commit.files.compactMap(\.removed).reduce(0, +) }

  private func byline(emailed: Bool) -> some View {
    HStack(spacing: 6) {
      Text(commit.author.name).fontWeight(.semibold).foregroundStyle(Palette.text)
      Text("·").foregroundStyle(Palette.dim)
      Text(formattedDate).foregroundStyle(Palette.muted)

      if emailed {
        Text("·").foregroundStyle(Palette.dim)
        Text(commit.author.email).font(.mono(.caption)).foregroundStyle(Palette.muted)
      }
    }
    .font(.desk(.body))
    .lineLimit(1)
  }

  private var formattedDate: String {
    ISO8601.date(commit.date).map {
      $0.formatted(date: .abbreviated, time: .shortened)
    } ?? commit.date
  }

  var body: some View {
    VStack(alignment: .leading, spacing: Space.sm) {
      HStack(spacing: Space.sm) {
        Button {
          DeskMotion.panel { expanded.toggle() }
        } label: {
          HStack(spacing: Space.sm) {
            GitAuthorAvatar(author: commit.author, size: expanded ? 30 : 22)

            Text(commit.subject)
              .font(.desk(.reading, weight: .semibold))
              .foregroundStyle(Palette.text)
              .lineLimit(expanded ? 2 : 1)

            if !expanded {
              Text(commit.short)
                .font(.mono(.caption))
                .foregroundStyle(Palette.dim)
            }

            Spacer(minLength: Space.sm)

            HStack(spacing: 4) {
              Text("+\(added)").foregroundStyle(Palette.green)
              Text("−\(removed)").foregroundStyle(Palette.red)
            }
            .font(.mono(.caption))
            .monospacedDigit()

            Image(systemName: expanded ? "chevron.up" : "chevron.down")
              .font(.system(size: 11, weight: .semibold))
              .foregroundStyle(Palette.dim)
          }
          .contentShape(.rect)
        }
        .buttonStyle(.plain)

        Button("Ask Visor about this commit", systemImage: "sparkles", action: onAsk)
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .hint("Ask Visor about this commit")

        Button("Copy SHA", systemImage: "doc.on.doc") { Clipboard.copy(commit.id) }
          .labelStyle(.iconOnly)
          .buttonStyle(HoverRowStyle(radius: 6))
          .foregroundStyle(Palette.muted)
          .hint("Copy commit SHA")
      }

      if expanded {
        VStack(alignment: .leading, spacing: Space.xs) {
          ViewThatFits(in: .horizontal) {
            byline(emailed: true)
            byline(emailed: false)
          }

          if !commit.body.trimmingCharacters(in: .whitespacesAndNewlines).isEmpty {
            Text(commit.body.trimmingCharacters(in: .whitespacesAndNewlines))
              .font(.desk(.body))
              .foregroundStyle(Palette.muted)
              .textSelection(.enabled)
              .padding(.top, 2)
          }

          if !commit.pills.isEmpty || !commit.parents.isEmpty {
            WrappingRow(spacing: Space.xs) {
              ForEach(commit.pills, id: \.self) { pill in
                GitPillView(pill: pill)
              }

              ForEach(commit.parents, id: \.self) { parent in
                Text("Parent \(String(parent.prefix(7)))")
                  .font(.mono(.caption))
                  .foregroundStyle(Palette.dim)
              }
            }
            .padding(.top, 2)
          }
        }
      }
    }
    .padding(.horizontal, Space.lg)
    .padding(.vertical, Space.md)
    .frame(minWidth: 0, maxWidth: .infinity, alignment: .leading)
    .background(Palette.panel)
  }
}
