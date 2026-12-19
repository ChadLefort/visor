import SwiftUI
import VisorKit

@Observable
final class CodeSession {
  static let shared = CodeSession()

  private(set) var directories = Resource<[CodeDirectory]>()
  private(set) var directory: CodeDirectory?
  private(set) var editor = EditorBridge(directory: "", menu: [])
  private(set) var opening: String?
  private(set) var files = Resource<FileTree>()
  private(set) var status: GitStatus?
  var browsing = FileTree.Browsing()
  @ObservationIgnored private var waiting: String?
  @ObservationIgnored private var origin: URL?

  private static let chosenKey = AccountDefaults.key("macCodeFolder")

  func show(_ directory: CodeDirectory?, file: String?, client: VisorClient?) async {
    guard let client else { return }

    if origin != client.server.origin {
      origin = client.server.origin
      directories = Resource()
      self.directory = nil
    }

    if directories.value == nil { await directories.load(client) { try await $0.codeDirectories() } }

    let chosen = UserDefaults.standard.string(forKey: Self.chosenKey)
    let found = directories.value ?? []

    guard
      let target = directory ?? self.directory ?? found.first(where: { $0.path == chosen }) ?? found.first
    else { return }

    if target.path == self.directory?.path {
      if let file { open(file) }
    } else {
      pick(target, file: file)
    }
  }

  func pick(_ directory: CodeDirectory, file: String? = nil) {
    UserDefaults.standard.set(directory.path, forKey: Self.chosenKey)
    self.directory = directory
    editor = EditorBridge(directory: directory.path, menu: [])
    opening = file
    waiting = nil
    files = Resource()
    status = nil
    browsing = FileTree.Browsing(open: OpenDirectories.read(directory.path))
  }

  func open(_ path: String) {
    if editor.ready { editor.openTab(path) } else { waiting = path }
  }

  func pageReady() {
    guard let waiting else { return }

    self.waiting = nil
    editor.openTab(waiting)
  }

  func reveal(_ path: String) {
    var parent = path
    var above = Set<String>()

    while let slash = parent.lastIndex(of: "/") {
      parent = String(parent[..<slash])
      above.insert(parent)
    }

    guard !above.isSubset(of: browsing.open) else { return }

    browsing.open.formUnion(above)
  }

  func collapseAll() {
    browsing.open = []

    if let directory { OpenDirectories.keep([], for: directory.path) }
  }

  func toggle(_ folder: String) {
    browsing.toggle(folder)

    if let directory { OpenDirectories.keep(browsing.open, for: directory.path) }
  }

  func refresh(_ client: VisorClient?) async {
    guard let directory, let client else { return }

    let files = files

    async let tree: Void = files.load(client) { client in
      let read = try await client.codeTree(directory.path)

      return await Task.detached { FileTree(read) }.value
    }
    let read = try? await client.gitStatus(.directory(directory.path))

    await tree

    guard directory == self.directory else { return }

    status = read
  }
}
