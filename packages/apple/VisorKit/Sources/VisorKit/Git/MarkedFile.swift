/// The file a diff's list marks: the one last picked until the reader scrolls, then the topmost one on screen.
public struct MarkedFile: Sendable {
  public private(set) var path: String?
  private var shown: Set<String> = []
  private var picked = false

  public init() {}

  public mutating func pick(_ path: String) {
    self.path = path
    picked = true
  }

  public mutating func header(of path: String, visible: Bool, in files: [PatchFile]) {
    if visible {
      shown.insert(path)
    } else if shown.remove(path) != nil, path == self.path {
      picked = false
    }

    follow(files)
  }

  public mutating func scrolled(in files: [PatchFile]) {
    picked = false
    follow(files)
  }

  public mutating func keep(in files: [PatchFile]) {
    guard !files.contains(where: { $0.path == path }) else { return }

    path = files.first?.path
    picked = false
  }

  private mutating func follow(_ files: [PatchFile]) {
    guard !picked, let top = files.first(where: { shown.contains($0.path) }) else { return }

    path = top.path
  }
}
