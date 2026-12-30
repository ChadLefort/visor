import Foundation
import VisorKit

struct DiffSide {
  private static let longest = 4_000

  let line: PatchFile.Line
  let index: Int
  let text: String
  var counterpart: String?

  init(line: PatchFile.Line, index: Int) {
    self.line = line
    self.index = index

    let cut = line.text.utf8.count > Self.longest ? line.text.count - Self.longest : 0

    text = cut > 0 ? "\(line.text.prefix(Self.longest)) … \(cut.formatted()) more characters" : line.text
  }

  func copied(_ range: Range<Int>) -> String {
    let whole = range.upperBound == text.utf16.count ? line.text : text

    return (whole as NSString).substring(
      with: NSRange(range.lowerBound..<(whole == text ? range.upperBound : whole.utf16.count)))
  }
}

struct DiffCodeRow {
  let left: DiffSide?
  let right: DiffSide?
}

enum DiffNote: Hashable, Identifiable {
  case thread(GithubThread)
  case pending(GithubReviewComment)
  case comment(CodeThread)
  case writing(CodeCommentDraft)

  var id: String {
    switch self {
    case .thread(let thread): "thread:\(thread.id)"
    case .pending(let comment): "pending:\(comment.id)"
    case .comment(let thread): "comment:\(thread.id)"
    case .writing(let draft): "writing:\(draft.id)"
    }
  }

  fileprivate func sits(on line: PatchFile.Line, in path: String) -> Bool {
    switch self {
    case .thread(let thread): return thread.sits(on: line, in: path)
    case .pending(let comment):
      let place = GithubReviewComment.place(of: line)

      return comment.path == path && comment.side == place?.side && comment.line == place?.line
    case .comment(let thread): return thread.path == path && thread.spot?.sits(on: line) == true
    case .writing(let draft): return draft.path == path && draft.spot.sits(on: line)
    }
  }
}

enum DiffPiece: Identifiable {
  case hunk(id: String, header: String)
  case code(DiffCode)
  case note(DiffNote)

  var id: String {
    switch self {
    case .hunk(let id, _): id
    case .code(let code): code.id
    case .note(let note): note.id
    }
  }
}

struct DiffText {
  let pieces: [DiffPiece]
  let selection: DiffSelection

  init(_ file: PatchFile, layout: DiffLayout, notes: [DiffNote]) {
    var cutter = DiffCutter(path: file.path, layout: layout, notes: notes)
    var index = 0

    for (number, hunk) in file.hunks.enumerated() {
      cutter.open(hunk.header, id: "\(file.path):\(number)")

      for line in hunk.lines where line.kind != .note {
        cutter.add(DiffSide(line: line, index: index))
        index += 1
      }

      cutter.close()
    }

    pieces = cutter.pieces
    selection = DiffSelection(codes: cutter.codes)
  }
}

final class DiffTexts {
  private struct Kept {
    let hunks: [PatchFile.Hunk]
    let layout: DiffLayout
    let notes: [DiffNote]
    let text: DiffText
  }

  private var kept: [String: Kept] = [:]

  func text(of file: PatchFile, layout: DiffLayout, notes: [DiffNote] = []) -> DiffText {
    if let known = kept[file.path], known.layout == layout, known.notes == notes, known.hunks == file.hunks {
      return known.text
    }

    let text = DiffText(file, layout: layout, notes: notes)

    kept[file.path] = Kept(hunks: file.hunks, layout: layout, notes: notes, text: text)

    return text
  }
}

private struct DiffCutter {
  private static let blockRows = 24

  let path: String
  let layout: DiffLayout
  let notes: [DiffNote]
  private(set) var pieces: [DiffPiece] = []
  private(set) var codes: [DiffCode] = []
  private var hunk = ""
  private var placed = 0
  private var rows: [DiffCodeRow] = []
  private var removed: [DiffSide] = []
  private var added: [DiffSide] = []

  init(path: String, layout: DiffLayout, notes: [DiffNote]) {
    self.path = path
    self.layout = layout
    self.notes = notes
  }

  mutating func open(_ header: String, id: String) {
    hunk = id
    placed = 0
    pieces.append(.hunk(id: id, header: header))
  }

  mutating func close() {
    pair()
    cut()
  }

  mutating func add(_ side: DiffSide) {
    switch side.line.kind {
    case .removed:
      if !added.isEmpty { pair() }

      removed.append(side)
    case .added:
      added.append(side)
    case .context, .note:
      pair()
      place(DiffCodeRow(left: side, right: layout == .split ? side : nil))
      annotate(side)
    }
  }

  private mutating func pair() {
    guard !removed.isEmpty || !added.isEmpty else { return }

    for index in 0..<min(removed.count, added.count) {
      removed[index].counterpart = added[index].text
      added[index].counterpart = removed[index].text
    }

    switch layout {
    case .unified:
      for side in removed + added {
        place(DiffCodeRow(left: side, right: nil))
        annotate(side)
      }
    case .split:
      for index in 0..<max(removed.count, added.count) {
        let row = DiffCodeRow(
          left: removed.indices.contains(index) ? removed[index] : nil,
          right: added.indices.contains(index) ? added[index] : nil)

        place(row)

        for side in [row.left, row.right].compactMap(\.self) { annotate(side) }
      }
    }

    removed.removeAll(keepingCapacity: true)
    added.removeAll(keepingCapacity: true)
  }

  private mutating func place(_ row: DiffCodeRow) {
    rows.append(row)
    placed += 1

    if placed.isMultiple(of: Self.blockRows) { cut() }
  }

  private mutating func annotate(_ side: DiffSide) {
    guard !notes.isEmpty else { return }

    let here = notes.filter { $0.sits(on: side.line, in: path) }

    guard !here.isEmpty else { return }

    cut()
    pieces += here.map(DiffPiece.note)
  }

  private mutating func cut() {
    guard !rows.isEmpty else { return }

    let code = DiffCode(id: "\(hunk):\(placed - rows.count)", place: codes.count, layout: layout, rows: rows)

    codes.append(code)
    pieces.append(.code(code))
    rows = []
  }
}
