import SwiftUI
import VisorKit

struct ReviewDiffPane: View {
  @Environment(ConversationModel.self) private var model
  let review: ReviewDiff
  let layout: DiffLayout
  @State private var editorFailure: String?

  private var patch: PatchReview { review.patch }

  var body: some View {
    diffScroller
      .frame(minWidth: 0, maxWidth: .infinity, maxHeight: .infinity, alignment: .top)
      .clipped()
      .focusSection()
      .browses(patch, folder: model.folder, commentCounts: review.comments?.counts ?? [:])
      .overlay(alignment: .topLeading) {
        FindFilesButton(files: patch.files, current: patch.place.file) { patch.jumpToFile($0) }
      }
      .overlay { status }
      .background { if let comments = review.comments { ReviewCommentsPage(comments: comments) } }
      .onChange(of: model.folder, initial: true) { _, folder in
        if let folder { review.openComments(in: folder) }
      }
      .alert(
        "Couldn't open the editor",
        isPresented: Binding(get: { editorFailure != nil }, set: { _ in editorFailure = nil })
      ) {
        Button("OK", role: .cancel) {}
      } message: {
        Text(editorFailure ?? "")
      }
      .task(id: model.ticket?.updatedAt) { await review.load(model.client) }
  }

  private var diffScroller: some View {
    ScrollViewReader { proxy in
      ScrollView {
        LazyVStack(alignment: .leading, spacing: 0, pinnedViews: .sectionHeaders) {
          if review.diff.loading {
            DiffGhost(label: "Loading the changes")
          }

          PatchSections(patch: patch, client: model.client, openInEditor: openInEditor) { file in
            ReviewFileLines(review: review, file: file, layout: layout)
          }

          if let untracked = review.diff.value?.untracked, !untracked.isEmpty {
            UntrackedFiles(paths: untracked)
              .padding(Space.lg)
          }

          if let ticket = model.ticket {
            ReviewSections(ticket: ticket)
              .padding(.horizontal, Space.lg)
              .padding(.top, Space.md)
          }
        }
        .padding(.bottom, Space.pageBottom)
        .background { DiffReader() }
      }
      .scrollIndicators(.never)
      .scrollEdgeFades(pinnedTop: patch.files.isEmpty ? 0 : DiffFileHeader<EmptyView>.height)
      .scrollsDiff(to: patch.place, of: patch.files, with: proxy)
    }
  }

  private func openInEditor(_ file: PatchFile) -> (() -> Void)? {
    guard let client = model.client, let folder = model.folder, ExternalEditor.reaches(folder) else { return nil }

    let path = file.path

    return {
      Task {
        do { try await ExternalEditor.open(client: client, folder: folder, path: path) } catch {
          editorFailure = ExternalEditor.message(error)
        }
      }
    }
  }

  @ViewBuilder private var status: some View {
    if let diff = review.diff.value {
      if !diff.available {
        ContentUnavailableView(
          "Can't compare", systemImage: "arrow.left.arrow.right", description: Text(diff.reason ?? ""))
      } else if patch.files.isEmpty {
        ContentUnavailableView(
          diff.patch?.isEmpty == false ? "No text preview" : "No tracked changes", systemImage: "doc",
          description: Text(emptyDescription(diff)))
      }
    } else {
      ResourceStatus(resource: review.diff, failure: "Can't read the changes", ghosted: true)
    }
  }

  private func emptyDescription(_ diff: WorkspaceDiff) -> String {
    if review.scope == "working" {
      return "This working tree matches its last commit."
    }

    return "Nothing on \(diff.branch ?? "this branch") differs from \(diff.baseBranch ?? "its base") yet."
  }
}

private struct UntrackedFiles: View {
  let paths: [String]

  var body: some View {
    DisclosureGroup {
      VStack(alignment: .leading, spacing: Space.xxs) {
        Text("Untracked contents aren't read. Stage a file in Git to include its diff.")
          .foregroundStyle(Palette.dim)
          .padding(.bottom, Space.xxs)

        ForEach(paths, id: \.self) { Text($0).font(.mono(.caption)).foregroundStyle(Palette.muted) }
      }
    } label: {
      Text("\(paths.count) untracked \(paths.count == 1 ? "file" : "files") not included").foregroundStyle(
        Palette.muted)
    }
    .foldsFromLabel()
    .font(.desk(.body))
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .deskPanel()
  }
}
