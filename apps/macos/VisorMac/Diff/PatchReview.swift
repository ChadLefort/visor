import Observation
import SwiftUI
import VisorKit

@Observable
final class PatchReview {
  let place = DiffPlace()
  private(set) var files: [PatchFile] = []
  let colors = DiffColors()
  private(set) var folded: Set<String> = []
  private var viewed: Set<String> = []
  @ObservationIgnored private var fingerprints: [String: String] = [:]
  @ObservationIgnored private let texts = DiffTexts()

  func show(_ files: [PatchFile]) {
    colors.keep(for: files, after: self.files)
    self.files = files
    fingerprints = Dictionary(
      files.map { ($0.path, ViewedFiles.fingerprint($0)) }, uniquingKeysWith: { first, _ in first })
    viewed = Set(ViewedFiles.read())

    let first = files.first?.path

    folded = Set(
      files.filter { file in
        file.path != first && (isViewed(file) || ViewedFiles.isTestFile(file.path))
      }.map(\.path))

    place.show(files)
  }

  func isViewed(_ file: PatchFile) -> Bool {
    fingerprints[file.path].map(viewed.contains) ?? false
  }

  func mark(_ file: PatchFile, viewed on: Bool) {
    guard let fingerprint = fingerprints[file.path] else { return }

    DeskMotion.panel {
      viewed = Set(ViewedFiles.mark(fingerprint, viewed: on))

      if on { fold(file) } else { folded.remove(file.path) }
    }
  }

  func toggleFold(_ file: PatchFile) {
    DeskMotion.panel {
      if folded.remove(file.path) == nil { fold(file) }
    }
  }

  private func fold(_ file: PatchFile) {
    folded.insert(file.path)
    place.folded(file.path)
  }

  func jumpToFile(_ path: String) {
    guard files.contains(where: { $0.path == path }) else { return }

    place.jumpToFile(path)
    unfold()
  }

  func stepFile(_ offset: Int) {
    place.stepFile(offset, in: files)
    unfold()
  }

  func stepChange(_ offset: Int) {
    place.stepChange(offset, in: files)
    unfold()
  }

  private func unfold() {
    if let file = place.file { folded.remove(file) }
  }

  func text(of file: PatchFile, layout: DiffLayout, notes: [DiffNote] = []) -> DiffText {
    texts.text(of: file, layout: layout, notes: notes)
  }

  func color(_ file: PatchFile, client: VisorClient?) async {
    guard let highlight = await colors.highlight(file, client: client),
      files.first(where: { $0.path == file.path })?.hunks == file.hunks
    else { return }

    colors.set(highlight, for: file.path)
  }
}
