import SwiftUI
import VisorKit

struct PullFilesColumn: View {
  @Environment(AppModel.self) private var app
  let model: PullFilesModel
  let detail: GithubPullDetail
  let current: String?
  let show: (String) -> Void
  @State private var folded: Set<String> = []

  static let width: CGFloat = 260

  var body: some View {
    ScrollView {
      VStack(alignment: .leading, spacing: 2) {
        ForEach(FileTree.nodes(model.files ?? [])) { node($0, depth: 0) }
      }
      .padding(Space.sm)
    }
    .scrollIndicators(.never)
    .frame(width: Self.width)
  }

  private func node(_ node: FileTree, depth: Int) -> AnyView {
    if let file = node.file { return AnyView(row(file, name: node.name, depth: depth)) }

    let open = !folded.contains(node.path)

    return AnyView(
      VStack(alignment: .leading, spacing: 2) {
        Button {
          DeskMotion.panel { if folded.remove(node.path) == nil { folded.insert(node.path) } }
        } label: {
          HStack(spacing: Space.xs) {
            Image(systemName: "chevron.right").font(.system(size: 10, weight: .semibold)).foregroundStyle(Palette.dim)
              .rotationEffect(.degrees(open ? 90 : 0))
              .frame(width: 12)
            Image(systemName: "folder").font(.system(size: 13)).foregroundStyle(Palette.muted)
            Text(node.name).font(.system(size: 14)).foregroundStyle(Palette.text).lineLimit(1)
            Spacer(minLength: 0)
            Circle().fill(Palette.yellow.opacity(0.7)).frame(width: 6, height: 6).accessibilityLabel("Changed")
          }
          .padding(.leading, CGFloat(depth) * 18 + Space.xs)
          .padding(.trailing, Space.sm)
          .frame(height: 30)
          .contentShape(.rect)
        }
        .buttonStyle(.plain)
        .rowHighlight(radius: 8)
        .accessibilityValue(open ? "Expanded" : "Collapsed")

        if open { ForEach(node.children) { self.node($0, depth: depth + 1) } }
      })
  }

  private func row(_ file: PatchFile, name: String, depth: Int) -> some View {
    let seen = model.viewed.contains(file.path)
    let chosen = file.path == current
    let comments = detail.threads.count { $0.path == file.path && !$0.resolved && !$0.outdated }

    return Button {
      show(file.path)
    } label: {
      HStack(spacing: Space.xs) {
        FileTypeIcon(path: file.path, size: 14)
        FileName(name: name).font(.mono(13.5)).foregroundStyle(seen && !chosen ? Palette.muted : Palette.text)
          .frame(maxWidth: .infinity, alignment: .leading)

        if comments > 0 { Text("\(comments)").font(.mono(12)).foregroundStyle(Palette.muted) }

        Text(FileIcon.letter(file.change)).font(.mono(12, weight: .bold)).foregroundStyle(FileIcon.tint(file.change))
      }
      .padding(.leading, CGFloat(depth) * 18 + Space.xs + 20)
      .padding(.trailing, Space.sm)
      .frame(height: 30)
      .background(chosen ? Palette.text.opacity(0.1) : .clear, in: .rect(cornerRadius: 8))
      .overlay(alignment: .leading) {
        if chosen { Capsule().fill(Palette.accent).frame(width: 2).padding(.vertical, 6) }
      }
      .contentShape(.rect)
    }
    .buttonStyle(.plain)
    .rowHighlight(radius: 8)
    .help(file.path)
    .itemActions {
      Button("Show in diff", systemImage: "doc.text.magnifyingglass") { show(file.path) }
      Button(seen ? "Mark as not viewed" : "Mark as viewed", systemImage: seen ? "circle" : "checkmark.circle") {
        model.mark(file.path, viewed: !seen, app)
      }

      Divider()
      Button("Copy path", systemImage: "doc.on.doc") { Clipboard.copy(file.path) }
    }
  }
}

private struct FileName: View {
  let name: String

  var body: some View {
    let dot = name.lastIndex(of: ".").flatMap { $0 == name.startIndex ? nil : $0 }

    HStack(spacing: 0) {
      Text(dot.map { String(name[..<$0]) } ?? name).truncationMode(.tail)
      if let dot { Text(String(name[dot...])).fixedSize() }
    }
    .lineLimit(1)
  }
}

private struct FileTree: Identifiable {
  let name: String
  let path: String
  var file: PatchFile?
  var children: [FileTree] = []

  var id: String { path }

  static func nodes(_ files: [PatchFile]) -> [FileTree] {
    var root = FileTree(name: "", path: "")

    for file in files.sorted(by: { $0.path < $1.path }) {
      root.insert(file, parts: file.path.split(separator: "/").map(String.init)[...], at: "")
    }

    return root.children
  }

  private mutating func insert(_ file: PatchFile, parts: ArraySlice<String>, at prefix: String) {
    guard let name = parts.first else { return }

    let path = prefix.isEmpty ? name : "\(prefix)/\(name)"

    if parts.count == 1 {
      children.append(FileTree(name: name, path: path, file: file))
    } else if let index = children.firstIndex(where: { $0.path == path && $0.file == nil }) {
      children[index].insert(file, parts: parts.dropFirst(), at: path)
    } else {
      var folder = FileTree(name: name, path: path)
      folder.insert(file, parts: parts.dropFirst(), at: path)
      children.append(folder)
    }
  }
}
