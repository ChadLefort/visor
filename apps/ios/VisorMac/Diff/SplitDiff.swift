import VisorKit

enum DiffPart {
  case hunk(String)
  case line(PatchFile.Line, index: Int)
  case note
}

protocol DiffRow {
  var id: String { get }
  var part: DiffPart { get }
}

struct DiffSide {
  let line: PatchFile.Line
  let index: Int
  let id: String
}

enum SplitRow<Row: DiffRow>: Identifiable {
  case hunk(id: String, header: String)
  case pair(old: DiffSide?, new: DiffSide?)
  case note(Row)

  var id: String {
    switch self {
    case .hunk(let id, _): id
    case .pair(let old, let new): "\(old?.id ?? "")|\(new?.id ?? "")"
    case .note(let row): row.id
    }
  }

  static func rows(_ unified: [Row]) -> [SplitRow] {
    var out: [SplitRow] = []
    var removed: [DiffSide] = []
    var added: [DiffSide] = []
    var notes: [Row] = []

    func flush() {
      for index in 0..<max(removed.count, added.count) {
        out.append(
          .pair(
            old: removed.indices.contains(index) ? removed[index] : nil,
            new: added.indices.contains(index) ? added[index] : nil))
      }

      out += notes.map(SplitRow.note)
      removed = []
      added = []
      notes = []
    }

    for row in unified {
      switch row.part {
      case .hunk(let header):
        flush()
        out.append(.hunk(id: row.id, header: header))
      case .line(let line, let index):
        let side = DiffSide(line: line, index: index, id: row.id)

        switch line.kind {
        case .removed:
          if !added.isEmpty { flush() }

          removed.append(side)
        case .added:
          added.append(side)
        case .context, .note:
          flush()
          out.append(.pair(old: side, new: side))
        }
      case .note:
        notes.append(row)
      }
    }

    flush()

    return out
  }
}
