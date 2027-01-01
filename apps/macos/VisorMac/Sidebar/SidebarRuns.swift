import VisorKit

extension NestLine {
  static func beside(_ rows: [SidebarRow]) -> [String: NestLine] {
    var lines: [String: NestLine] = [:]

    for (at, row) in rows.enumerated() where row.nested {
      lines[row.id] = NestLine(
        first: at == 0 || !rows[at - 1].nested, last: at == rows.count - 1 || !rows[at + 1].nested)
    }

    return lines
  }
}
