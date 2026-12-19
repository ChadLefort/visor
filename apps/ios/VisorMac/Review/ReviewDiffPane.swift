import SwiftUI
import VisorKit

struct ReviewDiffPane: View {
  @Environment(ConversationModel.self) private var model
  let review: ReviewDiff
  let layout: DiffLayout

  var body: some View {
    HStack(alignment: .top, spacing: Space.xl) {
      ScrollView {
        ReviewAside(review: review).padding(.bottom, Space.pageBottom)
      }
      .scrollIndicators(.never)
      .containerRelativeFrame(.horizontal) { width, _ in DeskColumns.aside(in: width + DeskColumns.aside) }

      ScrollViewReader { proxy in
        ScrollView {
          LazyVStack(alignment: .leading, spacing: Space.lg) {
            if review.diff.loading { DiffGhost(label: "Loading the changes") }

            ForEach(review.files, id: \.path) { file in
              ReviewFileCard(review: review, file: file, layout: layout).id(file.path)
            }

            if let untracked = review.diff.value?.untracked, !untracked.isEmpty {
              UntrackedFiles(paths: untracked)
            }
          }
          .padding(.bottom, Space.pageBottom)
        }
        .onChange(of: review.shown) { _, path in
          guard let path else { return }

          withAnimation(.snappy) { proxy.scrollTo(path, anchor: .top) }
          review.shown = nil
        }
      }
      .frame(maxWidth: .infinity)
    }
    .padding(.horizontal, Space.xl)
    .padding(.top, Space.xs)
    .overlay { status }
    .task(id: model.ticket?.updatedAt) { await review.load(model.client) }
  }

  @ViewBuilder private var status: some View {
    if let diff = review.diff.value {
      if !diff.available {
        ContentUnavailableView(
          "Can't compare", systemImage: "arrow.left.arrow.right", description: Text(diff.reason ?? ""))
      } else if review.files.isEmpty {
        ContentUnavailableView(
          diff.patch?.isEmpty == false ? "No text preview" : "No tracked changes", systemImage: "doc",
          description: Text(
            "Nothing on \(diff.branch ?? "this branch") differs from \(diff.baseBranch ?? "its base") yet."))
      }
    } else {
      ResourceStatus(resource: review.diff, failure: "Can't read the changes", ghosted: true)
    }
  }
}

private struct ReviewCard<Trailing: View, Content: View>: View {
  let title: String
  var count: Int?
  @ViewBuilder let trailing: Trailing
  @ViewBuilder let content: Content

  var body: some View {
    VStack(alignment: .leading, spacing: 0) {
      HStack(spacing: Space.xs) {
        Text(title).font(.system(size: 15, weight: .semibold)).foregroundStyle(Palette.text)
          .accessibilityAddTraits(.isHeader)

        if let count { Text("\(count)").font(.system(size: 12)).foregroundStyle(Palette.dim) }

        Spacer(minLength: Space.xs)

        trailing.font(.system(size: 12)).foregroundStyle(Palette.muted)
      }
      .padding(.horizontal, 18)
      .frame(height: 52)

      content
    }
    .frame(maxWidth: .infinity, alignment: .leading)
    .deskPanel(radius: 18)
  }
}

private struct ReviewAside: View {
  @Environment(ConversationModel.self) private var model
  let review: ReviewDiff
  @State private var filter = ""

  var body: some View {
    VStack(alignment: .leading, spacing: Space.lg) {
      ReviewCard(title: "Changed files", count: review.files.count) {
        Text("\(review.viewedCount) of \(review.files.count) viewed").monospacedDigit()
      } content: {
        VStack(alignment: .leading, spacing: Space.sm) {
          ProgressView(value: Double(review.viewedCount), total: Double(max(review.files.count, 1)))
            .progressViewStyle(.linear)
            .tint(Palette.accent)
            .accessibilityLabel("Viewed")

          DeskSearchField(prompt: "Filter files", text: $filter).frame(maxWidth: .infinity)
        }
        .padding(.horizontal, 18)
        .padding(.bottom, Space.xs)

        VStack(alignment: .leading, spacing: 0) {
          ForEach(folders, id: \.name) { folder in
            if !folder.name.isEmpty {
              Label(folder.name, systemImage: "folder")
                .font(.system(size: 13))
                .foregroundStyle(Palette.muted)
                .lineLimit(1)
                .truncationMode(.head)
                .frame(maxWidth: .infinity, minHeight: 30, alignment: .leading)
                .padding(.horizontal, Space.xs)
            }

            ForEach(folder.files, id: \.path) { file in
              ReviewFileRow(review: review, file: file).padding(.leading, folder.name.isEmpty ? 0 : Space.md)
            }
          }
        }
        .padding(.horizontal, Space.xs)
        .padding(.bottom, Space.sm)
      }

      if let diff = review.diff.value, diff.available {
        ReviewCard(title: "Review") {
          EmptyView()
        } content: {
          VStack(spacing: 0) {
            if let branch = diff.branch { fact("Branch") { Text(branch).font(.mono(12.5)) } }

            fact("Against") { Text(diff.baseBranch ?? "its base").font(.mono(12.5)) }
            fact("Viewed") { Text("\(review.viewedCount) of \(review.files.count)").monospacedDigit() }

            if let untracked = diff.untracked, !untracked.isEmpty {
              fact("Untracked") { Text("\(untracked.count) not included") }
            }
          }
          .padding(.horizontal, 18)
          .padding(.bottom, Space.sm)
        }
      }

      if let ticket = model.ticket { ReviewSections(ticket: ticket) }
    }
  }

  private var folders: [(name: String, files: [PatchFile])] {
    let query = filter.trimmingCharacters(in: .whitespaces).lowercased()
    let shown = review.files.filter { query.isEmpty || $0.path.lowercased().contains(query) }
    let grouped = Dictionary(grouping: shown) { ($0.path as NSString).deletingLastPathComponent }

    return grouped.keys.sorted().map { ($0, grouped[$0] ?? []) }
  }

  private func fact(_ label: String, @ViewBuilder value: () -> some View) -> some View {
    HStack(spacing: Space.sm) {
      Text(label).foregroundStyle(Palette.muted)
      Spacer(minLength: Space.xs)
      value().foregroundStyle(Palette.text).lineLimit(1).truncationMode(.middle)
    }
    .font(.system(size: 13.5))
    .drawerRow()
  }
}

private struct ReviewFileRow: View {
  let review: ReviewDiff
  let file: PatchFile

  var body: some View {
    let seen = review.isViewed(file)

    HStack(spacing: Space.xs) {
      Toggle("Viewed", isOn: Binding(get: { seen }, set: { review.mark(file, viewed: $0) }))
        .toggleStyle(.checkbox)
        .labelsHidden()
        .help(seen ? "Mark as not viewed" : "Mark as viewed")

      Button {
        review.shown = file.path
      } label: {
        HStack(spacing: Space.xs) {
          FileTypeIcon(path: file.path, size: 14)
          Text((file.path as NSString).lastPathComponent).font(.system(size: 13.5))
            .foregroundStyle(seen ? Palette.muted : Palette.text).lineLimit(1).truncationMode(.middle)
          Spacer(minLength: Space.xs)
          GitChangeCounts(file: file).font(.mono(11.5))
        }
        .frame(minHeight: 32)
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .help("Show \(file.path) in the diff")
    }
    .padding(.horizontal, Space.xs)
    .rowHighlight(radius: 8)
    .itemActions {
      Button(seen ? "Mark as Not Viewed" : "Mark as Viewed", systemImage: seen ? "eye.slash" : "eye") {
        review.mark(file, viewed: !seen)
      }
      Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }
}

private struct ReviewFileCard: View {
  @Environment(ConversationModel.self) private var model
  @State private var editorFailure: String?
  let review: ReviewDiff
  let file: PatchFile
  let layout: DiffLayout

  var body: some View {
    let open = !review.folded.contains(file.path)

    VStack(spacing: 0) {
      header(open: open)

      if open {
        Rectangle().fill(Palette.borderSubtle).frame(height: 1)
        lines
      }
    }
    .clipShape(.rect(cornerRadius: 18))
    .deskPanel(radius: 18)
    .alert(
      "Couldn't open the editor", isPresented: Binding(get: { editorFailure != nil }, set: { _ in editorFailure = nil })
    ) {
      Button("OK", role: .cancel) {}
    } message: {
      Text(editorFailure ?? "")
    }
  }

  private func header(open: Bool) -> some View {
    let seen = review.isViewed(file)

    return HStack(spacing: Space.sm) {
      Button {
        review.toggleFold(file)
      } label: {
        HStack(spacing: Space.sm) {
          Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
            .rotationEffect(.degrees(open ? 90 : 0))
          FileTypeIcon(path: file.path, size: 15)
          Text(file.path).font(.mono(14)).foregroundStyle(seen ? Palette.dim : Palette.text).lineLimit(1)
            .truncationMode(.head)

          if let previous = file.from {
            Text("from \(previous)").foregroundStyle(Palette.dim).lineLimit(1).truncationMode(.head)
          }
        }
        .contentShape(.rect)
      }
      .buttonStyle(.plain)
      .accessibilityValue(open ? "Expanded" : "Collapsed")

      GitChangeCounts(file: file).font(.mono(12.5))
      ChangeBlocks(added: file.added, removed: file.removed)

      Spacer(minLength: Space.xs)

      Toggle("Viewed", isOn: Binding(get: { seen }, set: { review.mark(file, viewed: $0) }))
        .toggleStyle(.checkbox)
        .font(.system(size: 13))
        .foregroundStyle(Palette.muted)

      if let open = openInEditor {
        Button("Open in Editor", systemImage: "chevron.left.forwardslash.chevron.right", action: open)
          .labelStyle(.iconOnly)
          .buttonStyle(.borderless)
          .foregroundStyle(Palette.muted)
          .help("Open \(file.path) in your editor")
      }

      Menu("More", systemImage: "ellipsis") { actions(seen: seen) }
        .labelStyle(.iconOnly)
        .menuStyle(.borderlessButton)
        .menuIndicator(.hidden)
        .fixedSize()
        .foregroundStyle(Palette.muted)
    }
    .font(.mono(12))
    .padding(.horizontal, 18)
    .frame(minHeight: 52)
    .background(Palette.panelDark)
    .itemActions { actions(seen: seen) }
  }

  @ViewBuilder private func actions(seen: Bool) -> some View {
    Button(seen ? "Mark as Not Viewed" : "Mark as Viewed", systemImage: seen ? "eye.slash" : "eye") {
      review.mark(file, viewed: !seen)
    }

    if let open = openInEditor { Button("Open in Editor", systemImage: "arrow.up.forward.app", action: open) }

    Button("Copy Path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
  }

  private var openInEditor: (() -> Void)? {
    guard model.instance == nil, let client = model.client,
      let folder = model.ticket?.workspace ?? model.ticket?.checkout
    else { return nil }

    let path = file.path

    return {
      Task {
        do { try await ExternalEditor.open(client: client, folder: folder, path: path) } catch {
          editorFailure = ExternalEditor.message(error)
        }
      }
    }
  }

  @ViewBuilder private var lines: some View {
    let rows = review.rows(file)

    switch layout {
    case .unified:
      ForEach(rows, id: \.id) { row in
        switch row.part {
        case .hunk(let header): hunk(header)
        case .line(let line, _): DiffLineCell(line: line)
        case .note: EmptyView()
        }
      }
    case .split:
      ForEach(SplitRow.rows(rows)) { row in
        switch row {
        case .hunk(_, let header): hunk(header)
        case .pair(let old, let new):
          HStack(spacing: 0) {
            DiffLineCell(line: old?.line, old: true, new: false)
            Rectangle().fill(Palette.borderSubtle).frame(width: 1)
            DiffLineCell(line: new?.line, old: false, new: true)
          }
          .fixedSize(horizontal: false, vertical: true)
        case .note: EmptyView()
        }
      }
    }
  }

  private func hunk(_ header: String) -> some View {
    Text(header).font(.mono(12.5)).foregroundStyle(Palette.blue)
      .lineLimit(1)
      .padding(.horizontal, Space.md).padding(.vertical, Space.xs)
      .frame(maxWidth: .infinity, alignment: .leading)
      .background(Palette.blue.opacity(0.06))
  }
}

// oxlint-disable-next-line visor/comments -- GitHub's diffstat shape
/// GitHub's five blocks for a file's share of added and removed lines.
private struct ChangeBlocks: View {
  let added: Int
  let removed: Int

  var body: some View {
    let total = added + removed
    let green = total == 0 ? 0 : Int((Double(added) / Double(total) * 5).rounded())
    let red = total == 0 ? 0 : 5 - green

    HStack(spacing: 2) {
      ForEach(0..<5, id: \.self) { index in
        RoundedRectangle(cornerRadius: 2)
          .fill(index < green ? Palette.green : index < green + red ? Palette.red : Palette.border)
          .frame(width: 8, height: 8)
      }
    }
    .accessibilityHidden(true)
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

        ForEach(paths, id: \.self) { Text($0).font(.mono(12)).foregroundStyle(Palette.muted) }
      }
      .frame(maxWidth: .infinity, alignment: .leading)
      .padding(.top, Space.xs)
    } label: {
      Text("\(paths.count) untracked \(paths.count == 1 ? "file" : "files") not included").foregroundStyle(
        Palette.muted)
    }
    .font(.system(size: 13))
    .padding(.horizontal, Space.md)
    .padding(.vertical, Space.sm)
    .deskPanel()
  }
}
