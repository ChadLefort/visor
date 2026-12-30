import Observation
import SwiftUI
import VisorKit

@Observable
final class DiffPlace {
  enum Jump: Equatable {
    case file(String)
    case hunk(String)
    case folded(String)
  }

  private(set) var file: String?
  @ObservationIgnored private var marked = MarkedFile() {
    didSet { if marked.path != file { file = marked.path } }
  }
  @ObservationIgnored private var hunk: String?
  fileprivate private(set) var jump: Jump?
  @ObservationIgnored private var landing: Jump?

  func show(_ files: [PatchFile]) {
    marked.keep(in: files)
    hunk = nil
  }

  func jumpToFile(_ path: String) {
    marked.pick(path)
    hunk = nil
    jump = .file(path)
  }

  // oxlint-disable-next-line visor/comments -- a lazy stack keeps its offset when a section above it shrinks
  /// Keeps a file's header on screen when its lines, scrolled partly past, fold away.
  func folded(_ path: String) { jump = .folded(path) }

  func stepFile(_ offset: Int, in files: [PatchFile]) {
    guard !files.isEmpty else { return }

    let current = files.firstIndex { $0.path == file } ?? (offset > 0 ? -1 : files.count)

    jumpToFile(files[min(max(current + offset, 0), files.count - 1)].path)
  }

  func stepChange(_ offset: Int, in files: [PatchFile]) {
    let hunks = files.flatMap { file in
      file.hunks.indices.map { (file: file.path, id: "\(file.path):\($0)") }
    }

    guard !hunks.isEmpty else { return }

    let index: Int

    if let found = hunks.firstIndex(where: { $0.id == hunk }) {
      index = found
    } else if let found = hunks.firstIndex(where: { $0.file == file }) {
      index = offset > 0 ? found - 1 : found
    } else {
      index = offset > 0 ? -1 : hunks.count
    }

    let target = hunks[min(max(index + offset, 0), hunks.count - 1)]

    marked.pick(target.file)
    hunk = target.id
    jump = .hunk(target.id)
  }

  func header(of path: String, visible: Bool, in files: [PatchFile]) {
    marked.header(of: path, visible: visible, in: files)
  }

  fileprivate func scrolled(in files: [PatchFile]) {
    landing = nil
    marked.scrolled(in: files)
  }

  fileprivate func follow(_ proxy: ScrollViewProxy) {
    guard let jump else { return }

    self.jump = nil

    if case .folded = jump { return proxy.scroll(to: jump) }

    landing = jump
    withAnimation(.snappy) { proxy.scroll(to: jump) }
  }

  // oxlint-disable-next-line visor/comments -- SwiftUI at times ends an animated scrollTo in a lazy stack where it began
  /// Puts the last jump in place once its glide ends, which SwiftUI at times does where it began.
  fileprivate func land(_ proxy: ScrollViewProxy) {
    guard let landing else { return }

    self.landing = nil
    proxy.scroll(to: landing)
  }
}

extension ScrollViewProxy {
  fileprivate func scroll(to jump: DiffPlace.Jump) {
    switch jump {
    case .file(let path): scrollTo(path, anchor: .top)
    case .hunk(let id): scrollTo(id, anchor: .center)
    case .folded(let path): scrollTo(path)
    }
  }
}

extension View {
  func scrollsDiff(to place: DiffPlace, of files: [PatchFile], with proxy: ScrollViewProxy) -> some View {
    onChange(of: place.jump) { place.follow(proxy) }
      .onScrollPhaseChange { _, phase in
        switch phase {
        case .tracking, .interacting: place.scrolled(in: files)
        case .idle: place.land(proxy)
        default: break
        }
      }
  }
}
