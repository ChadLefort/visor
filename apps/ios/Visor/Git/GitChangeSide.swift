import SwiftUI
import VisorKit

struct GitChangeSide {
  var tree = FileTree(changed: [GitFileChange]())
  var files: [String: GitFileChange] = [:]
  var browsing = FileTree.Browsing()

  mutating func show(_ changes: [GitFileChange]) {
    let next = FileTree(changed: changes)

    browsing.open.formUnion(next.allDirectories.subtracting(tree.allDirectories))
    tree = next
    files = Dictionary(changes.map { ($0.path, $0) }, uniquingKeysWith: { first, _ in first })
  }
}

extension GitModel {
  func flip(_ paths: [String], staged: Bool, _ client: VisorClient?) async {
    await run(staged ? .unstage(paths) : .stage(paths), client)
  }
}

extension View {
  func followsChanges(_ git: GitModel, staged: Binding<GitChangeSide>, unstaged: Binding<GitChangeSide>) -> some View {
    let status = git.status.value

    return
      overlay {
        if let status, status.staged.isEmpty, status.unstaged.isEmpty, status.operation == nil {
          ContentUnavailableView(
            "No changes", systemImage: "checkmark.circle", description: Text("This checkout matches its last commit."))
        } else {
          ResourceStatus(resource: git.status, failure: "Can't read Git")
        }
      }
      .onChange(of: status?.staged, initial: true) { staged.wrappedValue.show(status?.staged ?? []) }
      .onChange(of: status?.unstaged, initial: true) { unstaged.wrappedValue.show(status?.unstaged ?? []) }
  }
}

struct GitChangeCounts: View {
  let change: String
  let counts: (added: Int, removed: Int)?
  var selected = false

  init(file: some ChangedFile, selected: Bool = false) {
    change = file.change
    counts = file.counts
    self.selected = selected
  }

  var body: some View {
    HStack(spacing: 6) {
      if let counts {
        if counts.added > 0 { Text("+\(counts.added)").foregroundStyle(Palette.green) }
        if counts.removed > 0 { Text("−\(counts.removed)").foregroundStyle(Palette.red) }
      }
      Text(FileIcon.letter(change)).fontWeight(.bold).foregroundStyle(FileIcon.tint(change))
      if selected { Image(systemName: "checkmark").foregroundStyle(Palette.accent) }
    }
    .font(.mono(12))
  }

  static func spoken(_ name: String, _ file: some ChangedFile) -> String {
    [
      name, file.change, file.from.map { "from \($0)" }, file.counts.map { "\($0.added) added" },
      file.counts.map { "\($0.removed) removed" },
    ]
    .compactMap { $0 }.joined(separator: ", ")
  }
}
